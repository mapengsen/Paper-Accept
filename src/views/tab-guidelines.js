/**
 * Accept paper — Tab 3: Submission Guidelines Finder & Target Venue Wishlist.
 * Searches curated verified journals/conferences AND live OpenAlex/Crossref global
 * databases to jump directly to official Guide for Authors & Submission URLs.
 */

import { VENUE_CATEGORIES, searchVenueDirectory } from '../advisor/venue-directory.js';
import { buildGuidelinesSearchUrl } from '../advisor/guidelines-resolver.js';
import { escapeHtml, sendHubMessage, showToast } from './ui-kit.js';
import { openAiGuidelinesExtractorModal } from './tab-advisor.js';

let selectedCategory = 'all';
let selectedType = 'all';
let liveResults = [];
let liveSearching = false;
let lastLiveQuery = '';

export function renderGuidelinesTab(stage, ctx) {
  const { t, lang } = ctx.i18n;
  const isZh = lang.startsWith('zh');
  const query = ctx.draftGuidelinesQuery || '';
  const wishlist = ctx.state.wishlist || [];
  const wishlistNames = new Set(wishlist.map((w) => w.name.toLowerCase()));

  const directoryMatches = searchVenueDirectory(query, {
    category: selectedCategory,
    type: selectedType,
  });

  stage.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">📖 ${escapeHtml(t('guidelinesTitle'))}</h1>
        <p class="page-subtitle">${escapeHtml(t('guidelinesSubtitle'))}</p>
      </div>
    </div>

    <section class="card">
      <form id="guide-search-form" style="display:flex;gap:10px;flex-wrap:wrap;">
        <input type="search" class="input" id="guide-query" style="flex:1;min-width:260px;"
          placeholder="${escapeHtml(t('guidelinesSearchPlaceholder'))}" value="${escapeHtml(query)}">
        <button type="submit" class="btn btn-primary" id="guide-live-btn" ${liveSearching ? 'disabled' : ''}>
          ${liveSearching ? '⏳ ...' : `🔎 ${escapeHtml(t('guidelinesSearchBtn'))}`}
        </button>
      </form>

      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:12px;">
        <span class="chip chip-clickable ${selectedCategory === 'all' ? 'active' : ''}" data-cat="all">${escapeHtml(t('guidelinesAllCategories'))}</span>
        ${VENUE_CATEGORIES.map((c) => `
          <span class="chip chip-clickable ${selectedCategory === c.id ? 'active' : ''}" data-cat="${escapeHtml(c.id)}">
            ${escapeHtml(isZh ? c.zh : c.en)}
          </span>
        `).join('')}
        <span style="margin-left:auto;display:inline-flex;gap:6px;">
          <span class="chip chip-clickable ${selectedType === 'all' ? 'active' : ''}" data-vtype="all">${isZh ? '全部' : 'All'}</span>
          <span class="chip chip-clickable ${selectedType === 'journal' ? 'active' : ''}" data-vtype="journal">${isZh ? '期刊' : 'Journals'}</span>
          <span class="chip chip-clickable ${selectedType === 'conference' ? 'active' : ''}" data-vtype="conference">${isZh ? '会议' : 'Conferences'}</span>
        </span>
      </div>
    </section>

    ${liveResults.length ? `
      <section style="margin-top:16px;">
        <h3 style="margin-bottom:10px;">🌐 ${isZh ? `全网实时检索结果（OpenAlex / Crossref：“${lastLiveQuery}”）` : `Live OpenAlex / Crossref Results ("${lastLiveQuery}")`}</h3>
        <div class="venue-grid">
          ${liveResults.map((v, idx) => renderGuideCard(v, wishlistNames, t, isZh, `live-${idx}`)).join('')}
        </div>
      </section>
    ` : ''}

    <section style="margin-top:18px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <h3>📚 ${isZh ? `内置核验投稿指南库 (${directoryMatches.length})` : `Verified Guidelines Directory (${directoryMatches.length})`}</h3>
        ${query.trim() ? `
          <a class="btn btn-sm" href="${escapeHtml(buildGuidelinesSearchUrl(query))}" target="_blank" rel="noopener noreferrer">
            🔍 ${isZh ? `Google 直搜 “${query}” 投稿要求 ↗` : `Google Search Guidelines for "${query}" ↗`}
          </a>
        ` : ''}
      </div>

      ${directoryMatches.length === 0 ? `
        <div class="empty-state" style="padding:26px;">
          <p>${isZh ? '内置精选库未直接命中，点击上方「查找投稿网址」可实时检索 OpenAlex / Crossref 全球 20 万+ 期刊数据库并自动推导官方投稿要求网址。' : 'No direct match in the curated directory. Click "Find Guidelines" above to search 200k+ journals live via OpenAlex & Crossref.'}</p>
        </div>
      ` : `
        <div class="venue-grid">
          ${directoryMatches.map((v, idx) => renderGuideCard(v, wishlistNames, t, isZh, `dir-${idx}`)).join('')}
        </div>
      `}
    </section>

    <section class="card" style="margin-top:22px;">
      <h3 style="margin-bottom:10px;">⭐ ${escapeHtml(t('wishlistTitle'))} (${wishlist.length})</h3>
      ${wishlist.length === 0 ? `
        <p style="color:var(--text-muted);margin:0;">${escapeHtml(t('wishlistEmpty'))}</p>
      ` : `
        <div class="venue-grid">
          ${wishlist.map((v) => `
            <article class="venue-card">
              <div class="venue-head">
                <div>
                  <div class="venue-name">${escapeHtml(v.name)}</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
                    ${v.publisher ? `<span class="chip">${escapeHtml(v.publisher)}</span>` : ''}
                    ${v.issn ? `<span class="chip mono">${escapeHtml(v.issn)}</span>` : ''}
                    ${v.impactMetric ? `<span class="chip">📈 2yr-Cite ${escapeHtml(v.impactMetric)}</span>` : ''}
                  </div>
                </div>
                <button type="button" class="btn btn-sm btn-danger" data-del-wish="${escapeHtml(v.id)}">✕</button>
              </div>
              <div class="venue-actions">
                ${v.guidelinesUrl ? `<a class="btn btn-sm btn-primary" href="${escapeHtml(v.guidelinesUrl)}" target="_blank" rel="noopener noreferrer">📖 ${escapeHtml(t('guidelinesBtn'))} ↗</a>` : ''}
                ${v.submissionUrl ? `<a class="btn btn-sm btn-soft" href="${escapeHtml(v.submissionUrl)}" target="_blank" rel="noopener noreferrer">🚀 ${escapeHtml(t('submitPortalBtn'))} ↗</a>` : ''}
              </div>
            </article>
          `).join('')}
        </div>
      `}
    </section>
  `;

  const lookupPool = new Map();
  liveResults.forEach((v, idx) => lookupPool.set(`live-${idx}`, v));
  directoryMatches.forEach((v, idx) => lookupPool.set(`dir-${idx}`, v));

  stage.querySelector('#guide-query')?.addEventListener('input', (e) => {
    ctx.draftGuidelinesQuery = e.target.value;
    renderGuidelinesTab(stage, ctx);
    const input = stage.querySelector('#guide-query');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  });

  stage.querySelector('#guide-search-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = (stage.querySelector('#guide-query')?.value || '').trim();
    ctx.draftGuidelinesQuery = q;
    if (!q) return;
    liveSearching = true;
    lastLiveQuery = q;
    renderGuidelinesTab(stage, ctx);
    try {
      const resp = await sendHubMessage({ type: 'AP_SEARCH_LIVE_VENUES', query: q });
      liveResults = resp?.ok ? (resp.results || []) : [];
      if (!liveResults.length) {
        showToast(isZh ? 'OpenAlex/Crossref 未返回匹配期刊，请尝试英文全称或 ISSN。' : 'No live journal match found; try full English name or ISSN.');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      liveSearching = false;
      renderGuidelinesTab(stage, ctx);
    }
  });

  stage.querySelectorAll('[data-cat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      selectedCategory = chip.dataset.cat;
      renderGuidelinesTab(stage, ctx);
    });
  });

  stage.querySelectorAll('[data-vtype]').forEach((chip) => {
    chip.addEventListener('click', () => {
      selectedType = chip.dataset.vtype;
      renderGuidelinesTab(stage, ctx);
    });
  });

  stage.querySelectorAll('[data-save-pool]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const venue = lookupPool.get(btn.dataset.savePool);
      if (!venue) return;
      await sendHubMessage({ type: 'AP_SAVE_WISHLIST_VENUE', venue });
      showToast(isZh ? `已收藏 ${venue.name}` : `Saved ${venue.name}`);
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-ai-pool]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const venue = lookupPool.get(btn.dataset.aiPool);
      if (!venue) return;
      await openAiGuidelinesExtractorModal(venue, ctx);
    });
  });

  stage.querySelectorAll('[data-del-wish]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sendHubMessage({ type: 'AP_DELETE_WISHLIST_VENUE', id: btn.dataset.delWish });
      await ctx.reload();
    });
  });
}

function renderGuideCard(v, wishlistNames, t, isZh, poolKey) {
  const isSaved = wishlistNames.has(String(v.name || '').toLowerCase());
  return `
    <article class="venue-card">
      <div class="venue-head">
        <div>
          <div class="venue-name">${escapeHtml(v.name)}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
            ${v.shortName ? `<span class="chip">${escapeHtml(v.shortName)}</span>` : ''}
            <span class="chip">${v.type === 'conference' ? (isZh ? '会议' : 'Conference') : (isZh ? '期刊' : 'Journal')}</span>
            ${v.publisher ? `<span class="chip">🏛 ${escapeHtml(v.publisher)}</span>` : ''}
          </div>
        </div>
      </div>

      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        ${v.issn ? `<span class="chip mono">ISSN ${escapeHtml(v.issn)}</span>` : ''}
        ${v.indexing ? `<span class="chip">🏅 ${escapeHtml(v.indexing)}</span>` : ''}
        ${v.impactMetric ? `<span class="chip">📈 2yr-Cite ${escapeHtml(v.impactMetric)}</span>` : ''}
        ${v.hIndex ? `<span class="chip">H-index ${escapeHtml(v.hIndex)}</span>` : ''}
        ${v.openAccess ? `<span class="chip">${escapeHtml(v.openAccess)}${v.apcUsd ? ` ($${v.apcUsd})` : ''}</span>` : ''}
        ${v.reviewCycle ? `<span class="chip">⏱ ${escapeHtml(v.reviewCycle)}</span>` : ''}
      </div>

      ${v.templateHint ? `<div style="font-size:12.5px;color:var(--text-secondary);">📄 ${escapeHtml(v.templateHint)}</div>` : ''}

      <div class="venue-actions">
        ${v.guidelinesUrl ? `
          <a class="btn btn-sm btn-primary" href="${escapeHtml(v.guidelinesUrl)}" target="_blank" rel="noopener noreferrer">
            📖 ${escapeHtml(t('guidelinesBtn'))} ↗
          </a>
        ` : ''}
        ${v.submissionUrl ? `
          <a class="btn btn-sm btn-soft" href="${escapeHtml(v.submissionUrl)}" target="_blank" rel="noopener noreferrer">
            🚀 ${escapeHtml(t('submitPortalBtn'))} ↗
          </a>
        ` : ''}
        ${v.homepageUrl ? `
          <a class="btn btn-sm" href="${escapeHtml(v.homepageUrl)}" target="_blank" rel="noopener noreferrer">
            🌐 ${escapeHtml(t('homepageBtn'))}
          </a>
        ` : ''}
        <button type="button" class="btn btn-sm btn-ai-soft" data-ai-pool="${escapeHtml(poolKey)}">
          ✨ ${escapeHtml(t('aiExtractGuideBtn'))}
        </button>
        <button type="button" class="btn btn-sm" data-save-pool="${escapeHtml(poolKey)}">
          ${isSaved ? `★ ${escapeHtml(t('savedWishlistBtn'))}` : `☆ ${escapeHtml(t('saveWishlistBtn'))}`}
        </button>
      </div>
    </article>
  `;
}
