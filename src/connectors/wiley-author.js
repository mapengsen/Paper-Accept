/**
 * Accept paper — Wiley Author Services (`authors.wiley.com`) connector.
 * Covers Advanced Science, Advanced Functional Materials, Laser & Photonics Reviews, etc.
 */

import { fetchJsonSafe, fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { buildObservedRecord, extractEmbeddedJson } from './base-connector.js';
import { scanHtmlForManuscripts } from './universal-detector.js';

const WILEY_DASHBOARD_URL = 'https://authors.wiley.com/submissions';

export function parseWileyPayload(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.submissions)
      ? payload.submissions
      : Array.isArray(payload?.articles)
        ? payload.articles
        : Array.isArray(payload?.data)
          ? payload.data
          : [];

  return list
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const id = item.manuscriptId || item.articleId || item.id || '';
      const title = item.title || item.articleTitle || 'Untitled Wiley Submission';
      const journal = item.journalTitle || item.journalName || item.journal?.name || 'Wiley Journal';
      const status = item.statusDescription || item.status || item.stage || 'Submitted';
      const submittedDate = item.submissionDate || item.createdDate || '';
      const statusDate = item.statusDate || item.lastUpdated || '';

      return buildObservedRecord({
        portalId: 'wiley',
        publisher: 'Wiley',
        manuscriptId: String(id),
        title,
        journal,
        rawStatus: String(status),
        submittedDate,
        statusDate,
        detailUrl: item.url || WILEY_DASHBOARD_URL,
        portalUrl: WILEY_DASHBOARD_URL,
      });
    });
}

export async function syncWileyAccount(account, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const targetUrl = account.siteUrl || WILEY_DASHBOARD_URL;

  try {
    const apiRes = await fetchJsonSafe('https://authors.wiley.com/api/submissions', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      fetchImpl,
      timeoutMs: 18000,
    });
    if (apiRes.barrier?.kind === ERROR_CODES.AUTH_EXPIRED) {
      throw new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, 'Wiley Author Services session expired.', { url: targetUrl });
    }
    if (apiRes.ok && apiRes.data) {
      const parsed = parseWileyPayload(apiRes.data);
      if (parsed.length) return parsed;
    }
  } catch (err) {
    if (err instanceof PortalTransportError && err.code === ERROR_CODES.AUTH_EXPIRED) throw err;
  }

  const pageRes = await fetchTextSafe(targetUrl, {
    credentials: 'include',
    fetchImpl,
    timeoutMs: 25000,
  });
  if (pageRes.barrier) {
    throw new PortalTransportError(pageRes.barrier.kind, pageRes.barrier.reason, { url: targetUrl });
  }

  const embedded = extractEmbeddedJson(pageRes.text);
  if (embedded) {
    const parsed = parseWileyPayload(embedded);
    if (parsed.length) return parsed;
  }

  return scanHtmlForManuscripts(pageRes.text, {
    url: targetUrl,
    portalId: 'wiley',
    publisher: 'Wiley',
    journal: 'Wiley',
  });
}
