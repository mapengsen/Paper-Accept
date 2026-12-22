/**
 * Paper Accept — Tab 2: AI Venue Recommender.
 * Uses the user's configured LLM API to recommend target journals/conferences,
 * verifies metadata via OpenAlex/Crossref & curated directory, and links directly
 * to official Author Guidelines + Submission Portals.
 */

import { renderRecommendationsMarkdown } from '../core/archive-codec.js';
import {
  downloadTextFile,
  ensureOriginPermission,
  escapeHtml,
  openModal,
  renderTierPill,
  sendHubMessage,
  showToast,
} from './ui-kit.js';

let activeRecordId = null;
let isRunning = false;

export function renderAdvisorTab(stage, ctx) {
  const { t, lang } = ctx.i18n;
  const isZh = lang.startsWith('zh');
  const llmState = ctx.state.llmProfiles || { activeId: null, profiles: [] };
  const activeLlm = llmState.profiles.find((p) => p.id === llmState.activeId) || llmState.profiles[0] || null;
  const history = ctx.state.advisorHistory || [];
  const wishlistNames = new Set((ctx.state.wishlist || []).map((w) => w.name.toLowerCase()));
  const papers = ctx.state.manuscripts || [];

  const currentRecord = history.find((r) => r.id === activeRecordId) || history[0] || null;
  const draft = ctx.draftAdvisorInput || {};

  stage.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">✨ ${escapeHtml(t('advisorTitle'))}</h1>
        <p class="page-subtitle">${escapeHtml(t('advisorSubtitle'))}</p>
      </div>
      <div class="actions-row">
        ${activeLlm ? `
          <span class="chip" style="padding:6px 10px;">
            🤖 <strong>${escapeHtml(activeLlm.name)}</strong> · <span class="mono">${escapeHtml(activeLlm.model)}</span>
          </span>
        ` : ''}
        <button type="button" class="btn btn-sm" id="adv-open-api">${escapeHtml(t('goConfigureApi'))}</button>
      </div>
    </div>

    ${!activeLlm ? `
      <div class="banner banner-warn">
        <span>⚠️ ${escapeHtml(t('advisorApiWarning'))}</span>
        <button type="button" class="btn btn-primary btn-sm" id="adv-warn-config">${escapeHtml(t('goConfigureApi'))}</button>
      </div>
    ` : ''}

    <section class="card">
      ${papers.length ? `
        <div class="toolbar" style="margin-bottom:12px;">
          <label style="font-size:12.5px;font-weight:600;color:var(--text-secondary);">${escapeHtml(t('importTrackedPaper'))}:</label>
          <select class="select" id="adv-import-paper" style="max-width:420px;">
            <option value="">— ${isZh ? '选择一篇已追踪稿件快速填充' : 'Select a tracked manuscript to prefill'} —</option>
            ${papers.map((p) => `<option value="${escapeHtml(p.id)}">[${escapeHtml(p.journal)}] ${escapeHtml(p.title)}</option>`).join('')}
          </select>
        </div>
      ` : ''}

      <form id="adv-form" class="form-grid">
        <div class="field span-2">
          <label>${escapeHtml(t('paperTitleLabel'))}</label>
          <input class="input" name="title" required value="${escapeHtml(draft.title || '')}"
            placeholder="${isZh ? '例如：Diffusion-Guided Multi-Modal Molecular Property Prediction' : 'e.g. Diffusion-Guided Multi-Modal Representation Learning'}">
        </div>

        <div class="field span-2">
          <label>${escapeHtml(t('paperAbstractLabel'))}</label>
          <textarea class="textarea" name="abstract" required style="min-height:118px;"
            placeholder="${isZh ? '粘贴论文英文或中文摘要，包含研究问题、核心方法、实验数据集与主要结论，大模型匹配会更精准...' : 'Paste your manuscript abstract (problem, method, experiments, key results)...'}">${escapeHtml(draft.abstract || '')}</textarea>
        </div>

        <div class="field">
          <label>${escapeHtml(t('paperKeywordsLabel'))}</label>
          <input class="input" name="keywords" value="${escapeHtml(draft.keywords || '')}" placeholder="Deep Learning, Medical Imaging, Transformer">
        </div>

        <div class="field">
          <label>${escapeHtml(t('paperFieldLabel'))}</label>
          <input class="input" name="field" value="${escapeHtml(draft.field || '')}" placeholder="${isZh ? '如：计算机视觉 / 生物信息学 / 自动化控制 / 能源材料' : 'e.g. Computer Vision / Bioinformatics / Control'}">
        </div>

        <div class="field">
          <label>${escapeHtml(t('venueTypeLabel'))}</label>
          <select class="select" name="venueType">
            <option value="both">${escapeHtml(t('venueTypeBoth'))}</option>
            <option value="journal">${escapeHtml(t('venueTypeJournal'))}</option>
            <option value="conference">${escapeHtml(t('venueTypeConference'))}</option>
          </select>
        </div>

        <div class="field">
          <label>${escapeHtml(t('tierPrefLabel'))}</label>
          <select class="select" name="tierPreference">
            <option value="${isZh ? 'SCI Q1/Q2 或 CCF-A/B 梯度组合（冲刺+匹配+保底）' : 'Balanced mix of SCI Q1/Q2 or CCF-A/B (Reach + Best Fit + Safe)'}">
              ${isZh ? '梯度组合（冲刺 + 精准 + 保底）' : 'Balanced (Reach + Target + Safe)'}
            </option>
            <option value="${isZh ? '只看顶刊/顶会（SCI Q1 Top / CCF-A）' : 'Top-tier flagship venues only (SCI Q1 Top / CCF-A)'}">
              ${isZh ? '顶刊 / 顶会优先（SCI Q1 Top / CCF-A）' : 'Top-tier only (SCI Q1 / CCF-A)'}
            </option>
            <option value="${isZh ? '审稿周期快、接收率相对友好的 SCI 期刊' : 'Fast-turnaround peer-reviewed SCI journals'}">
              ${isZh ? '快速审稿优先（2-3 个月内）' : 'Fast turnaround priority'}
            </option>
            <option value="${isZh ? '工程应用与交叉学科友好期刊（SCI/EI）' : 'Applied / interdisciplinary engineering journals (SCI/EI)'}">
              ${isZh ? '工程应用 / 交叉学科优先' : 'Applied / interdisciplinary'}
            </option>
          </select>
        </div>

        <div class="field">
          <label>${escapeHtml(t('oaPrefLabel'))}</label>
          <select class="select" name="openAccessPreference">
            <option value="Any">${isZh ? '不限（订阅/混合/OA 均可）' : 'Any (Subscription / Hybrid / OA)'}</option>
            <option value="Non-OA preferred (no APC)">${isZh ? '优先非 OA / 免版面费 (Subscription/Hybrid)' : 'Prefer No-APC (Subscription / Hybrid)'}</option>
            <option value="Open Access preferred">${isZh ? '优先开放获取 (Open Access)' : 'Prefer Open Access'}</option>
          </select>
        </div>

        <div class="field">
          <label>${escapeHtml(t('countPrefLabel'))}</label>
          <select class="select" name="count">
            <option value="5" selected>5</option>
            <option value="3">3</option>
            <option value="8">8</option>
          </select>
        </div>

        <div class="field span-2">
          <label>${escapeHtml(t('extraNotesLabel'))}</label>
          <input class="input" name="extraNotes" value="${escapeHtml(draft.extraNotes || '')}"
            placeholder="${isZh ? '例如：已投过 IEEE TPAMI 被拒，希望推荐审稿不超过 3 个月的期刊' : 'e.g. Already rejected by TPAMI; prefer review under 3 months'}">
        </div>

        <p class="span-2" style="color:var(--text-secondary);margin:0;font-size:13px;">
          ${isZh ? '点击推荐后，题目、摘要和选刊偏好会发送至你设置的 AI 服务。请先确认你有权分享这些内容。'
            : 'Running a recommendation sends your title, abstract and preferences to your configured AI provider. Only share material you have permission to send.'}
        </p>
        <div class="span-2 actions-row" style="justify-content:flex-end;">
          <button type="submit" class="btn btn-ai" id="adv-submit-btn" ${isRunning || !activeLlm ? 'disabled' : ''}>
            ${isRunning ? `⏳ ${escapeHtml(t('recommending'))}` : `✨ ${escapeHtml(t('runRecommendBtn'))}`}
          </button>
        </div>
      </form>
    </section>

    ${currentRecord ? renderRecommendationResults(currentRecord, wishlistNames, t, isZh) : ''}

    ${history.length > 1 ? `
      <section class="card" style="margin-top:18px;">
        <h3 style="margin-bottom:10px;">${escapeHtml(t('advisorHistoryTitle'))}</h3>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${history.map((rec) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);background:${rec.id === currentRecord?.id ? 'var(--ai-soft)' : 'transparent'};">
              <div style="cursor:pointer;min-width:0;" data-pick-history="${escapeHtml(rec.id)}">
                <div style="font-weight:600;font-size:13px;">${escapeHtml(rec.input?.title || 'Untitled')}</div>
                <div style="font-size:11.5px;color:var(--text-muted);">
                  ${escapeHtml(rec.model || '')} · ${(rec.recommendations || []).length} ${isZh ? '个推荐' : 'venues'} · ${new Date(rec.createdAt).toLocaleString()}
                </div>
              </div>
              <button type="button" class="btn btn-sm btn-danger" data-del-history="${escapeHtml(rec.id)}">${escapeHtml(t('deleteBtn'))}</button>
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}
  `;

  stage.querySelector('#adv-open-api')?.addEventListener('click', () => ctx.navigate('settings'));
  stage.querySelector('#adv-warn-config')?.addEventListener('click', () => ctx.navigate('settings'));

  stage.querySelector('#adv-import-paper')?.addEventListener('change', (e) => {
    const p = papers.find((item) => item.id === e.target.value);
    if (!p) return;
    ctx.draftAdvisorInput = {
      title: p.title,
      abstract: p.abstract || '',
      extraNotes: isZh ? `关联稿件当前期刊：${p.journal}（${p.rawStatus}）` : `Linked paper venue: ${p.journal} (${p.rawStatus})`,
    };
    renderAdvisorTab(stage, ctx);
  });

  stage.querySelector('#adv-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!activeLlm) {
      ctx.navigate('settings');
      return;
    }

    const fd = new FormData(e.target);
    const input = Object.fromEntries(fd.entries());
    ctx.draftAdvisorInput = input;

    // Ensure permission for custom LLM API origins before sending
    await ensureOriginPermission(activeLlm.baseUrl);

    isRunning = true;
    renderAdvisorTab(stage, ctx);

    try {
      const resp = await sendHubMessage({
        type: 'AP_RECOMMEND_VENUES',
        input,
        lang,
        verifyLive: true,
      });
      if (!resp?.ok) throw new Error(resp?.error || 'AI recommendation failed');
      activeRecordId = resp.record.id;
      showToast(isZh ? `已生成 ${resp.record.recommendations.length} 个期刊/会议推荐并核验投稿网址！` : 'Recommendations generated and verified!');
      isRunning = false;
      await ctx.reload();
    } catch (err) {
      isRunning = false;
      showToast(err.message, 'error');
      renderAdvisorTab(stage, ctx);
    }
  });

  stage.querySelector('#adv-export-report')?.addEventListener('click', () => {
    if (!currentRecord) return;
    const md = renderRecommendationsMarkdown(currentRecord, lang);
    downloadTextFile(`paper-accept-ai-venues-${new Date().toISOString().slice(0, 10)}.md`, md, 'text/markdown;charset=utf-8');
    showToast(isZh ? '已导出推荐报告' : 'Exported recommendation report');
  });

  stage.querySelectorAll('[data-pick-history]').forEach((el) => {
    el.addEventListener('click', () => {
      activeRecordId = el.dataset.pickHistory;
      renderAdvisorTab(stage, ctx);
    });
  });

  stage.querySelectorAll('[data-del-history]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sendHubMessage({ type: 'AP_DELETE_ADVISOR_HISTORY', id: btn.dataset.delHistory });
      if (activeRecordId === btn.dataset.delHistory) activeRecordId = null;
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-save-venue]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.saveVenue);
      const venue = currentRecord?.recommendations?.[idx];
      if (!venue) return;
      await sendHubMessage({ type: 'AP_SAVE_WISHLIST_VENUE', venue });
      showToast(isZh ? `已收藏 ${venue.name}` : `Saved ${venue.name}`);
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-extract-venue]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.dataset.extractVenue);
      const venue = currentRecord?.recommendations?.[idx];
      if (!venue) return;
      await openAiGuidelinesExtractorModal(venue, ctx);
    });
  });
}

