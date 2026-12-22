/**
 * Paper Accept — Editorial Manager (`*.editorialmanager.com`) connector.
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
  const url = String(account.siteUrl || '').trim();
  if (!url) {
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'Editorial Manager 需要填写具体期刊网址（如 https://www.editorialmanager.com/pr/default.aspx）。');
  }
  try {
    const parsed = new URL(url);
    const slug = parsed.pathname.split('/').filter(Boolean)[0];
    if (parsed.hostname.endsWith('editorialmanager.com') && !slug) {
      throw new PortalTransportError(
        ERROR_CODES.PARSE_ERROR,
        'Editorial Manager 不能只填根域名，请填写具体期刊地址（例如 https://www.editorialmanager.com/pr/default.aspx）或在作者页面点工具栏图标一键接入。'
      );
    }
  } catch (err) {
    if (err instanceof PortalTransportError) throw err;
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'Editorial Manager 站点网址格式无效。');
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
