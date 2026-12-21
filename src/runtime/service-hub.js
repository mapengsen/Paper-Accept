/**
 * Accept paper — Manifest V3 Service Worker entrypoint.
 * Coordinates periodic polling alarms, encrypted vault access, publisher sync,
 * AI venue recommendation calls, guidelines resolution, and backup import/export.
 */

import { ALARM_NAMES, STORAGE_KEYS } from '../core/schema.js';
import { defaultRepository } from '../core/paper-repository.js';
import { defaultCipherBox } from '../core/cipher-box.js';
import { openEncryptedArchive, sealEncryptedArchive } from '../core/archive-codec.js';
import { testLlmConnection } from '../advisor/llm-gateway.js';
import { recommendVenuesWithAi } from '../advisor/venue-recommender.js';
import {
  extractSubmissionChecklistWithAi,
  lookupCrossrefVenue,
  lookupOpenAlexVenue,
  resolveVenueGuidelines,
} from '../advisor/guidelines-resolver.js';
import { extractElsevierUuid } from '../connectors/elsevier-hub.js';
import { detectPortalFromUrl } from '../connectors/registry.js';
import {
  refreshExtensionBadge,
  runFullSync,
  syncSingleAccount,
  syncSingleCustomWatch,
  syncSingleDirectTracker,
} from './sync-orchestrator.js';

async function reschedulePollingAlarm() {
  const prefs = await defaultRepository.getPreferences();
  await chrome.alarms.clear(ALARM_NAMES.PERIODIC_SYNC);
  const hours = Number(prefs.pollIntervalHours);
  if (hours > 0) {
    chrome.alarms.create(ALARM_NAMES.PERIODIC_SYNC, {
      delayInMinutes: Math.max(15, Math.round(hours * 60)),
      periodInMinutes: Math.max(30, Math.round(hours * 60)),
    });
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await reschedulePollingAlarm();
  await refreshExtensionBadge();
  if (details.reason === 'install') {
    await defaultRepository.driver.set({ [STORAGE_KEYS.ONBOARDING_SEEN]: false });
    chrome.tabs.create({ url: chrome.runtime.getURL('pages/workspace.html#welcome') });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await reschedulePollingAlarm();
  await refreshExtensionBadge();
  // Catch up shortly after browser startup
  setTimeout(() => {
    runFullSync().catch(() => {});
  }, 8000);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAMES.PERIODIC_SYNC) {
    runFullSync().catch(() => {});
  }
});

chrome.notifications.onClicked.addListener(() => {
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/workspace.html#dashboard') });
});

async function getActiveLlmCredentials(profileId = null) {
  const state = await defaultRepository.getLlmProfiles();
  const targetId = profileId || state.activeId;
  const profile = state.profiles.find((p) => p.id === targetId) || state.profiles[0] || null;
  if (!profile) return { profile: null, apiKey: '' };
  const secret = await defaultCipherBox.getSecret(`llm:${profile.id}`);
  return { profile, apiKey: secret?.apiKey || '' };
}

