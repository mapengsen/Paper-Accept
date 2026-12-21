/**
 * Accept paper — ScholarOne Manuscripts (`*.manuscriptcentral.com`) connector.
 * Covers IEEE journals (TPAMI, TNNLS, TII, TMI, TPWRS, T-ASE, JAS mc03),
 * Wiley, Taylor & Francis, SAGE, BMJ, Duke UP, SciELO (mc04), etc.
 */

import { fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import {
  buildObservedRecord,
  collapseSpaces,
  extractHtmlTables,
  extractPageTitle,
  inferJournalFromUrl,
} from './base-connector.js';
import { scanHtmlForManuscripts, cleanJournalTitle } from './universal-detector.js';

export function buildScholarOneAuthorUrl(siteUrl) {
  const u = new URL(siteUrl);
  const slug = u.pathname.split('/').filter(Boolean)[0] || '';
  if (!slug) return `${u.origin}/`;
  return `${u.origin}/${slug}?NEXT_PAGE=AUTHOR_DASHBOARD`;
}

export function isScholarOneLoginPage(html, finalUrl = '') {
  const text = String(html || '');
  return /name=["']?USERID["']?/i.test(text)
    || /id=["']?password["']?/i.test(text) && /ScholarOne/i.test(text)
    || /LOG_IN|LOGIN_FORM/i.test(text)
    || /\/login/i.test(finalUrl);
}

/**
 * Parses ScholarOne Author Dashboard HTML (Submitted Manuscripts, Manuscripts with Decisions,
 * Revised Manuscripts in Draft, Co-Authored Manuscripts).
 */
export function parseScholarOneDashboard(html, siteUrl) {
  const pageTitle = extractPageTitle(html);
  const journal = cleanJournalTitle(pageTitle, siteUrl) || inferJournalFromUrl(siteUrl);
  const publisher = /\bieee\b/i.test(journal) || /ieee/i.test(siteUrl) ? 'IEEE' : 'ScholarOne';

  const tables = extractHtmlTables(html, siteUrl);
  const records = [];

  for (const table of tables) {
    const headerLine = table.headers.join(' | ').toLowerCase();
    if (!/(?:status|manuscript|title|decision)/i.test(headerLine)) continue;

    const idxStatus = table.headers.findIndex((h) => /status/i.test(h));
    const idxId = table.headers.findIndex((h) => /\bid\b|manuscript\s*id/i.test(h));
    const idxTitle = table.headers.findIndex((h) => /title/i.test(h));
    const idxCreated = table.headers.findIndex((h) => /created|submitted|date/i.test(h));

    if (idxTitle < 0 && idxId < 0) continue;

    for (const row of table.rows) {
      const titleCell = idxTitle >= 0 ? row[idxTitle] : null;
      const idCell = idxId >= 0 ? row[idxId] : null;
      const statusCell = idxStatus >= 0 ? row[idxStatus] : null;
      const dateCell = idxCreated >= 0 ? row[idxCreated] : null;

      const rawTitle = collapseSpaces(titleCell?.text || '')
        .replace(/\bView Submission\b/gi, '')
        .replace(/\bView Decision Letter\b/gi, '')
        .trim();
      const manuscriptId = collapseSpaces(idCell?.text || '');

      if (!rawTitle && !manuscriptId) continue;
      if (/no manuscripts|you have no/i.test(rawTitle)) continue;

      // ScholarOne status cells often stack ADM / AE / EIC lines with primary status first
      const statusLines = (statusCell?.multilineText || '')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !/^(?:ADM|AE|EIC|SE|ME):/i.test(line));

      const rawStatus = statusLines[0] || collapseSpaces(statusCell?.text || '') || 'Submitted';
      const subStatus = statusLines.slice(1).join(' · ');

      records.push(
        buildObservedRecord({
          portalId: 'scholarone',
          publisher,
          manuscriptId,
          title: rawTitle || `Manuscript ${manuscriptId}`,
          journal,
          rawStatus,
          subStatus,
          submittedDate: dateCell?.text || '',
          statusDate: '',
          detailUrl: titleCell?.href || idCell?.href || siteUrl,
          portalUrl: siteUrl,
        })
      );
    }
  }

  if (records.length > 0) return records;

  // Fallback to universal detector if journal uses customized ScholarOne columns
  return scanHtmlForManuscripts(html, {
    url: siteUrl,
    portalId: 'scholarone',
    publisher,
    journal,
  });
}

export async function syncScholarOneAccount(account, options = {}) {
  const siteUrl = String(account.siteUrl || '').trim();
  if (!siteUrl) {
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'ScholarOne 需要填写具体期刊投稿网址（如 https://mc.manuscriptcentral.com/tpami-cs）。');
  }
  try {
    const parsed = new URL(siteUrl);
    const slug = parsed.pathname.split('/').filter(Boolean)[0];
    if (parsed.hostname.endsWith('manuscriptcentral.com') && !slug) {
      throw new PortalTransportError(
        ERROR_CODES.PARSE_ERROR,
        'ScholarOne 不能只填根域名 mc.manuscriptcentral.com，请填写具体期刊地址（例如 https://mc.manuscriptcentral.com/tpami-cs）或打开该期刊作者中心后点工具栏图标一键接入。'
      );
    }
  } catch (err) {
    if (err instanceof PortalTransportError) throw err;
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'ScholarOne 站点网址格式无效。');
  }

  const dashboardUrl = buildScholarOneAuthorUrl(siteUrl);
  const res = await fetchTextSafe(dashboardUrl, {
    credentials: 'include',
    fetchImpl: options.fetchImpl,
    timeoutMs: 25000,
  });

  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url: dashboardUrl });
  }
  if (isScholarOneLoginPage(res.text, res.url)) {
    throw new PortalTransportError(
      ERROR_CODES.AUTH_EXPIRED,
      'ScholarOne 登录会话已过期，请重新登录或更新加密账号密码。',
      { url: siteUrl }
    );
  }

  return parseScholarOneDashboard(res.text, siteUrl);
}
