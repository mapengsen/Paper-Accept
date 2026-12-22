/**
 * Paper Accept — Society & Conference submission connectors:
 *  - SIAM (`*.siam.org`, e.g., SIMAX, SISC, SINUM)
 *  - AGU GEMS (`*.msubmit.net`, e.g., AGU Advances, JGR)
 *  - TCCT CMS (`cms.amss.ac.cn`, CCC / CCDC)
 */

import { isArxivUrl } from './preprints.js';
import { fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { cleanJournalTitle, scanHtmlForManuscripts } from './universal-detector.js';
import { extractPageTitle } from './base-connector.js';

export async function syncSocietyPortalAccount(account, options = {}) {
  const portalMap = {
    siam: { publisher: 'SIAM', defaultUrl: 'https://simax.siam.org/' },
    agu: { publisher: 'AGU', defaultUrl: 'https://aguadvances-submit.agu.org/' },
    tcct: { publisher: 'TCCT CMS', defaultUrl: 'https://cms.amss.ac.cn/' },
  };
  const meta = portalMap[account.portalId] || { publisher: 'Academic Portal', defaultUrl: account.siteUrl };
  const url = account.siteUrl || meta.defaultUrl;

  if (!url) {
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, `Missing URL for ${account.portalId}.`);
  }

  const res = await fetchTextSafe(url, {
    credentials: 'include',
    fetchImpl: options.fetchImpl,
    timeoutMs: 25000,
  });

  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url });
  }

  const journal = cleanJournalTitle(extractPageTitle(res.text), res.url || url);
  return scanHtmlForManuscripts(res.text, {
    url: res.url || url,
    portalId: account.portalId,
    publisher: meta.publisher,
    journal,
  });
}

/**
 * Syncs a user-added custom website watch (OJS, eJournalPress, custom journal portal).
 */
export async function syncCustomWebWatch(watch, options = {}) {
  if (!watch?.url) {
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'Custom watch URL is missing.');
  }

  if (isArxivUrl(watch.url)) throw new Error('Use your arXiv author dashboard.');
  const res = await fetchTextSafe(watch.url, {
    credentials: 'include',
    fetchImpl: options.fetchImpl,
    timeoutMs: 25000,
  });

  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url: watch.url });
  }

  return scanHtmlForManuscripts(res.text, {
    url: res.url || watch.url,
    portalId: 'web',
    publisher: watch.title || '',
    journal: watch.title || cleanJournalTitle(extractPageTitle(res.text), watch.url),
  });
}
