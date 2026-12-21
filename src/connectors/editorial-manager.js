/**
 * Accept paper — Editorial Manager (`*.editorialmanager.com`) connector.
 * Supports Springer, Elsevier, PLOS, Cell Press, and other journals hosted on EM.
 */

import { fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { cleanJournalTitle, scanHtmlForManuscripts } from './universal-detector.js';
import { extractPageTitle } from './base-connector.js';

export function parseEditorialManagerHtml(html, pageUrl) {
  const journal = cleanJournalTitle(extractPageTitle(html), pageUrl);
  return scanHtmlForManuscripts(html, {
    url: pageUrl,
    portalId: 'editorial_manager',
    publisher: 'Editorial Manager',
    journal,
  });
}

export async function syncEditorialManagerAccount(account, options = {}) {
  const url = account.siteUrl;
  if (!url) {
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'Editorial Manager URL is missing.');
  }

  const res = await fetchTextSafe(url, {
    credentials: 'include',
    fetchImpl: options.fetchImpl,
    timeoutMs: 25000,
  });

  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url });
  }
  if (/AuthorLogin\.aspx|default\.aspx\?pg=login/i.test(res.url) || /name=["']username["']/i.test(res.text)) {
    throw new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, 'Editorial Manager session expired.', { url });
  }

  return parseEditorialManagerHtml(res.text, res.url || url);
}
