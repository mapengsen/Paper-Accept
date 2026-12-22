/**
 * Paper Accept — Toolbar Quickpanel popup controller.
 */

import { createTranslator, formatRelativeTime } from '../core/locale-engine.js';
import { TERMINAL_STAGES } from '../core/schema.js';
import { authorPortal, isArxivUrl, parseBioRxiv, PREPRINT_SITES } from '../connectors/preprints.js';
import { daysElapsedSince } from '../core/stage-classifier.js';
import { needsScholarOneJournal, SCHOLARONE_SITE_REQUIRED } from '../core/scholarone-url.js';
import {
  applyTheme,
  ensureOriginPermission,
  escapeHtml,
  renderStagePill,
  sendHubMessage,
  showToast,
} from './ui-kit.js';

let appState = null;
let i18n = createTranslator('auto');
let activeTabScan = null;

function openWorkspaceTab(hash = 'dashboard') {
  chrome.tabs.create({ url: chrome.runtime.getURL(`pages/workspace.html#${hash}`) });
  window.close();
}

async function scanCurrentBrowserTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
    return { tab: null, manuscripts: [], elsevierUuid: null };
  }

  if (isArxivUrl(tab.url) && authorPortal(tab.url) !== 'arxiv') {
    return { arxivPublic: true, manuscripts: [] };
  }
  const preprint = parseBioRxiv(tab.url);
  if (preprint) return { preprint, manuscripts: [] };

  // Try asking already-injected inspector first
  try {
    const resp = await chrome.tabs.sendMessage(tab.id, { type: 'AP_INSPECT_CURRENT_PAGE' });
    if (resp?.ok) {
      return { tab, ...resp };
    }
  } catch {
    // Inject on-demand using activeTab permission (works on arbitrary custom portals!)
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['src/injected/page-inspector.js'],
      });
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'AP_INSPECT_CURRENT_PAGE' });
      if (resp?.ok) return { tab, ...resp };
    } catch {
      return { tab, manuscripts: [], elsevierUuid: null };
    }
  }
  return { tab, manuscripts: [], elsevierUuid: null };
}

