import { accountSiteKey, JOURNAL_SITES, missingJournalSites } from '../connectors/journal-sites.js';
import { detectPortalFromUrl } from '../connectors/registry.js';
import { runInspectorOnTab } from './live-tab-reader.js';

// A catalog entry becomes an active polling target only after a successful
// capture. Do not start a login window or a polling loop for every journal.
export async function scanOpenJournalSites(repo, accounts, options = {}) {
  const pending = new Map(accounts.filter((a) => a.catalogPending && a.enabled)
    .map((a) => [accountSiteKey(a.portalId, a.siteUrl), a]));
  if (!pending.size) return 0;
  const tabs = options.tabs ?? await globalThis.chrome?.tabs?.query({}) ?? [];
  const inspect = options.inspect || runInspectorOnTab;
  const connected = new Set();
  for (const tab of tabs) {
    if (!tab.id || !tab.url) continue;
    const portal = detectPortalFromUrl(tab.url);
    if (portal?.category !== 'account') continue;
    const key = accountSiteKey(portal.id, tab.url);
    const account = pending.get(key);
    if (!account) continue;
    let result;
    try {
      result = await inspect(tab.id);
    } catch {
      continue; // The tab may have closed during enumeration.
    }
    if (result?.portalId !== portal.id || result.loginRequired || result.challengeDetected || !result.manuscripts?.length
        || accountSiteKey(portal.id, result.url) !== key) continue;
    await repo.mergeObservedManuscripts(portal.id, result.manuscripts, { isInitialSync: true });
    await repo.upsertPortalAccount({
      ...account, catalogPending: false, lastCheckedAt: Date.now(), lastError: null,
      lastSyncedCount: result.manuscripts.length,
    });
    connected.add(key);
  }
  return connected.size;
}

export async function addAllJournalSites(repo, options = {}) {
  const accounts = await repo.getPortalAccounts();
  const additions = await repo.addJournalSites(missingJournalSites(accounts));
  const connected = await scanOpenJournalSites(repo, [...accounts, ...additions], options);
  return { ok: true, total: JOURNAL_SITES.size, added: additions.length, connected };
}
