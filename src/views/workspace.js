/**
 * Paper Accept — Full Workspace shell controller & tab router.
 */

import { createTranslator, formatRelativeTime } from '../core/locale-engine.js';
import { STORAGE_KEYS } from '../core/schema.js';
import { applyTheme, sendHubMessage } from './ui-kit.js';
import { renderDashboardTab } from './tab-dashboard.js';
import { renderAdvisorTab } from './tab-advisor.js';
import { renderGuidelinesTab } from './tab-guidelines.js';
import { renderPortalsTab } from './tab-portals.js';
import { renderSettingsTab } from './tab-settings.js';

const VALID_TABS = new Set(['dashboard', 'advisor', 'guidelines', 'portals', 'settings']);

const ctx = {
  state: null,
  i18n: createTranslator('auto'),
  activeTab: 'dashboard',
  draftAdvisorInput: null,
  draftGuidelinesQuery: '',
  isWelcome: false,

  async reload() {
    const resp = await sendHubMessage({ type: 'AP_GET_BOOTSTRAP_STATE' });
    if (!resp?.ok) throw new Error(resp?.error || 'Failed to load workspace state');
    ctx.state = resp.data;
    ctx.i18n = createTranslator(ctx.state.preferences?.language);
    applyTheme(ctx.state.preferences?.theme);
    updateShellChrome();
    renderCurrentTab();
  },

  navigate(tab, payload = {}) {
    if (!VALID_TABS.has(tab)) tab = 'dashboard';
    ctx.activeTab = tab;
    if (payload.advisorInput) ctx.draftAdvisorInput = payload.advisorInput;
    if (payload.guidelinesQuery !== undefined) ctx.draftGuidelinesQuery = payload.guidelinesQuery;
    if (location.hash !== `#${tab}`) {
      history.replaceState(null, '', `#${tab}`);
    }
    updateShellChrome();
    if (tab === 'dashboard' && pendingDashboardUpdate) refreshDashboardIfNeeded();
    else renderCurrentTab();
  },
};

function updateShellChrome() {
  const { t, lang } = ctx.i18n;
  document.documentElement.lang = lang;
  document.getElementById('ws-brand-tag').textContent = lang.startsWith('zh')
    ? '稿件追踪 · AI 智能选刊'
    : 'Tracker & AI Advisor';

  document.querySelectorAll('#ws-nav [data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });

  document.querySelectorAll('#ws-nav .nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === ctx.activeTab);
  });

  const unreadCount = ctx.state?.unreadChanges?.length || 0;
  const badge = document.getElementById('ws-badge-changes');
  if (badge) {
    badge.style.display = unreadCount > 0 ? 'inline-flex' : 'none';
    badge.textContent = String(unreadCount);
  }

  const llmState = ctx.state?.llmProfiles;
  const activeProfile = llmState?.profiles?.find((p) => p.id === llmState.activeId) || llmState?.profiles?.[0];
  const llmEl = document.getElementById('ws-active-llm-pill');
  if (llmEl) {
    llmEl.textContent = activeProfile
      ? `AI: ${activeProfile.model}`
      : (lang.startsWith('zh') ? 'AI: 未配置 API' : 'AI: Not configured');
  }

  const syncEl = document.getElementById('ws-last-sync-label');
  if (syncEl) {
    const last = ctx.state?.syncState?.lastGlobalSyncAt;
    syncEl.textContent = last
      ? t('popupLastSync', { time: formatRelativeTime(last, lang) })
      : t('popupNeverSynced');
  }
}

function renderCurrentTab() {
  const stage = document.getElementById('ws-stage');
  if (!stage || !ctx.state) return;

  switch (ctx.activeTab) {
    case 'advisor':
      renderAdvisorTab(stage, ctx);
      break;
    case 'guidelines':
      renderGuidelinesTab(stage, ctx);
      break;
    case 'portals':
      renderPortalsTab(stage, ctx);
      break;
    case 'settings':
      renderSettingsTab(stage, ctx);
      break;
    case 'dashboard':
    default:
      renderDashboardTab(stage, ctx);
      break;
  }
}

document.querySelectorAll('#ws-nav .nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    ctx.navigate(btn.dataset.tab);
  });
});

window.addEventListener('hashchange', () => {
  const hash = location.hash.replace(/^#/, '');
  if (VALID_TABS.has(hash) && hash !== ctx.activeTab) {
    ctx.navigate(hash);
  }
});

// A journal tab can capture status while the workspace is open. Refresh the
// dashboard on return without polling the journal or replacing an open form.
let pendingDashboardUpdate = false;
function refreshDashboardIfNeeded() {
  if (!pendingDashboardUpdate || document.hidden || ctx.activeTab !== 'dashboard'
      || document.querySelector('#ap-modal-body, #dash-sync-all:disabled')) return;
  pendingDashboardUpdate = false;
  ctx.reload().catch(() => { pendingDashboardUpdate = true; });
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes[STORAGE_KEYS.MANUSCRIPTS]) return;
  pendingDashboardUpdate = true;
  refreshDashboardIfNeeded();
});
document.addEventListener('visibilitychange', refreshDashboardIfNeeded);

(async () => {
  const rawHash = location.hash.replace(/^#/, '');
  if (rawHash === 'welcome') {
    ctx.isWelcome = true;
    ctx.activeTab = 'dashboard';
  } else if (VALID_TABS.has(rawHash)) {
    ctx.activeTab = rawHash;
  }
  await ctx.reload();
  if (ctx.state?.unreadChanges?.length) {
    sendHubMessage({ type: 'AP_CLEAR_UNREAD' }).catch(() => {});
  }
})();
