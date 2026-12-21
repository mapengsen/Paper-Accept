/**
 * Accept paper — IEEE Author Portal / Research Exchange connector
 * (`ieee.submission.researchexchange.com`).
 */

import { fetchJsonSafe, fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { buildObservedRecord, extractEmbeddedJson } from './base-connector.js';
import { scanHtmlForManuscripts } from './universal-detector.js';

const IEEE_REX_BASE = 'https://ieee.submission.researchexchange.com';

/**
 * Normalizes IEEE Research Exchange JSON submission lists.
 */
export function parseIeeeRexJson(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.submissions)
      ? payload.submissions
      : Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.items)
          ? payload.items
          : [];

  return list
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const id = item.manuscriptId || item.submissionId || item.displayId || item.id || '';
      const title = item.title || item.manuscriptTitle || item.paperTitle || 'Untitled IEEE Manuscript';
      const journal = item.journalName || item.publicationTitle || item.journal?.name || 'IEEE Journal';
      const status = item.status?.label || item.statusLabel || item.status || item.workflowStatus || 'Submitted';
      const submittedDate = item.submittedDate || item.createdAt || item.submissionDate || '';
      const statusDate = item.statusDate || item.updatedAt || item.lastModifiedDate || '';
      const detailUrl = item.url || (id ? `${IEEE_REX_BASE}/submission/${encodeURIComponent(id)}` : IEEE_REX_BASE);

      return buildObservedRecord({
        portalId: 'ieee_rex',
        publisher: 'IEEE',
        manuscriptId: String(id),
        title,
        journal,
        rawStatus: String(status),
        submittedDate,
        statusDate,
        detailUrl,
        portalUrl: IEEE_REX_BASE,
      });
    });
}

export async function syncIeeeRexAccount(account, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const baseUrl = account.siteUrl || IEEE_REX_BASE;

  // Try authenticated API endpoints first
  const apiUrls = [
    `${IEEE_REX_BASE}/api/v1/submissions`,
    `${IEEE_REX_BASE}/api/submissions`,
  ];

  for (const apiUrl of apiUrls) {
    try {
      const res = await fetchJsonSafe(apiUrl, {
        credentials: 'include',
        headers: { Accept: 'application/json' },
        fetchImpl,
        timeoutMs: 20000,
      });
      if (res.barrier?.kind === ERROR_CODES.AUTH_EXPIRED) {
        throw new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, 'IEEE Author Portal session expired.', { url: baseUrl });
      }
      if (res.ok && res.data) {
        const parsed = parseIeeeRexJson(res.data);
        if (parsed.length) return parsed;
      }
    } catch (err) {
      if (err instanceof PortalTransportError && err.code === ERROR_CODES.AUTH_EXPIRED) throw err;
    }
  }

  // Fallback to HTML dashboard fetch
  const pageRes = await fetchTextSafe(baseUrl, {
    credentials: 'include',
    fetchImpl,
    timeoutMs: 25000,
  });
  if (pageRes.barrier) {
    throw new PortalTransportError(pageRes.barrier.kind, pageRes.barrier.reason, { url: baseUrl });
  }

  const embedded = extractEmbeddedJson(pageRes.text);
  if (embedded) {
    const parsed = parseIeeeRexJson(embedded?.props?.pageProps || embedded);
    if (parsed.length) return parsed;
  }

  return scanHtmlForManuscripts(pageRes.text, {
    url: baseUrl,
    portalId: 'ieee_rex',
    publisher: 'IEEE',
    journal: 'IEEE Author Portal',
  });
}