function renderScanBox() {
  const box = document.getElementById('qp-scan-box');
  if (!box) return;
  const { t } = i18n;

  if (activeTabScan?.arxivPublic) {
    box.innerHTML = '<a class="btn btn-sm" href="https://arxiv.org/user/" target="_blank" rel="noopener noreferrer">' +
      (i18n.lang.startsWith('zh') ? '仅追踪我的 arXiv 文章 ↗' : 'Open my arXiv articles ↗') + '</a>';
    return;
  }
  if (activeTabScan?.preprint) {
    const tracker = activeTabScan.preprint;
    const isZh = i18n.lang.startsWith('zh');
    box.innerHTML = `<strong>${PREPRINT_SITES[tracker.kind].name}</strong>
      <div class="mono" style="margin:6px 0;">${escapeHtml(tracker.token)}</div>
      <button type="button" class="btn btn-primary btn-sm">${isZh ? '追踪最新版本' : 'Track latest version'}</button>`;
    box.querySelector('button').addEventListener('click', async (e) => {
      e.target.disabled = true;
      const resp = await sendHubMessage({ type: 'AP_SAVE_DIRECT_TRACKER', tracker });
      if (resp?.syncResult?.ok) openWorkspaceTab();
      else {
        e.target.disabled = false;
        showToast(resp?.syncResult?.error || resp?.error || 'Failed', 'error');
      }
    });
    return;
  }
  if (activeTabScan?.elsevierUuid) {
    box.innerHTML = `
      <div style="font-size:12.5px;font-weight:600;">Elsevier Track Your Submission</div>
      <div style="font-size:12px;color:var(--text-secondary);">UUID: <span class="mono">${escapeHtml(activeTabScan.elsevierUuid.slice(0, 18))}…</span></div>
      <button type="button" class="btn btn-primary btn-sm" id="qp-track-elsevier">${escapeHtml(t('popupTrackElsevier'))}</button>
    `;
    box.querySelector('#qp-track-elsevier')?.addEventListener('click', async () => {
      const first = activeTabScan.manuscripts?.[0];
      await sendHubMessage({
        type: 'AP_SAVE_DIRECT_TRACKER',
        tracker: {
          kind: 'elsevier',
          token: activeTabScan.elsevierUuid,
          label: first?.title || '',
          sourceUrl: activeTabScan.url,
        },
        syncNow: false,
      });
      if (first) {
        await sendHubMessage({
          type: 'AP_CAPTURE_PAGE_MANUSCRIPTS',
          portalId: 'elsevier',
          pageUrl: activeTabScan.url,
          manuscripts: activeTabScan.manuscripts,
        });
      }
      showToast(i18n.lang.startsWith('zh') ? '已添加 Elsevier 追踪！' : 'Elsevier manuscript tracked!');
      await loadStateAndRender();
    });
    return;
  }

  const found = activeTabScan?.manuscripts || [];
  if (found.length > 0) {
    box.innerHTML = `
      <div style="font-size:12.5px;font-weight:600;">${escapeHtml(activeTabScan.title || new URL(activeTabScan.url).hostname)}</div>
      <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(t('popupTrackFound', { count: found.length }))}</div>
      <button type="button" class="btn btn-primary btn-sm" id="qp-track-detected">${escapeHtml(t('popupTrackFound', { count: found.length }))}</button>
    `;
    box.querySelector('#qp-track-detected')?.addEventListener('click', async () => {
      if (needsScholarOneJournal(activeTabScan.url, activeTabScan.portalId)) {
        showToast(i18n.lang.startsWith('zh') ? SCHOLARONE_SITE_REQUIRED : 'Open the journal-specific ScholarOne Author Center.', 'error');
        return;
      }
      // Use a journal account instead of watching a temporary dashboard URL.
      if (['springer_snapp', 'nature_mts', 'scholarone', 'arxiv', 'biorxiv'].includes(activeTabScan.portalId)) {
        await sendHubMessage({
          type: 'AP_CAPTURE_PAGE_MANUSCRIPTS',
          portalId: activeTabScan.portalId,
          pageUrl: activeTabScan.url,
          manuscripts: found,
          autoConnectPortal: true,
        });
      } else {
        const granted = await ensureOriginPermission(activeTabScan.url);
        await sendHubMessage({
          type: 'AP_SAVE_CUSTOM_WATCH',
          watch: {
            title: activeTabScan.title || new URL(activeTabScan.url).hostname,
            url: activeTabScan.url,
            portalHint: activeTabScan.portalId || 'web',
            hasHostPermission: granted,
          },
          initialManuscripts: found,
        });
      }
      showToast(i18n.lang.startsWith('zh') ? `已开始追踪 ${found.length} 篇稿件！` : `Tracking ${found.length} manuscript(s)!`);
      await loadStateAndRender();
    });
    return;
  }

  box.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
      <span style="font-size:12px;color:var(--text-muted);">${escapeHtml(t('popupNoTrackable'))}</span>
      <button type="button" class="btn btn-sm" id="qp-rescan">${escapeHtml(t('popupScanPage'))}</button>
    </div>
  `;
  box.querySelector('#qp-rescan')?.addEventListener('click', async () => {
    activeTabScan = await scanCurrentBrowserTab();
    renderScanBox();
  });
}

function renderPaperList() {
  const container = document.getElementById('qp-paper-list');
  if (!container || !appState) return;
  const { t } = i18n;

  const activePapers = (appState.manuscripts || []).filter(
    (m) => !m.archived && !TERMINAL_STAGES.has(m.stage)
  );
  const displayList = activePapers.length ? activePapers : (appState.manuscripts || []).slice(0, 6);

  if (!displayList.length) {
    container.innerHTML = `
      <div class="empty-state" style="padding:24px 14px;">
        <div style="font-weight:600;">${escapeHtml(t('emptyPapersTitle'))}</div>
        <p style="font-size:12px;margin:6px 0 12px;">${escapeHtml(t('emptyPapersDesc'))}</p>
        <button type="button" class="btn btn-primary btn-sm" id="qp-empty-connect">${escapeHtml(t('connectNow'))}</button>
      </div>
    `;
    container.querySelector('#qp-empty-connect')?.addEventListener('click', () => openWorkspaceTab('portals'));
    return;
  }

  const grouped = new Map();
  for (const m of displayList) {
    const key = m.journal || 'Unknown Journal';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(m);
  }

  container.innerHTML = Array.from(grouped.entries())
    .map(([journal, items]) => `
      <div class="journal-group" style="margin-bottom:10px;">
        <div class="journal-group-head" style="padding:8px 12px;">
          <span style="font-weight:650;font-size:12.5px;">${escapeHtml(journal)}</span>
          <span class="chip">${items.length}</span>
        </div>
        ${items.map((m) => {
          const days = daysElapsedSince(m.portalId === 'nature_mts' ? m.statusDate : m.statusDate || m.lastChangedAt);
          return `
            <div class="paper-row" style="padding:9px 12px;cursor:pointer;" data-paper-id="${escapeHtml(m.id)}">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                <div style="font-size:12.5px;font-weight:600;line-height:1.35;">${escapeHtml(m.title)}</div>
                ${renderStagePill(m.stage, t)}
              </div>
              <div class="paper-meta" style="margin-top:4px;font-size:11.5px;">
                ${m.manuscriptId ? `<span class="mono">${escapeHtml(m.manuscriptId)}</span>` : ''}
                <span>${escapeHtml(m.rawStatus)}</span>
                ${days !== null ? `<span>· ${escapeHtml(t('daysInStage', { days }))}</span>` : ''}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `)
    .join('');

  container.querySelectorAll('[data-paper-id]').forEach((el) => {
    el.addEventListener('click', () => openWorkspaceTab('dashboard'));
  });
}

async function loadStateAndRender() {
  const resp = await sendHubMessage({ type: 'AP_GET_BOOTSTRAP_STATE' });
  if (!resp?.ok) return;
  appState = resp.data;
  i18n = createTranslator(appState.preferences?.language);
  applyTheme(appState.preferences?.theme);

  const { t, lang } = i18n;
  document.getElementById('qp-open-workspace').textContent = t('openWorkspace');
  document.getElementById('qp-goto-advisor').textContent = `✨ ${t('navAdvisor')}`;
  document.getElementById('qp-goto-guidelines').textContent = `📖 ${t('navGuidelines')}`;
  document.getElementById('qp-open-portals').textContent = t('navPortals');

  const lastSync = appState.syncState?.lastGlobalSyncAt;
  document.getElementById('qp-sync-time').textContent = lastSync
    ? t('popupLastSync', { time: formatRelativeTime(lastSync, lang) })
    : t('popupNeverSynced');

  renderScanBox();
  renderPaperList();

  if (appState.unreadChanges?.length) {
    sendHubMessage({ type: 'AP_CLEAR_UNREAD' }).catch(() => {});
  }
}

document.getElementById('qp-open-workspace')?.addEventListener('click', () => openWorkspaceTab('dashboard'));
document.getElementById('qp-goto-advisor')?.addEventListener('click', () => openWorkspaceTab('advisor'));
document.getElementById('qp-goto-guidelines')?.addEventListener('click', () => openWorkspaceTab('guidelines'));
document.getElementById('qp-open-portals')?.addEventListener('click', (e) => {
  e.preventDefault();
  openWorkspaceTab('portals');
});

document.getElementById('qp-refresh')?.addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  btn.disabled = true;
  btn.textContent = '…';
  try {
    await sendHubMessage({ type: 'AP_SYNC_ALL', force: true });
    await loadStateAndRender();
    showToast(i18n.lang.startsWith('zh') ? '同步完成' : 'Sync finished');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = '↻';
  }
});

(async () => {
  activeTabScan = await scanCurrentBrowserTab();
  await loadStateAndRender();
})();
