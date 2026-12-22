/**
 * Paper Accept — IEEE PaperCept (`*.papercept.net`) & IFAC PaperPlaza (`*.paperplaza.net`, `ifac-sms.org`).
 * Covers TAC, TCST, L-CSS, CDC, ACC, RA-L, ICRA, IROS, CASE, Automatica, IFAC World Congress.
 */

import { fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { cleanJournalTitle, scanHtmlForManuscripts } from './universal-detector.js';
import { extractPageTitle } from './base-connector.js';

export function parsePaperCeptHtml(html, siteUrl, portalId = 'papercept') {
  const publisher = portalId === 'paperplaza' ? 'IFAC PaperPlaza' : 'IEEE PaperCept';
  const journal = cleanJournalTitle(extractPageTitle(html), siteUrl);
  return scanHtmlForManuscripts(html, {
    url: siteUrl,
    portalId,
    publisher,
    journal,
  });
}

export async function syncPaperCeptOrPlazaAccount(account, options = {}) {
  const portalId = account.portalId === 'paperplaza' ? 'paperplaza' : 'papercept';
  const siteUrl = account.siteUrl || (portalId === 'paperplaza'
    ? 'https://ifac.paperplaza.net/conferences/scripts/start.pl'
    : 'https://css.paperplaza.net/journals/scripts/start.pl');

  const res = await fetchTextSafe(siteUrl, {
    credentials: 'include',
    fetchImpl: options.fetchImpl,
    timeoutMs: 25000,
  });

  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url: siteUrl });
  }
  if (/Enter your PIN|name=["']Password["']/i.test(res.text) && !/Author Workspace|Active Submissions/i.test(res.text)) {
    throw new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, `${portalId} session expired.`, { url: siteUrl });
  }

  return parsePaperCeptHtml(res.text, res.url || siteUrl, portalId);
}