function renderRecommendationResults(record, wishlistNames, t, isZh) {
  return `
    <section style="margin-top:18px;">
      <div class="banner banner-ai">
        <div style="min-width:0;">
          <div style="font-weight:700;margin-bottom:4px;">
            🎯 ${isZh ? '整体投稿策略建议' : 'Submission Strategy'}
            <span class="chip" style="margin-left:8px;">${escapeHtml(record.model || '')}</span>
          </div>
          <div style="font-size:13.5px;">${escapeHtml(record.strategySummary || '')}</div>
          ${record.paperStrengths?.length ? `
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">
              ${record.paperStrengths.map((s) => `<span class="chip">✓ ${escapeHtml(s)}</span>`).join('')}
            </div>
          ` : ''}
        </div>
        <button type="button" class="btn btn-sm" id="adv-export-report">${escapeHtml(t('exportMd'))}</button>
      </div>

      <div class="venue-grid">
        ${(record.recommendations || []).map((v, idx) => {
          const isSaved = wishlistNames.has(String(v.name || '').toLowerCase());
          return `
            <article class="venue-card">
              <div class="venue-head">
                <div>
                  <div class="venue-name">${escapeHtml(v.name)}</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:5px;">
                    ${renderTierPill(v.fitTier, t)}
                    ${v.shortName ? `<span class="chip">${escapeHtml(v.shortName)}</span>` : ''}
                    ${v.verified ? `<span class="chip chip-verified">✓ ${escapeHtml(t('verifiedBadge'))}</span>` : ''}
                  </div>
                </div>
                <div style="text-align:right;min-width:58px;">
                  <div style="font-size:18px;font-weight:700;color:var(--brand);">${escapeHtml(v.matchScore)}<span style="font-size:11px;color:var(--text-muted);">/100</span></div>
                  <div class="score-bar-track"><div class="score-bar-fill" style="width:${Math.min(100, Number(v.matchScore) || 70)}%;"></div></div>
                </div>
              </div>

              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                ${v.publisher ? `<span class="chip">🏛 ${escapeHtml(v.publisher)}</span>` : ''}
                ${v.issn ? `<span class="chip mono">ISSN ${escapeHtml(v.issn)}</span>` : ''}
                ${v.indexing ? `<span class="chip">🏅 ${escapeHtml(v.indexing)}</span>` : ''}
                ${v.impactMetric ? `<span class="chip">📈 2yr-Cite ${escapeHtml(v.impactMetric)}</span>` : ''}
                ${v.reviewCycle ? `<span class="chip">⏱ ${escapeHtml(v.reviewCycle)}</span>` : ''}
                ${v.openAccess ? `<span class="chip">${escapeHtml(v.openAccess)}${v.apcUsd ? ` ($${v.apcUsd})` : ''}</span>` : ''}
              </div>

              <div class="venue-detail-block">
                ${v.reason ? `<div><strong>${isZh ? '契合理由' : 'Why it fits'}:</strong> ${escapeHtml(v.reason)}</div>` : ''}
                ${v.risks ? `<div><strong>${isZh ? '潜在风险' : 'Risks'}:</strong> ${escapeHtml(v.risks)}</div>` : ''}
                ${v.advice ? `<div><strong>${isZh ? '投稿建议' : 'Advice'}:</strong> ${escapeHtml(v.advice)}</div>` : ''}
                ${v.templateHint ? `<div><strong>${isZh ? '排版模板' : 'Template'}:</strong> ${escapeHtml(v.templateHint)}</div>` : ''}
              </div>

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
                <button type="button" class="btn btn-sm btn-ai-soft" data-extract-venue="${idx}">
                  ✨ ${escapeHtml(t('aiExtractGuideBtn'))}
                </button>
                <button type="button" class="btn btn-sm" data-save-venue="${idx}">
                  ${isSaved ? `★ ${escapeHtml(t('savedWishlistBtn'))}` : `☆ ${escapeHtml(t('saveWishlistBtn'))}`}
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    </section>
  `;
}

export async function openAiGuidelinesExtractorModal(venue, ctx) {
  const { t, lang } = ctx.i18n;
  const isZh = lang.startsWith('zh');

  if (venue.guidelinesUrl) {
    await ensureOriginPermission(venue.guidelinesUrl).catch(() => {});
  }

  openModal({
    title: `✨ ${isZh ? 'AI 提炼投稿要求清单' : 'AI Submission Guidelines Checklist'} — ${venue.name}`,
    bodyHtml: `
      <div id="ai-guide-status" style="padding:14px 0;color:var(--text-secondary);">
        ⏳ ${escapeHtml(t('extractingGuidelines'))}
      </div>
    `,
    async onMount(body) {
      try {
        const resp = await sendHubMessage({
          type: 'AP_EXTRACT_GUIDELINES_AI',
          venueName: venue.name,
          guidelinesUrl: venue.guidelinesUrl || venue.homepageUrl || '',
          lang,
        });
        if (!resp?.ok) throw new Error(resp?.error || 'Extraction failed');
        const c = resp.checklist;
        body.innerHTML = `
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
            <span class="chip chip-verified">${c.fetchedFromUrl
              ? (isZh ? '✓ 已抓取官方投稿要求网页解析' : '✓ Parsed from live official page')
              : (isZh ? 'ℹ 基于模型知识生成（请结合官网核对）' : 'ℹ Model summary (verify on official page)')}</span>
            ${venue.guidelinesUrl ? `<a class="btn btn-sm btn-primary" href="${escapeHtml(venue.guidelinesUrl)}" target="_blank" rel="noopener noreferrer">📖 ${escapeHtml(t('guidelinesBtn'))} ↗</a>` : ''}
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;font-size:13px;">
            <div class="card" style="padding:12px 14px;">
              <strong>📏 ${isZh ? '页数与字数限制' : 'Page & Word Limits'}</strong>
              <div style="margin-top:4px;">${escapeHtml(c.pageAndWordLimits || '-')}</div>
            </div>
            <div class="card" style="padding:12px 14px;">
              <strong>📄 ${isZh ? '排版格式与模板' : 'Formatting & Template'}</strong>
              <div style="margin-top:4px;">${escapeHtml(c.formatAndTemplate || '-')}</div>
            </div>
            <div class="card" style="padding:12px 14px;">
              <strong>👀 ${isZh ? '审稿制度' : 'Peer Review Model'}</strong>
              <div style="margin-top:4px;">${escapeHtml(c.reviewModel || '-')}</div>
            </div>
            <div class="card" style="padding:12px 14px;">
              <strong>📎 ${isZh ? '必备投稿材料' : 'Required Submission Materials'}</strong>
              <ul style="margin:6px 0 0;padding-left:18px;">
                ${(c.requiredMaterials || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('') || '<li>-</li>'}
              </ul>
            </div>
            <div class="card" style="padding:12px 14px;">
              <strong>🖼 ${isZh ? '图表与参考文献要求' : 'Figures & References'}</strong>
              <div style="margin-top:4px;">${escapeHtml(c.figuresAndReferences || '-')}</div>
            </div>
            <div class="card" style="padding:12px 14px;">
              <strong>💳 ${isZh ? '开放获取与版面费 (APC)' : 'Open Access & APC'}</strong>
              <div style="margin-top:4px;">${escapeHtml(c.apcAndOpenAccess || '-')}</div>
            </div>
            <div class="card" style="padding:12px 14px;border-color:rgba(217,119,6,0.4);">
              <strong>⚠️ ${isZh ? '形式审查 / 常见退稿雷区' : 'Desk-Reject Warnings'}</strong>
              <ul style="margin:6px 0 0;padding-left:18px;">
                ${(c.deskRejectWarnings || []).map((w) => `<li>${escapeHtml(w)}</li>`).join('') || '<li>-</li>'}
              </ul>
            </div>
          </div>
        `;
      } catch (err) {
        body.innerHTML = `
          <div class="banner banner-warn">
            <span>${escapeHtml(err.message)}</span>
          </div>
          ${venue.guidelinesUrl ? `<a class="btn btn-primary btn-sm" href="${escapeHtml(venue.guidelinesUrl)}" target="_blank" rel="noopener noreferrer">📖 ${escapeHtml(t('guidelinesBtn'))} ↗</a>` : ''}
        `;
      }
    },
  });
}
