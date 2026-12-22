/**
 * Paper Accept — Tab 1: Manuscript Tracking Dashboard.
 */

import { EDITORIAL_STAGES, STAGE_ORDER, TERMINAL_STAGES } from '../core/schema.js';
import { arxivEntry } from '../core/arxiv-record.js';
import { daysElapsedSince, normalizeDateIso } from '../core/stage-classifier.js';
import { renderManuscriptsCsv, renderManuscriptsMarkdown } from '../core/archive-codec.js';
import { addJournalsButton, bindAddJournals } from './journal-enrollment.js';
import {
  closeModal,
  downloadTextFile,
  escapeHtml,
  openModal,
  renderStagePill,
  sendHubMessage,
  showToast,
} from './ui-kit.js';

let searchQuery = '';
const collapsedIds = new Set();

export function renderDashboardTab(stage, ctx) {
  const { t, lang } = ctx.i18n;
  const isZh = lang.startsWith('zh');
  const prefs = ctx.state.preferences || {};
  const allPapers = ctx.state.manuscripts || [];

  const activeCount = allPapers.filter((m) => !m.archived && !TERMINAL_STAGES.has(m.stage)).length;
  const revisionCount = allPapers.filter((m) => !m.archived && m.stage === EDITORIAL_STAGES.REVISION).length;
  const acceptedCount = allPapers.filter((m) => m.stage === EDITORIAL_STAGES.ACCEPTED).length;
  const recentChanges = (ctx.state.unreadChanges || []).length;

  const filtered = allPapers.filter((m) => {
    if (!prefs.showArchived && (m.archived || m.stage === EDITORIAL_STAGES.WITHDRAWN)) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    return [m.title, m.journal, m.manuscriptId, m.rawStatus, m.publisher, m.notes]
      .some((field) => String(field || '').toLowerCase().includes(q));
  });

  const groupBy = prefs.dashboardGroupBy || 'journal';
  const groups = groupManuscripts(filtered, groupBy, t);

  stage.innerHTML = `
    ${ctx.isWelcome ? `
      <div class="banner banner-info">
        <div>
          <strong>🎉 ${isZh ? '欢迎使用 Paper Accept！' : 'Welcome to Paper Accept!'}</strong>
          <div style="margin-top:2px;color:var(--text-secondary);">
            ${isZh
              ? '第 1 步：前往「平台与账号」连接投稿系统，或在投稿网站点扩展图标；第 2 步：前往「设置与 API」填入大模型 API，即可开启 AI 智能选刊与投稿要求直达。'
              : 'Step 1: Connect your submission portals or capture from any submission tab. Step 2: Configure your LLM API in Settings & API to unlock AI venue recommendations.'}
          </div>
        </div>
        <div class="actions-row">
          <button type="button" class="btn btn-primary btn-sm" id="welcome-go-portals">${escapeHtml(t('connectNow'))}</button>
          <button type="button" class="btn btn-ai btn-sm" id="welcome-go-settings">${escapeHtml(t('goConfigureApi'))}</button>
        </div>
      </div>
    ` : ''}

    <div class="page-header">
      <div>
        <h1 class="page-title">${escapeHtml(t('navDashboard'))}</h1>
        <p class="page-subtitle">${escapeHtml(t('appSubtitle'))}</p>
      </div>
      <div class="actions-row">
        <button type="button" class="btn btn-primary" id="dash-sync-all">↻ ${escapeHtml(t('refreshAll'))}</button>
        ${addJournalsButton(isZh)}
        <button type="button" class="btn" id="dash-add-manual">+ ${escapeHtml(t('addManual'))}</button>
        <button type="button" class="btn" id="dash-export-md">${escapeHtml(t('exportMd'))}</button>
        <button type="button" class="btn" id="dash-export-csv">${escapeHtml(t('exportCsv'))}</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-value" style="color:var(--brand);">${activeCount}</div>
        <div class="kpi-label">${escapeHtml(t('activeCountLabel'))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:var(--warn);">${revisionCount}</div>
        <div class="kpi-label">${escapeHtml(t('revisionCountLabel'))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:var(--ok);">${acceptedCount}</div>
        <div class="kpi-label">${escapeHtml(t('acceptedCountLabel'))}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:var(--ai);">${recentChanges}</div>
        <div class="kpi-label">${escapeHtml(t('changesCountLabel'))}</div>
      </div>
    </div>

    <div class="toolbar">
      <input type="search" class="input" id="dash-search" style="max-width:340px;"
        placeholder="${escapeHtml(t('searchPapersPlaceholder'))}" value="${escapeHtml(searchQuery)}">
      <button type="button" class="btn btn-sm ${groupBy === 'journal' ? 'btn-soft' : ''}" id="dash-group-journal">${escapeHtml(t('groupByJournal'))}</button>
      <button type="button" class="btn btn-sm ${groupBy === 'stage' ? 'btn-soft' : ''}" id="dash-group-stage">${escapeHtml(t('groupByStage'))}</button>
      <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;color:var(--text-secondary);margin-left:auto;cursor:pointer;">
        <input type="checkbox" id="dash-show-archived" ${prefs.showArchived ? 'checked' : ''}>
        ${escapeHtml(t('showArchived'))}
      </label>
    </div>

    <div id="dash-list-root">
      ${filtered.length === 0 ? `
        <div class="empty-state">
          <h3>${escapeHtml(t('emptyPapersTitle'))}</h3>
          <p>${escapeHtml(t('emptyPapersDesc'))}</p>
          <div class="actions-row" style="justify-content:center;">
            <button type="button" class="btn btn-primary" id="empty-connect">${escapeHtml(t('connectNow'))}</button>
            <button type="button" class="btn btn-ai" id="empty-advisor">✨ ${escapeHtml(t('tryAiAdvisor'))}</button>
            <button type="button" class="btn" id="empty-manual">+ ${escapeHtml(t('addManual'))}</button>
          </div>
        </div>
      ` : groups.map(([groupLabel, items]) => `
        <section class="journal-group">
          <div class="journal-group-head">
            <div class="journal-group-title">
              <span>${escapeHtml(groupLabel)}</span>
              <span class="chip">${items.length}</span>
            </div>
            ${groupBy === 'journal' ? `
              <button type="button" class="btn btn-sm btn-soft" data-find-guide="${escapeHtml(groupLabel)}">
                📖 ${escapeHtml(t('findGuidelinesBtn'))}
              </button>
            ` : ''}
          </div>
          ${items.map((m) => renderPaperRow(m, t, isZh)).join('')}
        </section>
      `).join('')}
    </div>
  `;

  bindAddJournals(stage, ctx);
  stage.querySelector('#welcome-go-portals')?.addEventListener('click', () => {
    ctx.isWelcome = false;
    ctx.navigate('portals');
  });
  stage.querySelector('#welcome-go-settings')?.addEventListener('click', () => {
    ctx.isWelcome = false;
    ctx.navigate('settings');
  });

  stage.querySelector('#dash-sync-all')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = t('syncing');
    try {
      const res = await sendHubMessage({ type: 'AP_SYNC_ALL', force: true });
      await ctx.reload();
      const errCount = res?.summary?.errors?.length || 0;
      showToast(
        isZh
          ? `同步完成${errCount ? `（${errCount} 个平台有提醒，详见日志）` : ''}`
          : `Sync finished${errCount ? ` (${errCount} warning(s), see logs)` : ''}`
      );
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = `↻ ${t('refreshAll')}`;
    }
  });

  stage.querySelector('#dash-add-manual')?.addEventListener('click', () => openManuscriptModal(null, ctx));
  stage.querySelector('#empty-manual')?.addEventListener('click', () => openManuscriptModal(null, ctx));
  stage.querySelector('#empty-connect')?.addEventListener('click', () => ctx.navigate('portals'));
  stage.querySelector('#empty-advisor')?.addEventListener('click', () => ctx.navigate('advisor'));

  stage.querySelector('#dash-export-md')?.addEventListener('click', () => {
    const md = renderManuscriptsMarkdown(allPapers, lang);
    downloadTextFile(`paper-accept-manuscripts-${new Date().toISOString().slice(0, 10)}.md`, md, 'text/markdown;charset=utf-8');
    showToast(isZh ? '已导出 Markdown 报告' : 'Exported Markdown report');
  });

  stage.querySelector('#dash-export-csv')?.addEventListener('click', () => {
    const csv = renderManuscriptsCsv(allPapers);
    downloadTextFile(`paper-accept-manuscripts-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv;charset=utf-8');
    showToast(isZh ? '已导出 CSV 表格' : 'Exported CSV table');
  });

  stage.querySelector('#dash-search')?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderDashboardTab(stage, ctx);
  });

  stage.querySelector('#dash-group-journal')?.addEventListener('click', async () => {
    await sendHubMessage({ type: 'AP_SAVE_PREFERENCES', patch: { dashboardGroupBy: 'journal' } });
    await ctx.reload();
  });

  stage.querySelector('#dash-group-stage')?.addEventListener('click', async () => {
    await sendHubMessage({ type: 'AP_SAVE_PREFERENCES', patch: { dashboardGroupBy: 'stage' } });
    await ctx.reload();
  });

  stage.querySelector('#dash-show-archived')?.addEventListener('change', async (e) => {
    await sendHubMessage({ type: 'AP_SAVE_PREFERENCES', patch: { showArchived: e.target.checked } });
    await ctx.reload();
  });

  stage.querySelectorAll('[data-toggle-id]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.toggleId;
      if (collapsedIds.has(id)) collapsedIds.delete(id);
      else collapsedIds.add(id);
      renderDashboardTab(stage, ctx);
    });
  });

  stage.querySelectorAll('[data-find-guide]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctx.navigate('guidelines', { guidelinesQuery: btn.dataset.findGuide });
    });
  });

  stage.querySelectorAll('[data-ai-retarget]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const paper = allPapers.find((p) => p.id === btn.dataset.aiRetarget);
      if (!paper) return;
      ctx.navigate('advisor', {
        advisorInput: {
          title: paper.title,
          abstract: paper.abstract || '',
          extraNotes: paper.journal
            ? (isZh ? `当前/曾投期刊：${paper.journal}（状态：${paper.rawStatus}）` : `Previous/current venue: ${paper.journal} (${paper.rawStatus})`)
            : '',
        },
      });
    });
  });

  stage.querySelectorAll('[data-edit-paper]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const paper = allPapers.find((p) => p.id === btn.dataset.editPaper);
      if (paper) openManuscriptModal(paper, ctx);
    });
  });

  stage.querySelectorAll('[data-archive-paper]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const paper = allPapers.find((p) => p.id === btn.dataset.archivePaper);
      if (!paper) return;
      await sendHubMessage({ type: 'AP_UPDATE_MANUSCRIPT', id: paper.id, patch: { archived: !paper.archived } });
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-delete-paper]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = confirm(isZh ? '确定删除这篇稿件的本地追踪记录吗？' : 'Delete this manuscript from local tracking?');
      if (!ok) return;
      await sendHubMessage({ type: 'AP_DELETE_MANUSCRIPT', id: btn.dataset.deletePaper });
      await ctx.reload();
    });
  });
}

function renderTimeline(events, t) {
  return (events || []).slice().reverse().map((ev) => `
    <div class="timeline-item">
      <span class="timeline-date">${escapeHtml(ev.date || normalizeDateIso(ev.at) || '—')}</span>
      ${renderStagePill(ev.stage, t)}
      <span>${escapeHtml(ev.rawStatus)}</span>
    </div>
  `).join('');
}

function renderPaperRow(m, t, isZh) {
  const expanded = !collapsedIds.has(m.id);
  const mts = m.portalId === 'nature_mts';
  const arxiv = m.portalId === 'arxiv' ? arxivEntry(m.manuscriptId, m.rawStatus) : null;
  const publicPreprint = m.stage === EDITORIAL_STAGES.PREPRINT && (m.portalId !== 'arxiv' || Boolean(arxiv?.pdfUrl));
  const detailUrl = arxiv?.sourceUrl || m.detailUrl;
  const detailLabel = publicPreprint ? (isZh ? '查看预印本' : 'View preprint')
    : arxiv ? (isZh ? '作者中心' : 'Author dashboard') : t('openPortalBtn');
  const awaitingStatus = mts && m.rawStatus === 'Live Manuscripts';
  const days = mts ? daysElapsedSince(awaitingStatus ? null : m.statusDate) : daysElapsedSince(m.statusDate || m.lastChangedAt);
  const title = mts && m.title === m.manuscriptId
    ? m.manuscriptId + (isZh ? ' · 题目待获取' : ' · Title unavailable') : m.title;
  const c = m.reviewCounters;

  return `
    <div class="paper-row">
      <div class="paper-top">
        <div style="min-width:0;">
          <button type="button" class="paper-title" data-toggle-id="${escapeHtml(m.id)}" aria-expanded="${expanded}">
            ${expanded ? '▾' : '▸'} ${escapeHtml(title)}
          </button>
          <div class="paper-status-raw">
            <strong>${escapeHtml(m.rawStatus)}</strong>
            ${arxiv?.stage === EDITORIAL_STAGES.ON_HOLD ? (isZh ? ' · arXiv 正在检查，本次提交尚未公开' : ' · arXiv is checking this submission. It is not public yet.') : ''}
            ${arxiv?.previewUrl ? ` · <a href="${escapeHtml(arxiv.previewUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? '预览 PDF（需登录）' : 'Preview PDF (sign-in required)'} ↗</a>` : ''}
            ${arxiv?.pdfUrl && publicPreprint ? ` · <a href="${escapeHtml(arxiv.pdfUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? '公开 PDF' : 'Public PDF'} ↗</a>` : ''}
            ${awaitingStatus ? ` · <a href="https://researcher.nature.com/your-submissions" target="_blank" rel="noopener noreferrer">${isZh ? '在 Researcher Home 查看详细状态' : 'Check status in Researcher Home'} ↗</a>` : ''}
            ${c ? `
              <span class="chip" style="margin-left:6px;">
                ${isZh ? '审稿进度' : 'Reviews'}:
                ${c.completed ?? 0}/${c.accepted ?? '-'} (${isZh ? '邀请' : 'invited'} ${c.invited ?? '-'})
              </span>
            ` : ''}
          </div>
          <div class="paper-meta">
            ${m.manuscriptId ? `<span class="chip mono">${escapeHtml(m.manuscriptId)}</span>` : ''}
            ${m.publisher ? `<span class="chip">${escapeHtml(m.publisher)}</span>` : ''}
            ${m.submittedDate ? `<span>${escapeHtml(t('submittedOn', { date: m.submittedDate }))}</span>` : ''}
            ${mts && !m.submittedDate && Number.isInteger(m.mtsDays) ? `<span>· ${isZh ? '官网显示 ' + m.mtsDays + ' 天' : m.mtsDays + ' days on MTS'}</span>` : ''}
            ${!awaitingStatus && m.statusDate ? `<span>· ${escapeHtml(mts ? (isZh ? '本阶段始于 ' : 'Stage started ') + m.statusDate : t('updatedOn', { date: m.statusDate }))}</span>` : ''}
            ${days !== null ? `<span>· ${escapeHtml(t('daysInStage', { days }))}</span>` : ''}
            ${m.revisionRound > 0 && !publicPreprint ? `<span class="chip">R${m.revisionRound}</span>` : ''}
          </div>
        </div>
        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;flex-shrink:0;">
          ${renderStagePill(m.stage, t)}
          <div class="actions-row">
            <button type="button" class="btn btn-sm btn-ai-soft" data-ai-retarget="${escapeHtml(m.id)}">✨ ${escapeHtml(t('aiRetargetBtn'))}</button>
            <button type="button" class="btn btn-sm" data-edit-paper="${escapeHtml(m.id)}">${escapeHtml(t('editNotesBtn'))}</button>
            ${detailUrl ? `<a class="btn btn-sm" href="${escapeHtml(detailUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(detailLabel)} ↗</a>` : ''}
            <button type="button" class="btn btn-sm btn-danger" data-delete-paper="${escapeHtml(m.id)}" title="${escapeHtml(t('deleteBtn'))}">🗑</button>
          </div>
        </div>
      </div>

      ${expanded ? `
        <div class="timeline">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong style="font-size:12.5px;">${escapeHtml(publicPreprint && m.portalHistory?.length ? (isZh ? '版本历史' : 'Version history') : t('timelineTitle'))}</strong>
            <div class="actions-row">
              <button type="button" class="btn btn-sm" data-find-guide="${escapeHtml(m.journal)}">📖 ${escapeHtml(t('findGuidelinesBtn'))}</button>
              <button type="button" class="btn btn-sm" data-archive-paper="${escapeHtml(m.id)}">${escapeHtml(m.archived ? t('unarchiveBtn') : t('archiveBtn'))}</button>
              <button type="button" class="btn btn-sm btn-danger" data-delete-paper="${escapeHtml(m.id)}">${escapeHtml(t('deleteBtn'))}</button>
            </div>
          </div>
          ${m.notes ? `<div style="font-size:12.5px;margin-bottom:8px;color:var(--text-secondary);">📝 ${escapeHtml(m.notes)}</div>` : ''}
          ${m.portalHistory?.length ? `
            ${renderTimeline(m.portalHistory, t)}
            <details>
              <summary>${isZh ? '本地追踪记录' : 'Local tracking history'}</summary>
              ${renderTimeline(m.history, t)}
            </details>
          ` : renderTimeline(m.history, t)}
        </div>
      ` : ''}
    </div>
  `;
}

function groupManuscripts(list, groupBy, t) {
  const map = new Map();
  if (groupBy === 'stage') {
    for (const s of STAGE_ORDER) {
      const items = list.filter((m) => (m.stage || 'unknown') === s);
      if (items.length) map.set(t(`stage_${s}`), items);
    }
    return Array.from(map.entries());
  }

  for (const m of list) {
    const key = m.journal || 'Unknown Journal';
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(m);
  }
  return Array.from(map.entries());
}

function openManuscriptModal(existing, ctx) {
  const isZh = ctx.i18n.lang.startsWith('zh');
  const title = existing
    ? (isZh ? '编辑 / 更新稿件状态' : 'Edit / Update Manuscript')
    : (isZh ? '手动登记稿件' : 'Add Manuscript Manually');

  openModal({
    title,
    bodyHtml: `
      <form id="ms-form" class="form-grid">
        <div class="field span-2">
          <label>${isZh ? '论文标题 *' : 'Paper Title *'}</label>
          <input class="input" name="title" required value="${escapeHtml(existing?.title || '')}">
        </div>
        <div class="field">
          <label>${isZh ? '目标期刊 / 会议 *' : 'Journal / Conference *'}</label>
          <input class="input" name="journal" required value="${escapeHtml(existing?.journal || '')}" placeholder="e.g. IEEE TPAMI / Applied Energy">
        </div>
        <div class="field">
          <label>${isZh ? '稿件编号 (可选)' : 'Manuscript ID (optional)'}</label>
          <input class="input" name="manuscriptId" value="${escapeHtml(existing?.manuscriptId || '')}" placeholder="e.g. TPAMI-2026-03-0123">
        </div>
        <div class="field">
          <label>${isZh ? '当前状态文本 *' : 'Current Status *'}</label>
          <input class="input" name="rawStatus" required value="${escapeHtml(existing?.rawStatus || 'Submitted to Journal')}" placeholder="Under Review / Major Revision / Accepted">
        </div>
        <div class="field">
          <label>${isZh ? '投稿日期' : 'Submission Date'}</label>
          <input class="input" type="date" name="submittedDate" value="${escapeHtml(existing?.submittedDate || new Date().toISOString().slice(0, 10))}">
        </div>
        <div class="field span-2">
          <label>${isZh ? '投稿系统/追踪网址 (可选)' : 'Tracking / Portal URL (optional)'}</label>
          <input class="input" type="url" name="detailUrl" value="${escapeHtml(existing?.detailUrl || '')}" placeholder="https://...">
        </div>
        <div class="field span-2">
          <label>${isZh ? '摘要（可用于一键 AI 选刊/转投推荐）' : 'Abstract (optional, useful for AI Venue Advisor)'}</label>
          <textarea class="textarea" name="abstract">${escapeHtml(existing?.abstract || '')}</textarea>
        </div>
        <div class="field span-2">
          <label>${isZh ? '备注' : 'Notes'}</label>
          <input class="input" name="notes" value="${escapeHtml(existing?.notes || '')}">
        </div>
        <div class="span-2 actions-row" style="justify-content:flex-end;">
          <button type="button" class="btn" id="ms-cancel">${isZh ? '取消' : 'Cancel'}</button>
          <button type="submit" class="btn btn-primary">${isZh ? '保存' : 'Save'}</button>
        </div>
      </form>
    `,
    onMount(body) {
      body.querySelector('#ms-cancel')?.addEventListener('click', closeModal);
      body.querySelector('#ms-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const entry = Object.fromEntries(fd.entries());
        if (existing) {
          await sendHubMessage({ type: 'AP_UPDATE_MANUSCRIPT', id: existing.id, patch: entry });
        } else {
          await sendHubMessage({ type: 'AP_ADD_MANUAL_MANUSCRIPT', entry });
        }
        closeModal();
        showToast(isZh ? '稿件已保存' : 'Manuscript saved');
        await ctx.reload();
      });
    },
  });
}
