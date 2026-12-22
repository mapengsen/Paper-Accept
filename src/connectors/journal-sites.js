import { VERIFIED_VENUES } from '../advisor/venue-directory.js';
import { scholarOneTarget } from '../core/scholarone-url.js';
import { MTS_JOURNALS, natureMtsSite } from './nature-mts.js';
import { detectPortalFromUrl, getPortalMeta, PORTAL_CATALOG } from './registry.js';

// A shared submission platform can serve either one author account, a
// journal per hostname (Nature MTS), or a journal per path (ScholarOne/EM).
export function accountSiteKey(portalId, siteUrl) {
  const portal = getPortalMeta(portalId);
  if (!portal) return '';
  if (!portal.needsSiteUrl) return portalId;
  if (portalId === 'scholarone' && !scholarOneTarget(siteUrl)?.siteUrl) return '';
  try {
    const url = new URL(siteUrl);
    const slug = url.pathname.split('/').filter(Boolean)[0]?.toLowerCase();
    // Older versions classified CSS as generic PaperPlaza.
    const id = portalId === 'paperplaza' && url.hostname === 'css.paperplaza.net' ? 'papercept' : portalId;
    const host = id === 'editorial_manager' ? url.hostname.replace(/^www\./, '') : url.hostname;
    const base = id + ':' + host;
    if (portalId === 'scholarone' || portalId === 'editorial_manager') {
      return slug ? base + '/' + slug : '';
    }
    if (portalId === 'papercept' || portalId === 'paperplaza') return base + '/' + (slug || '');
    if (portalId === 'nature_mts' && !natureMtsSite(siteUrl)) return '';
    return base;
  } catch {
    return '';
  }
}

function buildJournalSites() {
  const index = new Map();
  function register(portal, url, venue) {
    if (portal?.category !== 'account') return;
    const siteUrl = portal.needsSiteUrl ? url : portal.defaultLoginUrl;
    const key = accountSiteKey(portal.id, siteUrl);
    if (!key) return;
    if (!index.has(key)) {
      index.set(key, { portalId: portal.id, siteUrl, label: portal.name, journals: [], aliases: [] });
    }
    const site = index.get(key);
    if (!venue) return;
    const { name, shortName, aliases = [] } = venue;
    if (!site.journals.includes(name)) site.journals.push(name);
    site.aliases.push(...[shortName, ...aliases].filter(Boolean));
    if (portal.needsSiteUrl) {
      site.label = site.journals.length === 1 ? name : site.journals.join(' / ');
    }
  }

  for (const [slug, name] of Object.entries(MTS_JOURNALS)) {
    register(getPortalMeta('nature_mts'), 'https://mts-' + slug + '.nature.com/', { name });
  }
  for (const venue of VERIFIED_VENUES) {
    if (venue.type !== 'journal' || !venue.submissionUrl) continue;
    register(detectPortalFromUrl(venue.submissionUrl), venue.submissionUrl, venue);
  }
  for (const portal of PORTAL_CATALOG) register(portal, portal.defaultLoginUrl);
  return index;
}

export const JOURNAL_SITES = buildJournalSites();
const shortAliases = new Set(Array.from(JOURNAL_SITES.values())
  .flatMap((s) => s.aliases.filter((alias) => alias.length <= 3).map((alias) => alias.toLowerCase())));

export function missingJournalSites(accounts) {
  const existing = new Set(accounts.map((a) => accountSiteKey(a.portalId, a.siteUrl)));
  return Array.from(JOURNAL_SITES).filter(([key]) => !existing.has(key)).map(([, site]) => site);
}

export function accountMatchesSearch(account, query) {
  const q = query.toLowerCase().trim();
  if (!q) return true;
  const site = JOURNAL_SITES.get(accountSiteKey(account.portalId, account.siteUrl));
  const portal = getPortalMeta(account.portalId);
  const aliases = site?.aliases || [];
  const exact = shortAliases.has(q);
  return [account.label, account.siteUrl, portal?.name, !portal?.needsSiteUrl && portal?.examples, ...(site?.journals || []), ...aliases]
    .some((name) => name && (exact ? name.toLowerCase() === q : name.toLowerCase().includes(q)));
}
