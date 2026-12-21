/**
 * Accept paper — Background polling orchestrator, notification dispatcher,
 * and toolbar badge updater.
 */

import { defaultRepository } from '../core/paper-repository.js';
import { defaultCipherBox } from '../core/cipher-box.js';
import { createTranslator } from '../core/locale-engine.js';
import { ERROR_CODES, PortalTransportError } from '../core/safe-fetch.js';
import {
  getLiveSyncUrlsForAccount,
  getPortalMeta,
  runAccountConnector,
  runDirectTrackerConnector,
  syncCustomWebWatch,
} from '../connectors/registry.js';
import { isUserActiveOnPortal, renewPortalSessionInWindow } from './session-runner.js';
import { inspectPortalInLiveTab } from './live-tab-reader.js';

const SPA_LIVE_TAB_PORTALS = new Set([
  'springer_snapp',
  'wiley',
  'ieee_rex',
  'mdpi',
  'editorial_manager',
  'aip',
  'siam',
  'agu',
  'scholarone',
]);

let syncInProgress = false;

export async function refreshExtensionBadge(repo = defaultRepository) {
  if (typeof chrome === 'undefined' || !chrome.action) return;
  const unread = await repo.getUnreadChanges();
  const count = unread.length;
  await chrome.action.setBadgeText({ text: count > 0 ? String(Math.min(count, 99)) : '' });
  if (count > 0) {
    await chrome.action.setBadgeBackgroundColor({ color: '#0f766e' });
  }
}

