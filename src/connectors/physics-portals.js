/**
 * Paper Accept — Physics & Engineering publisher connectors:
 *  - AIP Publishing (`*.peerx-press.org`, e.g., JAP, APL)
 *  - APS Physical Review (`authors.aps.org/Submissions/status/`, no-login POST lookup)
 *  - IOP Publishing (manuscript code lookup or ScholarOne session)
 */

import { fetchTextSafe, fetchJsonSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import {
  buildObservedRecord,
  collapseSpaces,
  extractKeyValuePairs,
  extractPageTitle,
  stripHtmlTags,
} from './base-connector.js';
import { cleanJournalTitle, scanHtmlForManuscripts } from './universal-detector.js';

const APS_STATUS_ENDPOINT = 'https://authors.aps.org/Submissions/status/';

/**
 * Parses APS status lookup HTML response.
 */
export function parseApsStatusHtml(html, accessionCode) {
  const kv = extractKeyValuePairs(html);
  const text = stripHtmlTags(html);

  if (/no manuscript found|unable to locate|invalid accession|not found/i.test(text) && !kv.title) {
    throw new PortalTransportError(
      ERROR_CODES.PARSE_ERROR,
      `APS returned no matching record for ${accessionCode}.`
    );
  }

  const title = kv.title || kv['manuscript title'] || text.match(/Title[:\s]+([^\n]{5,240})/i)?.[1] || `APS ${accessionCode}`;
  const journal = kv.journal || text.match(/Journal[:\s]+([^\n]{3,120})/i)?.[1] || 'Physical Review (APS)';
  const rawStatus = kv.status || kv['current status'] || text.match(/(?:Current\s+)?Status[:\s]+([^\n]{3,140})/i)?.[1] || 'Submitted';
  const submittedDate = kv.received || kv.submitted || kv['date received'] || '';
  const statusDate = kv['last activity'] || kv['status date'] || kv.updated || '';

  return buildObservedRecord({
    portalId: 'aps',
    publisher: 'APS',
    manuscriptId: accessionCode,
    title: collapseSpaces(title),
    journal: collapseSpaces(journal),
    rawStatus: collapseSpaces(rawStatus),
    submittedDate,
    statusDate,
    detailUrl: APS_STATUS_ENDPOINT,
    portalUrl: APS_STATUS_ENDPOINT,
  });
}

/**
 * Performs no-login POST lookup against APS status service using Accession Code + Author Last Name.
 */
export async function syncApsDirectTracker(tracker, options = {}) {
  const code = String(tracker.token || '').trim();
  const lastName = String(tracker.authorLastName || '').trim();
  if (!code || !lastName) {
    throw new PortalTransportError(
      ERROR_CODES.PARSE_ERROR,
      'APS tracking requires both Accession Code and Author Last Name.'
    );
  }

  const body = new URLSearchParams({
    acode: code,
    author: lastName,
  });

  const res = await fetchTextSafe(APS_STATUS_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    fetchImpl: options.fetchImpl,
    timeoutMs: 20000,
  });

  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url: APS_STATUS_ENDPOINT });
  }

  return [parseApsStatusHtml(res.text, code)];
}

/**
 * Parses AIP Publishing PeerX-Press author dashboard HTML.
 */
export function parseAipPeerXPressHtml(html, siteUrl) {
  const journal = cleanJournalTitle(extractPageTitle(html), siteUrl);
  return scanHtmlForManuscripts(html, {
    url: siteUrl,
    portalId: 'aip',
    publisher: 'AIP Publishing',
    journal,
  });
}

export async function syncAipAccount(account, options = {}) {
  const url = account.siteUrl || 'https://apl.peerx-press.org/';
  const res = await fetchTextSafe(url, {
    credentials: 'include',
    fetchImpl: options.fetchImpl,
    timeoutMs: 25000,
  });
  if (res.barrier) {
    throw new PortalTransportError(res.barrier.kind, res.barrier.reason, { url });
  }
  return parseAipPeerXPressHtml(res.text, res.url || url);
}

/**
 * Parses IOP Publishing article status JSON or HTML response.
 */
export function parseIopStatusPayload(payload, manuscriptId) {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload.article || payload.manuscript || payload.data || payload;
  const title = root.title || root.articleTitle || `IOP ${manuscriptId}`;
  const journal = root.journal || root.journalName || root.publication || 'IOP Publishing';
  const status = root.status || root.currentStatus || root.stage || 'Submitted';
  const submittedDate = root.submittedDate || root.receivedDate || '';
  const statusDate = root.statusDate || root.updatedDate || '';

  return buildObservedRecord({
    portalId: 'iop',
    publisher: 'IOP Publishing',
    manuscriptId,
    title,
    journal,
    rawStatus: status,
    submittedDate,
    statusDate,
    detailUrl: 'https://publishingsupport.iopscience.iop.org/',
    portalUrl: 'https://publishingsupport.iopscience.iop.org/',
  });
}

export async function syncIopDirectTracker(tracker, options = {}) {
  const code = String(tracker.token || '').trim();
  if (!code) {
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'IOP manuscript ID is required.');
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const trackUrl = `https://publishingsupport.iopscience.iop.org/track-my-article/?article=${encodeURIComponent(code)}`;

  try {
    const res = await fetchJsonSafe(
      `https://publishingsupport.iopscience.iop.org/wp-json/iop/v1/track/${encodeURIComponent(code)}`,
      { fetchImpl, timeoutMs: 15000 }
    );
    if (res.ok && res.data && !res.barrier) {
      const parsed = parseIopStatusPayload(res.data, code);
      if (parsed) return [parsed];
    }
  } catch {
    // Fallback to HTML check
  }

  const pageRes = await fetchTextSafe(trackUrl, { fetchImpl, timeoutMs: 20000 });
  if (pageRes.barrier) {
    throw new PortalTransportError(pageRes.barrier.kind, pageRes.barrier.reason, { url: trackUrl });
  }
  const scanned = scanHtmlForManuscripts(pageRes.text, {
    url: trackUrl,
    portalId: 'iop',
    publisher: 'IOP Publishing',
    journal: 'IOP Publishing',
  });
  if (scanned.length) return scanned;

  return [
    buildObservedRecord({
      portalId: 'iop',
      publisher: 'IOP Publishing',
      manuscriptId: code,
      title: tracker.label || `IOP Manuscript ${code}`,
      journal: 'IOP Publishing',
      rawStatus: 'Check IOP ScholarOne portal for live update',
      detailUrl: trackUrl,
      portalUrl: trackUrl,
    }),
  ];
}
