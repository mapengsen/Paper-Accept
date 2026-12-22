/**
 * Paper Accept — Local state repository for manuscripts, timelines, accounts,
 * custom watches, AI recommendations, target venue wishlist, and settings.
 */

import {
  DEFAULT_PREFERENCES,
  EDITORIAL_STAGES,
  STORAGE_KEYS,
  makeId,
  normalizeJournalKey,
  normalizeTitleFingerprint,
} from './schema.js';
import {
  classifyEditorialStage,
  daysElapsedSince,
  isRejectAndResubmit,
  normalizeDateIso,
  parseReviewCounters,
} from './stage-classifier.js';
import { repairArxivSubmission } from './arxiv-record.js';
import {
  isSnappFallbackJournal,
  normalizeSnappObservations,
  snappUuid,
  splitLegacySnappRecords,
} from './snapp-record.js';

export function createChromeStorageDriver() {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return {
      async get(keys) {
        return chrome.storage.local.get(keys);
      },
      async set(obj) {
        await chrome.storage.local.set(obj);
      },
      async remove(keys) {
        await chrome.storage.local.remove(keys);
      },
      async clear() {
        await chrome.storage.local.clear();
      },
    };
  }
  const map = new Map();
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) {
        if (map.has(k)) out[k] = structuredClone(map.get(k));
      }
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        map.set(k, structuredClone(v));
      }
    },
    async remove(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) map.delete(k);
    },
    async clear() {
      map.clear();
    },
  };
}

/**
 * Generates a deterministic deduplication key for a manuscript within a publisher
 * or across paired systems (e.g., ScholarOne & IEEE Author Portal).
 */