async function notifyStatusEvents(events, prefs) {
  if (!prefs.notificationsEnabled || !events.length) return;
  if (typeof chrome === 'undefined' || !chrome.notifications) return;

  const { t } = createTranslator(prefs.language);

  for (const ev of events.slice(0, 5)) {
    const title = ev.kind === 'new_manuscript' ? t('notifNewTitle') : t('notifChangedTitle');
    const message = ev.kind === 'new_manuscript'
      ? `${ev.journal}: ${ev.title} (${ev.toStatus})`
      : `${ev.journal} · ${ev.title}\n${ev.fromStatus || '-'} → ${ev.toStatus}`;

    chrome.notifications.create(`ap_ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/brand/icon-128.png'),
      title,
      message,
      priority: 2,
    });
  }
}

async function notifyHumanChallenge(account, prefs) {
  if (!prefs.notificationsEnabled || typeof chrome === 'undefined' || !chrome.notifications) return;
  const { t } = createTranslator(prefs.language);
  chrome.notifications.create(`ap_cap_${account.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('assets/brand/icon-128.png'),
    title: t('notifChallengeTitle'),
    message: `${account.label || account.portalId} requires CAPTCHA or 2FA verification in the opened browser window.`,
    priority: 2,
  });
}

/**
 * Syncs a single portal account, automatically attempting minimized-window session
 * renewal if credentials exist and have not been rejected.
 */
export async function syncSingleAccount(account, options = {}) {
  const repo = options.repo || defaultRepository;
  const cipher = options.cipher || defaultCipherBox;
  const prefs = await repo.getPreferences();

  if (account.credentialRejected && !options.force) {
    return { ok: false, skipped: true, reason: 'Credentials rejected; awaiting user update.' };
  }

  // Respect ScholarOne active session cooldown unless explicitly forced
  if (account.portalId === 'scholarone' && !options.force) {
    const active = await isUserActiveOnPortal('manuscriptcentral.com');
    if (active) {
      await repo.appendSyncLog('info', 'scholarone', 'Skipped sync because user is actively browsing ScholarOne.');
      return { ok: true, skipped: true, count: 0 };
    }
  }

  try {
    let records = [];
    let fetchError = null;
    try {
      records = await runAccountConnector(account, { fetchImpl: options.fetchImpl });
    } catch (err) {
      fetchError = err;
    }

    // For modern JS-rendered SPA portals (Springer Nature SNAPP, Wiley, IEEE ReX, etc.)
    // or when fetch() fails/returns 0 on a session portal, hydrate via real browser tab!
    const shouldTryLiveTab = SPA_LIVE_TAB_PORTALS.has(account.portalId)
      && typeof chrome !== 'undefined'
      && chrome.windows?.create
      && (records.length === 0 || (fetchError instanceof PortalTransportError && [ERROR_CODES.NETWORK_ERROR, ERROR_CODES.AUTH_EXPIRED].includes(fetchError.code)))
      && !(fetchError instanceof PortalTransportError && fetchError.code === ERROR_CODES.PARSE_ERROR);

    if (shouldTryLiveTab) {
      const liveUrls = getLiveSyncUrlsForAccount(account);
      await repo.appendSyncLog('info', account.portalId, `Hydrating live tab for ${account.label}: ${liveUrls[0]}`);
      const live = await inspectPortalInLiveTab({
        portalId: account.portalId,
        urls: liveUrls,
      });
      if (live.manuscripts.length > 0) {
        records = live.manuscripts;
        fetchError = null;
      } else if (live.explicitEmpty) {
        records = [];
        fetchError = null;
      } else if (fetchError) {
        throw fetchError;
      }
    } else if (fetchError) {
      throw fetchError;
    }

    const merged = await repo.mergeObservedManuscripts(account.portalId, records);
    const zeroNotice = records.length === 0
      ? '已连接但未在当前页面识别到稿件：请确认已在浏览器登录该账号，并可在投稿列表页点工具栏图标一键捕获。'
      : null;

    await repo.upsertPortalAccount({
      ...account,
      lastCheckedAt: Date.now(),
      lastSyncedCount: records.length,
      lastError: zeroNotice,
      credentialRejected: false,
    });
    await notifyStatusEvents(merged.changeEvents, prefs);
    await refreshExtensionBadge(repo);
    await repo.appendSyncLog('info', account.portalId, `Synced ${records.length} manuscript(s) from ${account.label}.`);
    return {
      ok: true,
      count: records.length,
      changes: merged.changeEvents.length,
      notice: zeroNotice,
    };
  } catch (err) {
    // Attempt automatic minimized-window login if session expired and we hold encrypted credentials
    if (err instanceof PortalTransportError && err.code === ERROR_CODES.AUTH_EXPIRED && account.hasSecret) {
      const secret = await cipher.getSecret(`acct:${account.id}`);
      const meta = getPortalMeta(account.portalId);
      const loginUrl = account.siteUrl || meta?.defaultLoginUrl;
      if (secret?.username && secret?.password && loginUrl) {
        try {
          await repo.appendSyncLog('info', account.portalId, `Session expired for ${account.label}; attempting minimized-window sign-in.`);
          await renewPortalSessionInWindow({
            account,
            secret,
            loginUrl,
            onHumanChallenge: (acct) => notifyHumanChallenge(acct, prefs),
          });
          // Retry read-only fetch once signed in
          const records = await runAccountConnector(account, { fetchImpl: options.fetchImpl });
          const merged = await repo.mergeObservedManuscripts(account.portalId, records);
          await repo.upsertPortalAccount({
            ...account,
            lastCheckedAt: Date.now(),
            lastSyncedCount: records.length,
            lastError: null,
            credentialRejected: false,
          });
          await notifyStatusEvents(merged.changeEvents, prefs);
          await refreshExtensionBadge(repo);
          return { ok: true, count: records.length, changes: merged.changeEvents.length, reloggedIn: true };
        } catch (loginErr) {
          const rejected = loginErr instanceof PortalTransportError && loginErr.code === ERROR_CODES.INVALID_CREDENTIALS;
          await repo.upsertPortalAccount({
            ...account,
            lastCheckedAt: Date.now(),
            lastError: loginErr.message,
            credentialRejected: rejected,
          });
          await repo.appendSyncLog('error', account.portalId, `Auto-login failed for ${account.label}: ${loginErr.message}`);
          return { ok: false, error: loginErr.message, code: loginErr.code || 'LOGIN_FAILED' };
        }
      }
    }

    await repo.upsertPortalAccount({
      ...account,
      lastCheckedAt: Date.now(),
      lastError: err?.message || 'Sync error',
    });
    await repo.appendSyncLog('warn', account.portalId, `Sync issue (${account.label}): ${err?.message || err}`);
    return { ok: false, error: err?.message || 'Sync failed', code: err?.code || 'SYNC_ERROR' };
  }
}

export async function syncSingleDirectTracker(tracker, options = {}) {
  const repo = options.repo || defaultRepository;
  const prefs = await repo.getPreferences();
  try {
    let records = [];
    let fetchError = null;
    try {
      records = await runDirectTrackerConnector(tracker, { fetchImpl: options.fetchImpl });
    } catch (err) {
      fetchError = err;
    }

    // Elsevier Track is a client-rendered SPA; hydrate in a minimized tab if raw fetch could not parse
    const needsElsevierLive = tracker.kind === 'elsevier'
      && typeof chrome !== 'undefined'
      && chrome.windows?.create
      && (records.length === 0 || (records.length === 1 && /Open Elsevier tracking page/i.test(records[0].rawStatus)));

    if (needsElsevierLive) {
      const url = `https://track.authorhub.elsevier.com/?uuid=${encodeURIComponent(tracker.token)}`;
      const live = await inspectPortalInLiveTab({ portalId: 'elsevier', urls: [url] });
      if (live.manuscripts.length > 0) {
        records = live.manuscripts;
        fetchError = null;
      }
    }

    if (fetchError && records.length === 0) throw fetchError;

    const merged = await repo.mergeObservedManuscripts(tracker.kind, records);
    await repo.upsertDirectTracker({ ...tracker, lastCheckedAt: Date.now(), lastError: null });
    await notifyStatusEvents(merged.changeEvents, prefs);
    await refreshExtensionBadge(repo);
    await repo.appendSyncLog('info', tracker.kind, `Synced direct tracker ${tracker.label || tracker.token}.`);
    return { ok: true, count: records.length, changes: merged.changeEvents.length };
  } catch (err) {
    await repo.upsertDirectTracker({ ...tracker, lastCheckedAt: Date.now(), lastError: err?.message || 'Failed' });
    await repo.appendSyncLog('warn', tracker.kind, `Direct tracker failed (${tracker.token}): ${err?.message || err}`);
    return { ok: false, error: err?.message || 'Direct tracker failed' };
  }
}

export async function syncSingleCustomWatch(watch, options = {}) {
  const repo = options.repo || defaultRepository;
  const prefs = await repo.getPreferences();
  try {
    const records = await syncCustomWebWatch(watch, { fetchImpl: options.fetchImpl });
    const merged = await repo.mergeObservedManuscripts('web', records);
    await repo.upsertCustomWatch({ ...watch, lastCheckedAt: Date.now(), lastError: null });
    await notifyStatusEvents(merged.changeEvents, prefs);
    await refreshExtensionBadge(repo);
    await repo.appendSyncLog('info', 'web', `Synced ${records.length} manuscript(s) from ${watch.title}.`);
    return { ok: true, count: records.length, changes: merged.changeEvents.length };
  } catch (err) {
    await repo.upsertCustomWatch({ ...watch, lastCheckedAt: Date.now(), lastError: err?.message || 'Failed' });
    await repo.appendSyncLog('warn', 'web', `Custom watch failed (${watch.title}): ${err?.message || err}`);
    return { ok: false, error: err?.message || 'Custom watch failed' };
  }
}

/**
 * Runs a full background synchronization pass across all enabled accounts,
 * direct trackers, and custom web watches.
 */
export async function runFullSync(options = {}) {
  if (syncInProgress && !options.force) {
    return { ok: true, skipped: true, reason: 'Sync already running' };
  }

  const repo = options.repo || defaultRepository;
  syncInProgress = true;
  await repo.setGlobalSyncState({ inFlight: true });

  const summary = {
    startedAt: Date.now(),
    accountsSynced: 0,
    directSynced: 0,
    watchesSynced: 0,
    totalChanges: 0,
    errors: [],
  };

  try {
    const [accounts, trackers, watches] = await Promise.all([
      repo.getPortalAccounts(),
      repo.getDirectTrackers(),
      repo.getCustomWatches(),
    ]);

    for (const account of accounts.filter((a) => a.enabled)) {
      const res = await syncSingleAccount(account, options);
      summary.accountsSynced += 1;
      if (res.changes) summary.totalChanges += res.changes;
      if (!res.ok && !res.skipped) summary.errors.push({ scope: account.label, error: res.error });
    }

    for (const tracker of trackers.filter((t) => t.enabled)) {
      const res = await syncSingleDirectTracker(tracker, options);
      summary.directSynced += 1;
      if (res.changes) summary.totalChanges += res.changes;
      if (!res.ok) summary.errors.push({ scope: tracker.label || tracker.token, error: res.error });
    }

    for (const watch of watches.filter((w) => w.enabled && w.hasHostPermission)) {
      const res = await syncSingleCustomWatch(watch, options);
      summary.watchesSynced += 1;
      if (res.changes) summary.totalChanges += res.changes;
      if (!res.ok) summary.errors.push({ scope: watch.title, error: res.error });
    }

    await repo.setGlobalSyncState({
      inFlight: false,
      lastGlobalSyncAt: Date.now(),
    });
    await refreshExtensionBadge(repo);
    return { ok: true, summary };
  } finally {
    syncInProgress = false;
    await repo.setGlobalSyncState({ inFlight: false }).catch(() => {});
  }
}
