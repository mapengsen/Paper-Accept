/**
 * Paper Accept — Unified connector catalog & dispatch registry.
 */

import { syncElsevierTracker } from './elsevier-hub.js';
import { syncScholarOneAccount } from './scholarone-portal.js';
import { scholarOneTarget } from '../core/scholarone-url.js';
import { syncIeeeRexAccount } from './ieee-author-hub.js';
import { syncEditorialManagerAccount } from './editorial-manager.js';
import { resolveSnappDashboardUrls, syncSnappAccount } from './springer-snapp.js';
import { natureMtsSite, syncNatureMtsAccount } from './nature-mts.js';
import { syncMdpiAccount } from './mdpi-susy.js';
import { syncWileyAccount } from './wiley-author.js';
import { syncPaperCeptOrPlazaAccount } from './papercept-plaza.js';
import { syncAipAccount, syncApsDirectTracker, syncIopDirectTracker } from './physics-portals.js';
import { syncSocietyPortalAccount, syncCustomWebWatch } from './society-portals.js';
import { PREPRINT_SITES, authorPortal, syncPreprintAccount, syncPublicPreprint } from './preprints.js';

export const PORTAL_CATALOG = Object.freeze([
  {
    id: 'scholarone',
    name: 'ScholarOne (IEEE / Wiley / T&F / SAGE)',
    category: 'account',
    authMode: 'credentials',
    defaultLoginUrl: '', // The journal path is required even for sign-in.
    examples: 'IEEE TPAMI, TNNLS, TII, TMI, TPWRS, T-ASE, JAS (mc03), Wiley, T&F, SAGE, BMJ',
    hostPatterns: [/\.manuscriptcentral\.com$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://mc.manuscriptcentral.com/tpami-cs',
  },
  {
    id: 'ieee_rex',
    name: 'IEEE Author Portal (Research Exchange)',
    category: 'account',
    authMode: 'credentials',
    defaultLoginUrl: 'https://ieee.submission.researchexchange.com/',
    examples: 'IEEE Author Portal unified submissions dashboard',
    hostPatterns: [/^ieee\.submission\.researchexchange\.com$/i, /^ieee-rex\.scienceconnect\.io$/i],
    needsSiteUrl: false,
    siteUrlPlaceholder: 'https://ieee.submission.researchexchange.com/',
  },
  {
    id: 'papercept',
    name: 'IEEE PaperCept',
    category: 'account',
    authMode: 'credentials',
    defaultLoginUrl: 'https://css.paperplaza.net/journals/scripts/start.pl',
    examples: 'TAC, TCST, L-CSS, CDC, ACC, RA-L, ICRA, IROS, CASE',
    hostPatterns: [/\.papercept\.net$/i, /^css\.paperplaza\.net$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://ras.papercept.net/journals/scripts/start.pl',
  },
  {
    id: 'paperplaza',
    name: 'IFAC PaperPlaza',
    category: 'account',
    authMode: 'credentials',
    defaultLoginUrl: 'https://ifac.paperplaza.net/conferences/scripts/start.pl',
    examples: 'Automatica, IFAC World Congress',
    hostPatterns: [/\.paperplaza\.net$/i, /^ifac-sms\.org$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://ifac.paperplaza.net/conferences/scripts/start.pl',
  },
  {
    id: 'editorial_manager',
    name: 'Editorial Manager',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://www.editorialmanager.com/',
    examples: 'Springer, Elsevier, PLOS, Cell Press journals',
    hostPatterns: [/\.editorialmanager\.com$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://www.editorialmanager.com/<journal>/default.aspx',
  },
  {
    id: 'nature_mts',
    name: 'Nature Portfolio (MTS / eJournalPress)',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://mts-nmeth.nature.com/cgi-bin/main.plex',
    examples: 'Nature Methods (NM), Nature Communications (NC), Nature Machine Intelligence (NMI)',
    hostPatterns: [/^mts-(?!common\.|spd\.)[a-z0-9-]+\.nature\.com$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://mts-nmeth.nature.com/',
  },
  {
    id: 'springer_snapp',
    name: 'Springer Nature (SNAPP)',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://researcher.nature.com/your-submissions',
    examples: 'Genome Biology, BMC, Scientific Reports, Springer journals',
    hostPatterns: [/\.springernature\.com$/i, /^researcher\.nature\.com$/i],
    needsSiteUrl: false,
    siteUrlPlaceholder: 'https://researcher.nature.com/your-submissions',
  },
  {
    id: 'mdpi',
    name: 'MDPI SuSy',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://susy.mdpi.com/user/manuscripts/status',
    examples: 'Sensors, Applied Sciences, Remote Sensing, IJMS',
    hostPatterns: [/^susy\.mdpi\.com$/i, /^auth\.mdpi\.com$/i],
    needsSiteUrl: false,
    siteUrlPlaceholder: 'https://susy.mdpi.com/user/manuscripts/status',
  },
  {
    id: 'wiley',
    name: 'Wiley Author Services',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://authors.wiley.com/submissions',
    examples: 'Advanced Science, AFM, Laser & Photonics Reviews',
    hostPatterns: [/^authors\.wiley\.com$/i, /^wiley\.scienceconnect\.io$/i],
    needsSiteUrl: false,
    siteUrlPlaceholder: 'https://authors.wiley.com/submissions',
  },
  {
    id: 'aip',
    name: 'AIP Publishing (PeerX-Press)',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://apl.peerx-press.org/',
    examples: 'Journal of Applied Physics, Applied Physics Letters',
    hostPatterns: [/\.peerx-press\.org$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://jap.peerx-press.org/',
  },
  {
    id: 'siam',
    name: 'SIAM',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://simax.siam.org/',
    examples: 'SIMAX, SISC, SINUM',
    hostPatterns: [/\.siam\.org$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://simax.siam.org/',
  },
  {
    id: 'agu',
    name: 'AGU (GEMS)',
    category: 'account',
    authMode: 'session',
    defaultLoginUrl: 'https://aguadvances-submit.agu.org/',
    examples: 'AGU Advances, JGR',
    hostPatterns: [/\.msubmit\.net$/i, /^aguadvances-submit\.agu\.org$/i],
    needsSiteUrl: true,
    siteUrlPlaceholder: 'https://aguadvances.msubmit.net/',
  },
  {
    id: 'tcct',
    name: 'TCCT CMS (CCC / CCDC)',
    category: 'account',
    authMode: 'credentials',
    defaultLoginUrl: 'https://cms.amss.ac.cn/',
    examples: 'CCC 中国控制会议, CCDC 中国控制与决策会议',
    hostPatterns: [/^cms\.amss\.ac\.cn$/i],
    needsSiteUrl: false,
    siteUrlPlaceholder: 'https://cms.amss.ac.cn/',
  },
  ...Object.entries(PREPRINT_SITES).map(([id, site]) => ({
    id, name: site.name, category: 'account', authMode: 'session',
    defaultLoginUrl: site.dashboard, examples: site.section, needsSiteUrl: false,
  })),
  {
    id: 'elsevier',
    name: 'Elsevier Track Your Submission',
    category: 'direct',
    authMode: 'direct',
    defaultLoginUrl: 'https://track.authorhub.elsevier.com/',
    examples: 'Pattern Recognition, Medical Image Analysis, Applied Energy, Neural Networks',
    hostPatterns: [/^track\.authorhub\.elsevier\.com$/i],
    needsSiteUrl: false,
  },
  {
    id: 'aps',
    name: 'APS Physical Review',
    category: 'direct',
    authMode: 'direct',
    defaultLoginUrl: 'https://authors.aps.org/Submissions/status/',
    examples: 'PRL, PRX, PRA–PRE',
    hostPatterns: [/^authors\.aps\.org$/i],
    needsSiteUrl: false,
  },
  {
    id: 'iop',
    name: 'IOP Publishing',
    category: 'direct',
    authMode: 'direct',
    defaultLoginUrl: 'https://publishingsupport.iopscience.iop.org/',
    examples: 'Journal of Physics: Condensed Matter, Nanotechnology',
    hostPatterns: [/\.iop\.org$/i, /\.iopscience\.iop\.org$/i],
    needsSiteUrl: false,
  },
]);

export function detectPortalFromUrl(urlStr) {
  try {
    const preprint = authorPortal(urlStr);
    if (preprint) return getPortalMeta(preprint);
    const host = new URL(urlStr).hostname;
    for (const entry of PORTAL_CATALOG) {
      if (entry.hostPatterns?.some((re) => re.test(host))) {
        return entry;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function getPortalMeta(portalId) {
  return PORTAL_CATALOG.find((p) => p.id === portalId) || null;
}

/**
 * Returns the live browser URLs to hydrate when an SPA or session portal
 * requires real browser JS execution / SSO cookies to read submissions.
 */
export function getLiveSyncUrlsForAccount(account) {
  const meta = getPortalMeta(account.portalId);
  if (PREPRINT_SITES[account.portalId]) return [meta.defaultLoginUrl];
  const site = String(account.siteUrl || '').trim();

  if (account.portalId === 'scholarone') {
    const journal = scholarOneTarget(site)?.siteUrl;
    return journal ? [journal] : [];
  }
  if (account.portalId === 'springer_snapp') {
    return resolveSnappDashboardUrls(site);
  }
  if (account.portalId === 'nature_mts') {
    const mts = natureMtsSite(site);
    return mts ? [mts.endpoint] : [];
  }

  return [site || meta?.defaultLoginUrl].filter(Boolean);
}

export async function runAccountConnector(account, options = {}) {
  switch (account.portalId) {
    case 'arxiv':
    case 'biorxiv':
      return syncPreprintAccount(account, options);
    case 'scholarone':
      return syncScholarOneAccount(account, options);
    case 'ieee_rex':
      return syncIeeeRexAccount(account, options);
    case 'editorial_manager':
      return syncEditorialManagerAccount(account, options);
    case 'springer_snapp':
      return syncSnappAccount(account, options);
    case 'nature_mts':
      return syncNatureMtsAccount(account, options);
    case 'mdpi':
      return syncMdpiAccount(account, options);
    case 'wiley':
      return syncWileyAccount(account, options);
    case 'papercept':
    case 'paperplaza':
      return syncPaperCeptOrPlazaAccount(account, options);
    case 'aip':
      return syncAipAccount(account, options);
    case 'siam':
    case 'agu':
    case 'tcct':
      return syncSocietyPortalAccount(account, options);
    default:
      return syncCustomWebWatch({ url: account.siteUrl, title: account.label }, options);
  }
}

export async function runDirectTrackerConnector(tracker, options = {}) {
  switch (tracker.kind) {
    case 'arxiv':
      throw new Error('arXiv is account-only. Open your author dashboard.');
    case 'biorxiv':
      return syncPublicPreprint(tracker, options);
    case 'elsevier':
      return syncElsevierTracker(tracker, options);
    case 'aps':
      return syncApsDirectTracker(tracker, options);
    case 'iop':
      return syncIopDirectTracker(tracker, options);
    default:
      return [];
  }
}

export { syncCustomWebWatch };
