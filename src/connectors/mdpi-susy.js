/**
 * Accept paper — MDPI SuSy (`susy.mdpi.com`) connector.
 * Covers all MDPI journals (Sensors, Remote Sensing, Applied Sciences, IJMS, etc.),
 * including both primary and co-authored manuscripts.
 */

import { fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { buildObservedRecord, collapseSpaces, extractHtmlTables } from './base-connector.js';
import { scanHtmlForManuscripts } from './universal-detector.js';

const MDPI_STATUS_URL = 'https://susy.mdpi.com/user/manuscripts/status';

export function parseMdpiStatusHtml(html, baseUrl = MDPI_STATUS_URL) {
  const tables = extractHtmlTables(html, baseUrl);
  const items = [];

  for (const table of tables) {
    const idxId = table.headers.findIndex((h) => /manuscript\s*id|\bid\b/i.test(h));
    const idxJournal = table.headers.findIndex((h) => /journal/i.test(h));
    const idxTitle = table.headers.findIndex((h) => /title/i.test(h));
    const idxStatus = table.headers.findIndex((h) => /status/i.test(h));
    const idxDate = table.headers.findIndex((h) => /submission\s*date|submitted|date/i.test(h));

    if (idxTitle < 0 && idxId < 0) continue;

    for (const row of table.rows) {
      const idText = collapseSpaces(idxId >= 0 ? row[idxId]?.text : '');
      const titleText = collapseSpaces(idxTitle >= 0 ? row[idxTitle]?.text : '');
      const journalText = collapseSpaces(idxJournal >= 0 ? row[idxJournal]?.text : '');
      const statusText = collapseSpaces(idxStatus >= 0 ? row[idxStatus]?.text : '');
      const dateText = collapseSpaces(idxDate >= 0 ? row[idxDate]?.text : '');

      if (!idText && !titleText) continue;
      if (/no manuscripts found/i.test(`${idText} ${titleText}`)) continue;

      items.push(
        buildObservedRecord({
          portalId: 'mdpi',
          publisher: 'MDPI',
          manuscriptId: idText,
          title: titleText || `MDPI ${idText}`,
          journal: journalText || 'MDPI Journal',
          rawStatus: statusText || 'Submitted',
          submittedDate: dateText,
          detailUrl: row[idxTitle]?.href || row[idxId]?.href || baseUrl,
          portalUrl: MDPI_STATUS_URL,
        })
      );
    }
  }

  if (items.length) return items;

  return scanHtmlForManuscripts(html, {
    url: baseUrl,
    portalId: 'mdpi',
    publisher: 'MDPI',
    journal: 'MDPI',
  });
}

export async function syncMdpiAccount(account, options = {}) {
  const targetUrl = account.siteUrl || MDPI_STATUS_URL;
  const res = await fetchTextSafe(targetUrl, {
    credentials: 'include',
    fetchImpl: options.fetchImpl,
    timeoutMs: 25000,
  });

  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url: targetUrl });
  }
  if (/auth\.mdpi\.com|\/login/i.test(res.url)) {
    throw new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, 'MDPI SuSy session expired.', { url: targetUrl });
  }

  return parseMdpiStatusHtml(res.text, res.url || targetUrl);
}
