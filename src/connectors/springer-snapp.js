/**
 * Accept paper — Springer Nature SNAPP connector
 * (`submission.springernature.com`, Nature / BMC / Scientific Reports).
 */

import { fetchJsonSafe, fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { buildObservedRecord, extractEmbeddedJson } from './base-connector.js';
import { scanHtmlForManuscripts } from './universal-detector.js';

const SNAPP_HOME = 'https://submission.springernature.com/';

export function parseSnappSubmissions(payload) {
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.submissions)
      ? payload.submissions
      : Array.isArray(payload?.data?.submissions)
        ? payload.data.submissions
        : Array.isArray(payload?.props?.pageProps?.submissions)
          ? payload.props.pageProps.submissions
          : [];

  return items
    .filter((s) => s && typeof s === 'object')
    .map((s) => {
      const id = s.id || s.submissionId || s.manuscriptId || s.displayId || '';
      const title = s.title || s.articleTitle || s.manuscriptTitle || 'Untitled Springer Nature Submission';
      const journal = s.journalTitle || s.journal?.title || s.journal?.name || 'Springer Nature Journal';
      const status = s.currentStage?.name || s.statusName || s.status || s.stage || 'Submitted';
      const submittedDate = s.submittedAt || s.submissionDate || s.createdAt || '';
      const statusDate = s.updatedAt || s.statusChangedAt || s.lastModified || '';
      const detailUrl = s.url || (id ? `${SNAPP_HOME}submission/${encodeURIComponent(id)}` : SNAPP_HOME);

      return buildObservedRecord({
        portalId: 'springer_snapp',
        publisher: 'Springer Nature',
        manuscriptId: String(id),
        title,
        journal,
        rawStatus: String(status),
        submittedDate,
        statusDate,
        detailUrl,
        portalUrl: SNAPP_HOME,
      });
    });
}

export async function syncSnappAccount(account, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const targetUrl = account.siteUrl || SNAPP_HOME;

  try {
    const apiRes = await fetchJsonSafe(`${SNAPP_HOME}api/submissions`, {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      fetchImpl,
      timeoutMs: 18000,
    });
    if (apiRes.barrier?.kind === ERROR_CODES.AUTH_EXPIRED) {
      throw new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, 'Springer Nature SNAPP session expired.', { url: targetUrl });
    }
    if (apiRes.ok && apiRes.data) {
      const parsed = parseSnappSubmissions(apiRes.data);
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
    const parsed = parseSnappSubmissions(embedded);
    if (parsed.length) return parsed;
  }

  return scanHtmlForManuscripts(pageRes.text, {
    url: targetUrl,
    portalId: 'springer_snapp',
    publisher: 'Springer Nature',
    journal: 'Springer Nature',
  });
}