async function handleMessage(msg, sender) {
  switch (msg?.type) {
    case 'AP_GET_BOOTSTRAP_STATE': {
      const [
        manuscripts,
        accounts,
        directTrackers,
        customWatches,
        preferences,
        syncState,
        llmProfiles,
        advisorHistory,
        wishlist,
        unreadChanges,
        syncLogs,
      ] = await Promise.all([
        defaultRepository.getManuscripts(),
        defaultRepository.getPortalAccounts(),
        defaultRepository.getDirectTrackers(),
        defaultRepository.getCustomWatches(),
        defaultRepository.getPreferences(),
        defaultRepository.getSyncState(),
        defaultRepository.getLlmProfiles(),
        defaultRepository.getAdvisorHistory(),
        defaultRepository.getVenueWishlist(),
        defaultRepository.getUnreadChanges(),
        defaultRepository.getSyncLogs(),
      ]);
      return {
        ok: true,
        data: {
          manuscripts,
          accounts,
          directTrackers,
          customWatches,
          preferences,
          syncState,
          llmProfiles,
          advisorHistory,
          wishlist,
          unreadChanges,
          syncLogs,
        },
      };
    }

    case 'AP_SYNC_ALL': {
      return runFullSync({ force: Boolean(msg.force) });
    }

    case 'AP_SYNC_ACCOUNT': {
      const accounts = await defaultRepository.getPortalAccounts();
      const acct = accounts.find((a) => a.id === msg.accountId);
      if (!acct) return { ok: false, error: 'Account not found' };
      return syncSingleAccount(acct, { force: true });
    }

    case 'AP_SYNC_DIRECT_TRACKER': {
      const list = await defaultRepository.getDirectTrackers();
      const item = list.find((t) => t.id === msg.trackerId);
      if (!item) return { ok: false, error: 'Tracker not found' };
      return syncSingleDirectTracker(item);
    }

    case 'AP_SYNC_CUSTOM_WATCH': {
      const list = await defaultRepository.getCustomWatches();
      const item = list.find((w) => w.id === msg.watchId);
      if (!item) return { ok: false, error: 'Watch not found' };
      return syncSingleCustomWatch(item);
    }

    case 'AP_CLEAR_UNREAD': {
      await defaultRepository.clearUnreadChanges();
      await refreshExtensionBadge();
      return { ok: true };
    }

    case 'AP_SAVE_PREFERENCES': {
      const next = await defaultRepository.savePreferences(msg.patch || {});
      if ('pollIntervalHours' in (msg.patch || {})) {
        await reschedulePollingAlarm();
      }
      return { ok: true, preferences: next };
    }

    case 'AP_ADD_MANUAL_MANUSCRIPT': {
      const rec = await defaultRepository.addManualManuscript(msg.entry || {});
      return { ok: true, manuscript: rec };
    }

    case 'AP_UPDATE_MANUSCRIPT': {
      const rec = await defaultRepository.updateManuscript(msg.id, msg.patch || {});
      return { ok: Boolean(rec), manuscript: rec };
    }

    case 'AP_DELETE_MANUSCRIPT': {
      const removed = await defaultRepository.deleteManuscript(msg.id);
      return { ok: removed };
    }

    case 'AP_SAVE_PORTAL_ACCOUNT': {
      const { account, password } = msg;
      const saved = await defaultRepository.upsertPortalAccount({
        ...account,
        hasSecret: Boolean(password) || Boolean(account.hasSecret),
        credentialRejected: false,
      });
      if (password) {
        await defaultCipherBox.putSecret(`acct:${saved.id}`, {
          username: saved.username,
          password,
        });
      }
      let syncResult = null;
      if (msg.verifyNow) {
        syncResult = await syncSingleAccount(saved, { force: true });
      }
      return { ok: true, account: saved, syncResult };
    }

    case 'AP_DELETE_PORTAL_ACCOUNT': {
      await defaultRepository.removePortalAccount(msg.accountId);
      await defaultCipherBox.deleteSecret(`acct:${msg.accountId}`);
      return { ok: true };
    }

    case 'AP_SAVE_DIRECT_TRACKER': {
      const input = msg.tracker || {};
      const token = input.kind === 'elsevier'
        ? (extractElsevierUuid(input.token || input.sourceUrl) || input.token)
        : input.token;
      const saved = await defaultRepository.upsertDirectTracker({ ...input, token });
      let syncResult = null;
      if (msg.syncNow !== false) {
        syncResult = await syncSingleDirectTracker(saved);
      }
      return { ok: true, tracker: saved, syncResult };
    }

    case 'AP_DELETE_DIRECT_TRACKER': {
      await defaultRepository.removeDirectTracker(msg.trackerId);
      return { ok: true };
    }

    case 'AP_SAVE_CUSTOM_WATCH': {
      const saved = await defaultRepository.upsertCustomWatch(msg.watch);
      let syncResult = null;
      if (msg.initialManuscripts?.length) {
        await defaultRepository.mergeObservedManuscripts('web', msg.initialManuscripts);
        await refreshExtensionBadge();
      } else if (saved.hasHostPermission) {
        syncResult = await syncSingleCustomWatch(saved);
      }
      return { ok: true, watch: saved, syncResult };
    }

    case 'AP_DELETE_CUSTOM_WATCH': {
      await defaultRepository.removeCustomWatch(msg.watchId);
      return { ok: true };
    }

    case 'AP_CAPTURE_LOGIN_OBSERVED': {
      const prefs = await defaultRepository.getPreferences();
      if (!prefs.captureLoginsEnabled) return { ok: true, ignored: true };
      const portal = detectPortalFromUrl(msg.url || sender?.tab?.url || '');
      if (!portal || !msg.username || !msg.password) return { ok: false };

      const accounts = await defaultRepository.getPortalAccounts();
      const existing = accounts.find(
        (a) => a.portalId === portal.id && a.username === msg.username && (!portal.needsSiteUrl || a.siteUrl === msg.siteUrl)
      );
      const saved = await defaultRepository.upsertPortalAccount({
        id: existing?.id,
        portalId: portal.id,
        label: existing?.label || `${portal.name} (${msg.username})`,
        username: msg.username,
        siteUrl: msg.siteUrl || msg.url,
        authMode: 'credentials',
        hasSecret: true,
        credentialRejected: false,
      });
      await defaultCipherBox.putSecret(`acct:${saved.id}`, {
        username: msg.username,
        password: msg.password,
      });
      await defaultRepository.appendSyncLog('info', portal.id, `Captured encrypted login for ${saved.label}.`);
      return { ok: true, accountId: saved.id };
    }

    case 'AP_CAPTURE_PAGE_MANUSCRIPTS': {
      const portalId = msg.portalId || 'web';
      const records = Array.isArray(msg.manuscripts) ? msg.manuscripts : [];
      if (!records.length) return { ok: true, count: 0 };

      const merged = await defaultRepository.mergeObservedManuscripts(portalId, records);
      const prefs = await defaultRepository.getPreferences();
      await refreshExtensionBadge();

      // Auto-register session portal when user visits known publisher dashboard
      if (msg.autoConnectPortal && msg.pageUrl) {
        const meta = detectPortalFromUrl(msg.pageUrl);
        if (meta && meta.category === 'account') {
          const accounts = await defaultRepository.getPortalAccounts();
          const hasMatch = accounts.some((a) => a.portalId === meta.id && (!meta.needsSiteUrl || a.siteUrl === msg.pageUrl));
          if (!hasMatch) {
            await defaultRepository.upsertPortalAccount({
              portalId: meta.id,
              label: msg.pageTitle || meta.name,
              siteUrl: msg.pageUrl,
              authMode: 'session',
              hasSecret: false,
            });
          }
        }
      }

      if (merged.changeEvents.length && prefs.notificationsEnabled && !msg.silent) {
        // Trigger updates cleanly without spamming during active page view
      }

      return { ok: true, count: records.length, changes: merged.changeEvents.length };
    }

    // ---- LLM API & AI Venue Advisor & Guidelines Finder ----

    case 'AP_SAVE_LLM_PROFILE': {
      const { profile, apiKey, makeActive } = msg;
      const saved = await defaultRepository.upsertLlmProfile(
        {
          ...profile,
          hasApiKey: Boolean(apiKey) || Boolean(profile.hasApiKey),
        },
        makeActive !== false
      );
      if (apiKey !== undefined && apiKey !== null && apiKey !== '') {
        await defaultCipherBox.putSecret(`llm:${saved.id}`, { apiKey: String(apiKey).trim() });
      }
      const all = await defaultRepository.getLlmProfiles();
      return { ok: true, profile: saved, llmProfiles: all };
    }

    case 'AP_SET_ACTIVE_LLM': {
      const state = await defaultRepository.getLlmProfiles();
      state.activeId = msg.profileId;
      await defaultRepository.saveLlmProfiles(state);
      return { ok: true, llmProfiles: state };
    }

    case 'AP_DELETE_LLM_PROFILE': {
      const next = await defaultRepository.removeLlmProfile(msg.profileId);
      await defaultCipherBox.deleteSecret(`llm:${msg.profileId}`);
      return { ok: true, llmProfiles: next };
    }

    case 'AP_TEST_LLM': {
      const { profile, apiKey: inlineKey } = msg;
      let keyToUse = inlineKey;
      if (!keyToUse && profile?.id) {
        const stored = await defaultCipherBox.getSecret(`llm:${profile.id}`);
        keyToUse = stored?.apiKey || '';
      }
      const res = await testLlmConnection(profile, keyToUse);
      return res;
    }

    case 'AP_RECOMMEND_VENUES': {
      const { profile, apiKey } = await getActiveLlmCredentials(msg.profileId);
      if (!profile) {
        return { ok: false, error: 'No LLM API profile configured. Please add one in Settings & API.' };
      }
      const prefs = await defaultRepository.getPreferences();
      const lang = msg.lang || (prefs.language === 'en' ? 'en' : 'zh-CN');
      const result = await recommendVenuesWithAi({
        input: msg.input,
        profile,
        apiKey,
        lang,
        verifyLive: msg.verifyLive !== false,
      });
      const saved = await defaultRepository.appendAdvisorHistory(result);
      return { ok: true, record: saved };
    }

    case 'AP_DELETE_ADVISOR_HISTORY': {
      await defaultRepository.deleteAdvisorHistory(msg.id);
      return { ok: true };
    }

    case 'AP_SEARCH_LIVE_VENUES': {
      const query = String(msg.query || '').trim();
      if (!query) return { ok: true, results: [] };
      const [oa, cr] = await Promise.all([
        lookupOpenAlexVenue(query, { limit: 8 }).catch(() => []),
        lookupCrossrefVenue(query).catch(() => []),
      ]);
      const seen = new Set();
      const merged = [];
      for (const item of [...oa, ...cr]) {
        const k = (item.issn || item.name || '').toLowerCase();
        if (!k || seen.has(k)) continue;
        seen.add(k);
        merged.push(item);
      }
      return { ok: true, results: merged };
    }

    case 'AP_RESOLVE_GUIDELINES': {
      const resolved = await resolveVenueGuidelines(msg.venue, {
        probeHomepage: Boolean(msg.probeHomepage),
      });
      return { ok: true, venue: resolved };
    }

    case 'AP_EXTRACT_GUIDELINES_AI': {
      const { profile, apiKey } = await getActiveLlmCredentials(msg.profileId);
      if (!profile) {
        return { ok: false, error: 'Please configure an LLM API profile in Settings & API first.' };
      }
      const prefs = await defaultRepository.getPreferences();
      const lang = msg.lang || (prefs.language === 'en' ? 'en' : 'zh-CN');
      const checklist = await extractSubmissionChecklistWithAi({
        venueName: msg.venueName,
        guidelinesUrl: msg.guidelinesUrl,
        rawGuidelinesText: msg.rawGuidelinesText || '',
        profile,
        apiKey,
        lang,
      });
      return { ok: true, checklist };
    }

    case 'AP_SAVE_WISHLIST_VENUE': {
      const saved = await defaultRepository.saveToVenueWishlist(msg.venue);
      return { ok: true, venue: saved };
    }

    case 'AP_DELETE_WISHLIST_VENUE': {
      await defaultRepository.removeFromVenueWishlist(msg.id);
      return { ok: true };
    }

    // ---- Encrypted Backup & Wipe ----

    case 'AP_EXPORT_ENCRYPTED_BACKUP': {
      const [snapshot, secrets] = await Promise.all([
        defaultRepository.exportSnapshot(),
        defaultCipherBox.dumpAllSecrets(),
      ]);
      const archiveText = await sealEncryptedArchive({ snapshot, secrets }, msg.passphrase);
      return { ok: true, archiveText };
    }

    case 'AP_IMPORT_ENCRYPTED_BACKUP': {
      const decoded = await openEncryptedArchive(msg.archiveText, msg.passphrase);
      if (decoded.snapshot) {
        await defaultRepository.importSnapshot(decoded.snapshot);
      }
      if (decoded.secrets) {
        await defaultCipherBox.restoreAllSecrets(decoded.secrets);
      }
      await reschedulePollingAlarm();
      await refreshExtensionBadge();
      return { ok: true };
    }

    case 'AP_WIPE_ALL_DATA': {
      await defaultCipherBox.wipeAll();
      await defaultRepository.clearAllData();
      await chrome.alarms.clearAll();
      await refreshExtensionBadge();
      return { ok: true };
    }

    default:
      return { ok: false, error: `Unknown message type: ${msg?.type}` };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type || !String(message.type).startsWith('AP_')) return false;
  handleMessage(message, sender)
    .then((res) => sendResponse(res))
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err?.message || String(err),
        code: err?.code || 'INTERNAL_ERROR',
      });
    });
  return true;
});

// Expose developer debug handle in service worker console
globalThis.acceptPaperHub = {
  runFullSync,
  repo: defaultRepository,
  cipher: defaultCipherBox,
};