export function buildManuscriptKey(record) {
  if (record.portalId === 'springer_snapp') {
    const uuid = snappUuid(record);
    if (uuid) return 'snapp::' + uuid;
  }
  const manuscriptCode = String(record.manuscriptId || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
  const titleFp = normalizeTitleFingerprint(record.title);
  const journalKey = normalizeJournalKey(record.journal);

  if (manuscriptCode && journalKey) {
    return `id::${journalKey}::${manuscriptCode}`;
  }
  if (manuscriptCode) {
    return `code::${record.portalId || 'web'}::${manuscriptCode}`;
  }
  if (titleFp && journalKey) {
    return `title::${journalKey}::${titleFp.slice(0, 96)}`;
  }
  return `url::${record.portalId || 'manual'}::${record.detailUrl || record.title || makeId('ms')}`;
}

export class PaperRepository {
  constructor(driver = createChromeStorageDriver()) {
    this.driver = driver;
  }

  async getPreferences() {
    const res = await this.driver.get(STORAGE_KEYS.PREFERENCES);
    return { ...DEFAULT_PREFERENCES, ...(res[STORAGE_KEYS.PREFERENCES] || {}) };
  }

  async savePreferences(patch) {
    const current = await this.getPreferences();
    const next = { ...current, ...patch };
    await this.driver.set({ [STORAGE_KEYS.PREFERENCES]: next });
    return next;
  }

  async getManuscripts() {
    const res = await this.driver.get(STORAGE_KEYS.MANUSCRIPTS);
    const list = res[STORAGE_KEYS.MANUSCRIPTS];
    if (!Array.isArray(list)) return [];
    const { kept, artifacts } = splitLegacySnappRecords(list);
    let repaired = false;
    for (const paper of kept) {
      if (repairArxivSubmission(paper)) repaired = true;
    }
    if (artifacts.length) {
      // Quarantine known false positives on first read (including old backups).
      // Keep the original rows locally, separate from tracked papers and alerts.
      const key = STORAGE_KEYS.SNAPP_LEGACY_ARTIFACTS;
      const saved = await this.driver.get([key, STORAGE_KEYS.UNREAD_CHANGES]);
      const ids = new Set(artifacts.map((row) => row.id));
      await this.driver.set({
        [key]: [...(saved[key] || []), ...artifacts],
        [STORAGE_KEYS.MANUSCRIPTS]: kept,
        [STORAGE_KEYS.UNREAD_CHANGES]: (saved[STORAGE_KEYS.UNREAD_CHANGES] || []).filter((ev) => !ids.has(ev.manuscriptKey)),
      });
    } else if (repaired) {
      await this.saveManuscripts(kept);
    }
    return kept;
  }

  async saveManuscripts(list) {
    await this.driver.set({ [STORAGE_KEYS.MANUSCRIPTS]: list });
    return list;
  }

  /**
   * Merges newly polled manuscripts from a portal into the persistent store.
   * Handles:
   * - Cross-portal deduplication (e.g. ScholarOne + IEEE Author Portal)
   * - Status history timeline recording
   * - Automatic Reject & Resubmit (R&R) linking to prior rejected manuscript
   * - Silent first-run sync & 30-day recency filter for new manuscript alerts
   */
  async mergeObservedManuscripts(portalId, incomingRecords, options = {}) {
    const now = options.now || Date.now();
    const prefs = await this.getPreferences();
    const syncState = await this.getSyncState();
    const isInitialPortalSync = options.isInitialSync ?? !syncState.portals?.[portalId]?.hasCompletedOnce;

    const existingList = await this.getManuscripts();
    const snapp = portalId === 'springer_snapp';
    const mts = portalId === 'nature_mts';
    const preprint = portalId === 'arxiv' || portalId === 'biorxiv';
    const observations = snapp ? normalizeSnappObservations(incomingRecords || []) : incomingRecords || [];
    const byKey = new Map();
    const byCode = new Map();
    for (const item of existingList) {
      // Previously stored SNAPP keys included the (occasionally missing) journal.
      byKey.set(item.portalId === 'springer_snapp' ? buildManuscriptKey(item) : item.dedupKey, item);
      if (item.manuscriptId) {
        byCode.set(item.manuscriptId.trim().toUpperCase(), item);
      }
    }

    const changeEvents = [];

    for (const raw of observations) {
      const normalizedStatus = String(raw.rawStatus || raw.status || '').trim();
      const stage = raw.stage || classifyEditorialStage(normalizedStatus, raw.subStatus);
      const submittedIso = normalizeDateIso(raw.submittedDate);
      const updatedIso = normalizeDateIso(raw.statusDate) || (mts ? null : new Date(now).toISOString().slice(0, 10));
      const counters = raw.reviewCounters || parseReviewCounters(`${normalizedStatus} ${raw.subStatus || ''}`);
      const dedupKey = buildManuscriptKey({ ...raw, portalId });
      const normalizedCode = String(raw.manuscriptId || '').trim().toUpperCase();

      // Try exact dedup key first, then cross-portal match by exact manuscript code
      // (covers same IEEE manuscript visible in both ScholarOne and Author Portal)
      let match = byKey.get(dedupKey);
      if (!match && normalizedCode && byCode.has(normalizedCode)) {
        const candidate = byCode.get(normalizedCode);
        const sameTitle = !raw.title
          || !candidate.title
          || normalizeTitleFingerprint(raw.title) === normalizeTitleFingerprint(candidate.title);
        if (sameTitle) {
          match = candidate;
        }
      }

      if (match) {
        // An author's dashboard may list an article without version details.
        // Do not replace a verified public history with a generic "Posted".
        if (preprint && match.revisionRound > raw.revisionRound) continue;
        if (snapp) {
          match.dedupKey = dedupKey;
          if (match.journal && isSnappFallbackJournal(raw.journal)) raw.journal = match.journal;
        }
        if ((snapp || mts || preprint) && raw.portalHistory?.length) match.portalHistory = raw.portalHistory;
        // Reclassifying an unchanged MTS label is a correction, not a new event.
        if (mts && normalizedStatus === match.rawStatus && stage === EDITORIAL_STAGES.CONSIDERATION) {
          match.stage = stage;
        }
        if (mts && raw.portalHistory?.length && match.history?.length) {
          match.history = match.history.filter((ev) => ev.rawStatus !== 'Live Manuscripts').map((ev) =>
            ev.rawStatus === normalizedStatus ? { ...ev, stage } : ev);
        }
        const prevStatus = match.rawStatus;
        const prevStage = match.stage;
        const statusChanged = normalizedStatus && normalizedStatus !== prevStatus;
        const stageChanged = stage !== EDITORIAL_STAGES.UNKNOWN && stage !== prevStage;
        const counterChanged = JSON.stringify(counters || null) !== JSON.stringify(match.reviewCounters || null);

        if (mts && Number.isInteger(raw.mtsDays)) match.mtsDays = raw.mtsDays;
        if (!mts || raw.title !== raw.manuscriptId) match.title = raw.title?.trim() || match.title;
        match.journal = raw.journal?.trim() || match.journal;
        match.publisher = raw.publisher?.trim() || match.publisher;
        match.manuscriptId = raw.manuscriptId?.trim() || match.manuscriptId;
        match.submittedDate = submittedIso || match.submittedDate;
        if ((!snapp && !mts && !preprint) || (!raw.statusIsFallback && (raw.statusDate || statusChanged || stageChanged))) {
          match.statusDate = updatedIso;
        }
        match.detailUrl = raw.detailUrl || match.detailUrl;
        match.portalUrl = raw.portalUrl || match.portalUrl;
        match.authors = raw.authors || match.authors;
        match.abstract = raw.abstract || match.abstract;
        match.revisionRound = raw.revisionRound ?? match.revisionRound;
        match.reviewCounters = counters || match.reviewCounters;
        match.lastSeenAt = now;
        match.sources = Array.from(new Set([...(match.sources || [match.portalId]), portalId]));

        if (!((snapp || mts) && raw.statusIsFallback) && (statusChanged || stageChanged || counterChanged)) {
          const fillingDetails = mts && prevStatus === 'Live Manuscripts';
          if (mts && statusChanged && updatedIso && !raw.portalHistory?.length && match.portalHistory?.length) {
            // A newer detail can arrive ahead of its Check Status table.
            match.portalHistory = [...match.portalHistory, { date: updatedIso, rawStatus: normalizedStatus, stage }];
          }
          match.rawStatus = normalizedStatus || match.rawStatus;
          match.stage = stage !== EDITORIAL_STAGES.UNKNOWN ? stage : match.stage;
          match.lastChangedAt = now;
          match.history = Array.isArray(match.history) ? match.history : [];
          if (fillingDetails) match.history = match.history.filter((ev) => ev.rawStatus !== 'Live Manuscripts');
          match.history.push({
            at: now,
            date: updatedIso,
            rawStatus: match.rawStatus,
            stage: match.stage,
            reviewCounters: counters || null,
            portalId,
          });

          if (!isInitialPortalSync && !fillingDetails) {
            changeEvents.push({
              kind: 'status_changed',
              manuscriptKey: match.id,
              title: match.title,
              journal: match.journal,
              manuscriptId: match.manuscriptId,
              fromStatus: prevStatus,
              toStatus: match.rawStatus,
              fromStage: prevStage,
              toStage: match.stage,
              at: now,
            });
          }
        }
      } else {
        const record = {
          id: makeId('paper'),
          dedupKey,
          portalId,
          sources: [portalId],
          manuscriptId: String(raw.manuscriptId || '').trim(),
          title: String(raw.title || 'Untitled Manuscript').trim(),
          journal: String(raw.journal || raw.portalLabel || 'Unknown Journal').trim(),
          publisher: String(raw.publisher || '').trim(),
          authors: String(raw.authors || '').trim(),
          abstract: String(raw.abstract || '').trim(),
          rawStatus: normalizedStatus || 'Submitted',
          stage,
          submittedDate: submittedIso,
          statusDate: updatedIso,
          reviewCounters: counters || null,
          revisionRound: raw.revisionRound ?? 0,
          detailUrl: raw.detailUrl || '',
          portalUrl: raw.portalUrl || '',
          notes: raw.notes || '',
          archived: false,
          resubmittedAsId: null,
          resubmissionOfId: null,
          firstSeenAt: now,
          lastSeenAt: now,
          lastChangedAt: now,
          ...(mts && Number.isInteger(raw.mtsDays) ? { mtsDays: raw.mtsDays } : {}),
          ...((snapp || mts || preprint) && raw.portalHistory?.length ? { portalHistory: raw.portalHistory } : {}),
          history: [
            {
              at: now,
              date: updatedIso,
              rawStatus: normalizedStatus || 'Submitted',
              stage,
              reviewCounters: counters || null,
              portalId,
            },
          ],
        };

        // Link Reject & Resubmit if an older manuscript in the same journal has the same title
        const fp = normalizeTitleFingerprint(record.title);
        const jKey = normalizeJournalKey(record.journal);
        if (fp) {
          const priorRr = existingList.find((old) => (
            old.id !== record.id
            && !old.resubmittedAsId
            && normalizeTitleFingerprint(old.title) === fp
            && (!jKey || normalizeJournalKey(old.journal) === jKey)
            && (isRejectAndResubmit(old.rawStatus) || old.stage === EDITORIAL_STAGES.REVISION)
          ));
          if (priorRr) {
            priorRr.resubmittedAsId = record.id;
            priorRr.archived = true;
            priorRr.history.push({
              at: now,
              date: updatedIso,
              rawStatus: `Resubmitted as ${record.manuscriptId || record.title}`,
              stage: EDITORIAL_STAGES.SUBMITTED,
              portalId,
            });
            record.resubmissionOfId = priorRr.id;
            record.revisionRound = Math.max(1, (priorRr.revisionRound || 0) + 1);
          }
        }

        existingList.push(record);
        byKey.set(dedupKey, record);
        if (normalizedCode) byCode.set(normalizedCode, record);

        const ageDays = submittedIso ? daysElapsedSince(submittedIso, now) : 0;
        const withinAlertWindow = ageDays === null || ageDays <= (prefs.recentAlertWindowDays ?? 30);

        if (!isInitialPortalSync && withinAlertWindow) {
          changeEvents.push({
            kind: 'new_manuscript',
            manuscriptKey: record.id,
            title: record.title,
            journal: record.journal,
            manuscriptId: record.manuscriptId,
            toStatus: record.rawStatus,
            toStage: record.stage,
            at: now,
          });
        }
      }
    }

    await this.saveManuscripts(existingList);

    if (changeEvents.length > 0) {
      const unread = await this.getUnreadChanges();
      await this.driver.set({
        [STORAGE_KEYS.UNREAD_CHANGES]: [...changeEvents, ...unread].slice(0, 100),
      });
    }

    await this.updatePortalSyncMeta(portalId, {
      lastSyncAt: now,
      hasCompletedOnce: true,
      lastError: null,
      count: observations.length,
    });

    return {
      total: existingList.length,
      changeEvents,
      isInitialPortalSync,
    };
  }

  async addManualManuscript(entry) {
    const now = Date.now();
    const list = await this.getManuscripts();
    const stage = entry.stage || classifyEditorialStage(entry.rawStatus);
    const submittedIso = normalizeDateIso(entry.submittedDate) || new Date(now).toISOString().slice(0, 10);
    const statusDate = normalizeDateIso(entry.statusDate) || submittedIso;
    const record = {
      id: makeId('paper'),
      dedupKey: buildManuscriptKey({ ...entry, portalId: 'manual' }),
      portalId: 'manual',
      sources: ['manual'],
      manuscriptId: String(entry.manuscriptId || '').trim(),
      title: String(entry.title || '').trim(),
      journal: String(entry.journal || '').trim(),
      publisher: String(entry.publisher || '').trim(),
      authors: String(entry.authors || '').trim(),
      abstract: String(entry.abstract || '').trim(),
      rawStatus: String(entry.rawStatus || 'Submitted').trim(),
      stage,
      submittedDate: submittedIso,
      statusDate,
      reviewCounters: null,
      revisionRound: Number(entry.revisionRound || 0),
      detailUrl: String(entry.detailUrl || '').trim(),
      portalUrl: String(entry.portalUrl || '').trim(),
      notes: String(entry.notes || '').trim(),
      archived: false,
      resubmittedAsId: null,
      resubmissionOfId: null,
      firstSeenAt: now,
      lastSeenAt: now,
      lastChangedAt: now,
      history: [
        {
          at: now,
          date: statusDate,
          rawStatus: String(entry.rawStatus || 'Submitted').trim(),
          stage,
          reviewCounters: null,
          portalId: 'manual',
        },
      ],
    };
    list.unshift(record);
    await this.saveManuscripts(list);
    return record;
  }

  async updateManuscript(id, patch) {
    const list = await this.getManuscripts();
    const target = list.find((m) => m.id === id);
    if (!target) return null;

    const now = Date.now();
    const prevStatus = target.rawStatus;
    Object.assign(target, patch);

    if (patch.rawStatus && patch.rawStatus !== prevStatus) {
      target.stage = patch.stage || classifyEditorialStage(patch.rawStatus);
      target.lastChangedAt = now;
      target.statusDate = normalizeDateIso(patch.statusDate) || new Date(now).toISOString().slice(0, 10);
      target.history = Array.isArray(target.history) ? target.history : [];
      target.history.push({
        at: now,
        date: target.statusDate,
        rawStatus: target.rawStatus,
        stage: target.stage,
        reviewCounters: target.reviewCounters || null,
        portalId: target.portalId,
      });
    }

    await this.saveManuscripts(list);
    return target;
  }

  async deleteManuscript(id) {
    const list = await this.getManuscripts();
    const next = list.filter((m) => m.id !== id);
    await this.saveManuscripts(next);
    return next.length !== list.length;
  }

  // ---- Portal Accounts (Metadata only; passwords live in CipherBox!) ----

  async getPortalAccounts() {
    const res = await this.driver.get(STORAGE_KEYS.PORTAL_ACCOUNTS);
    return Array.isArray(res[STORAGE_KEYS.PORTAL_ACCOUNTS])
      ? res[STORAGE_KEYS.PORTAL_ACCOUNTS]
      : [];
  }

  normalizePortalAccount(account) {
    return {
      id: account.id || makeId('acct'),
      portalId: account.portalId,
      label: account.label || account.portalId,
      username: account.username || '',
      siteUrl: account.siteUrl || '',
      authMode: account.authMode || 'session', // 'credentials' | 'session' | 'direct'
      hasSecret: Boolean(account.hasSecret),
      enabled: account.enabled !== false,
      catalogPending: Boolean(account.catalogPending),
      credentialRejected: Boolean(account.credentialRejected),
      lastError: account.lastError || null,
      lastCheckedAt: account.lastCheckedAt || null,
      lastSyncedCount: Number.isFinite(account.lastSyncedCount) ? account.lastSyncedCount : null,
      createdAt: account.createdAt || Date.now(),
      updatedAt: Date.now(),
    };
  }

  async addJournalSites(sites) {
    if (!sites.length) return [];
    const accounts = await this.getPortalAccounts();
    const additions = sites.map(({ portalId, siteUrl, label }) => this.normalizePortalAccount({
      portalId, siteUrl, label, authMode: 'session', catalogPending: true,
    }));
    await this.driver.set({ [STORAGE_KEYS.PORTAL_ACCOUNTS]: [...accounts, ...additions] });
    return additions;
  }

  async upsertPortalAccount(account) {
    const accounts = await this.getPortalAccounts();
    const idx = accounts.findIndex((a) => a.id === account.id);
    const normalized = this.normalizePortalAccount(account);
    if (idx >= 0) {
      accounts[idx] = { ...accounts[idx], ...normalized, updatedAt: Date.now() };
    } else {
      accounts.push(normalized);
    }
    await this.driver.set({ [STORAGE_KEYS.PORTAL_ACCOUNTS]: accounts });
    return normalized;
  }

  async removePortalAccount(accountId) {
    const accounts = await this.getPortalAccounts();
    const next = accounts.filter((a) => a.id !== accountId);
    await this.driver.set({ [STORAGE_KEYS.PORTAL_ACCOUNTS]: next });
  }

  // ---- Direct Trackers (Elsevier UUID, APS accession + lastName, IOP id) ----

  async getDirectTrackers() {
    const res = await this.driver.get(STORAGE_KEYS.DIRECT_TRACKERS);
    return Array.isArray(res[STORAGE_KEYS.DIRECT_TRACKERS])
      ? res[STORAGE_KEYS.DIRECT_TRACKERS]
      : [];
  }

  async upsertDirectTracker(tracker) {
    const list = await this.getDirectTrackers();
    const idx = list.findIndex((t) => t.id === tracker.id || (t.kind === tracker.kind && t.token === tracker.token));
    const item = {
      id: list[idx]?.id || tracker.id || makeId('trk'),
      kind: tracker.kind,
      token: String(tracker.token || '').trim(),
      authorLastName: String(tracker.authorLastName || '').trim(),
      label: String(tracker.label || '').trim(),
      sourceUrl: String(tracker.sourceUrl || '').trim(),
      enabled: tracker.enabled !== false,
      createdAt: list[idx]?.createdAt || tracker.createdAt || Date.now(),
      lastCheckedAt: tracker.lastCheckedAt || null,
      lastError: tracker.lastError || null,
    };
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...item };
    } else {
      list.push(item);
    }
    await this.driver.set({ [STORAGE_KEYS.DIRECT_TRACKERS]: list });
    return item;
  }

  async removeDirectTracker(id) {
    const list = await this.getDirectTrackers();
    await this.driver.set({
      [STORAGE_KEYS.DIRECT_TRACKERS]: list.filter((t) => t.id !== id),
    });
  }

  // ---- Custom Web Watches (OJS, Editorial Manager, eJournalPress, custom sites) ----

  async getCustomWatches() {
    const res = await this.driver.get(STORAGE_KEYS.CUSTOM_WATCHES);
    return Array.isArray(res[STORAGE_KEYS.CUSTOM_WATCHES])
      ? res[STORAGE_KEYS.CUSTOM_WATCHES]
      : [];
  }

  async upsertCustomWatch(watch) {
    const list = await this.getCustomWatches();
    const idx = list.findIndex((w) => w.id === watch.id || w.url === watch.url);
    const item = {
      id: watch.id || makeId('watch'),
      title: String(watch.title || '').trim() || new URL(watch.url).hostname,
      url: watch.url,
      origin: new URL(watch.url).origin,
      portalHint: watch.portalHint || 'generic',
      hasHostPermission: Boolean(watch.hasHostPermission),
      enabled: watch.enabled !== false,
      lastCheckedAt: watch.lastCheckedAt || null,
      lastError: watch.lastError || null,
      createdAt: watch.createdAt || Date.now(),
    };
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...item };
    } else {
      list.push(item);
    }
    await this.driver.set({ [STORAGE_KEYS.CUSTOM_WATCHES]: list });
    return item;
  }

  async removeCustomWatch(id) {
    const list = await this.getCustomWatches();
    await this.driver.set({
      [STORAGE_KEYS.CUSTOM_WATCHES]: list.filter((w) => w.id !== id),
    });
  }

  // ---- LLM API Profiles (API Keys stored in CipherBox under `llm:${id}`) ----

  async getLlmProfiles() {
    const res = await this.driver.get(STORAGE_KEYS.LLM_PROFILES);
    const raw = res[STORAGE_KEYS.LLM_PROFILES];
    if (!raw || typeof raw !== 'object') {
      return { activeId: null, profiles: [] };
    }
    return {
      activeId: raw.activeId || null,
      profiles: Array.isArray(raw.profiles) ? raw.profiles : [],
    };
  }

  async saveLlmProfiles(state) {
    await this.driver.set({ [STORAGE_KEYS.LLM_PROFILES]: state });
    return state;
  }

  async upsertLlmProfile(profile, makeActive = true) {
    const state = await this.getLlmProfiles();
    const id = profile.id || makeId('llm');
    const item = {
      id,
      name: String(profile.name || profile.provider || 'Custom LLM').trim(),
      provider: profile.provider || 'openai',
      protocol: profile.protocol || 'openai', // 'openai' | 'anthropic' | 'gemini'
      baseUrl: String(profile.baseUrl || '').trim().replace(/\/+$/, ''),
      model: String(profile.model || '').trim(),
      temperature: Number.isFinite(Number(profile.temperature)) ? Number(profile.temperature) : 0.3,
      hasApiKey: Boolean(profile.hasApiKey),
      updatedAt: Date.now(),
    };
    const idx = state.profiles.findIndex((p) => p.id === id);
    if (idx >= 0) {
      state.profiles[idx] = { ...state.profiles[idx], ...item };
    } else {
      state.profiles.push(item);
    }
    if (makeActive || !state.activeId) {
      state.activeId = id;
    }
    await this.saveLlmProfiles(state);
    return item;
  }

  async removeLlmProfile(id) {
    const state = await this.getLlmProfiles();
    state.profiles = state.profiles.filter((p) => p.id !== id);
    if (state.activeId === id) {
      state.activeId = state.profiles[0]?.id || null;
    }
    await this.saveLlmProfiles(state);
    return state;
  }

  // ---- AI Recommendation History & Target Venue Wishlist ----

  async getAdvisorHistory() {
    const res = await this.driver.get(STORAGE_KEYS.ADVISOR_HISTORY);
    return Array.isArray(res[STORAGE_KEYS.ADVISOR_HISTORY])
      ? res[STORAGE_KEYS.ADVISOR_HISTORY]
      : [];
  }

  async appendAdvisorHistory(entry) {
    const list = await this.getAdvisorHistory();
    const record = {
      id: entry.id || makeId('adv'),
      createdAt: entry.createdAt || Date.now(),
      ...entry,
    };
    const next = [record, ...list].slice(0, 30);
    await this.driver.set({ [STORAGE_KEYS.ADVISOR_HISTORY]: next });
    return record;
  }

  async deleteAdvisorHistory(id) {
    const list = await this.getAdvisorHistory();
    await this.driver.set({
      [STORAGE_KEYS.ADVISOR_HISTORY]: list.filter((item) => item.id !== id),
    });
  }

  async getVenueWishlist() {
    const res = await this.driver.get(STORAGE_KEYS.VENUE_WISHLIST);
    return Array.isArray(res[STORAGE_KEYS.VENUE_WISHLIST])
      ? res[STORAGE_KEYS.VENUE_WISHLIST]
      : [];
  }

  async saveToVenueWishlist(venue) {
    const list = await this.getVenueWishlist();
    const key = normalizeJournalKey(venue.name);
    const idx = list.findIndex((v) => v.id === venue.id || normalizeJournalKey(v.name) === key);
    const record = {
      id: venue.id || makeId('ven'),
      name: venue.name,
      shortName: venue.shortName || '',
      type: venue.type || 'journal',
      publisher: venue.publisher || '',
      issn: venue.issn || '',
      tier: venue.tier || '',
      homepageUrl: venue.homepageUrl || '',
      guidelinesUrl: venue.guidelinesUrl || '',
      submissionUrl: venue.submissionUrl || '',
      openAccess: venue.openAccess || '',
      apcUsd: venue.apcUsd ?? null,
      impactMetric: venue.impactMetric ?? null,
      reviewCycle: venue.reviewCycle || '',
      guidelinesSummary: venue.guidelinesSummary || null,
      notes: venue.notes || '',
      savedAt: venue.savedAt || Date.now(),
    };
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...record };
    } else {
      list.unshift(record);
    }
    await this.driver.set({ [STORAGE_KEYS.VENUE_WISHLIST]: list });
    return record;
  }

  async removeFromVenueWishlist(id) {
    const list = await this.getVenueWishlist();
    await this.driver.set({
      [STORAGE_KEYS.VENUE_WISHLIST]: list.filter((v) => v.id !== id),
    });
  }

  // ---- Sync state, logs, unread changes ----

  async getSyncState() {
    const res = await this.driver.get(STORAGE_KEYS.SYNC_STATE);
    return res[STORAGE_KEYS.SYNC_STATE] || { lastGlobalSyncAt: null, portals: {}, inFlight: false };
  }

  async updatePortalSyncMeta(portalId, patch) {
    const state = await this.getSyncState();
    state.portals = state.portals || {};
    state.portals[portalId] = { ...(state.portals[portalId] || {}), ...patch };
    await this.driver.set({ [STORAGE_KEYS.SYNC_STATE]: state });
    return state;
  }

  async setGlobalSyncState(patch) {
    const state = await this.getSyncState();
    const next = { ...state, ...patch };
    await this.driver.set({ [STORAGE_KEYS.SYNC_STATE]: next });
    return next;
  }

  async getUnreadChanges() {
    const res = await this.driver.get(STORAGE_KEYS.UNREAD_CHANGES);
    return Array.isArray(res[STORAGE_KEYS.UNREAD_CHANGES]) ? res[STORAGE_KEYS.UNREAD_CHANGES] : [];
  }

  async clearUnreadChanges() {
    await this.driver.set({ [STORAGE_KEYS.UNREAD_CHANGES]: [] });
  }

  async appendSyncLog(level, scope, message, meta = null) {
    const res = await this.driver.get(STORAGE_KEYS.SYNC_LOG);
    const logs = Array.isArray(res[STORAGE_KEYS.SYNC_LOG]) ? res[STORAGE_KEYS.SYNC_LOG] : [];
    logs.unshift({
      at: Date.now(),
      level,
      scope,
      message,
      meta,
    });
    await this.driver.set({ [STORAGE_KEYS.SYNC_LOG]: logs.slice(0, 150) });
  }

  async getSyncLogs() {
    const res = await this.driver.get(STORAGE_KEYS.SYNC_LOG);
    return Array.isArray(res[STORAGE_KEYS.SYNC_LOG]) ? res[STORAGE_KEYS.SYNC_LOG] : [];
  }

  async exportSnapshot() {
    const keys = Object.values(STORAGE_KEYS);
    return this.driver.get(keys);
  }

  async importSnapshot(snapshot) {
    const validKeys = new Set(Object.values(STORAGE_KEYS));
    const filtered = {};
    for (const [k, v] of Object.entries(snapshot || {})) {
      if (validKeys.has(k)) filtered[k] = v;
    }
    await this.driver.set(filtered);
  }

  async clearAllData() {
    await this.driver.clear();
  }
}

export const defaultRepository = new PaperRepository();
