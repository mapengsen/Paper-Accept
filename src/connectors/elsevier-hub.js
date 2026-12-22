/**
 * Paper Accept — Elsevier Track Your Submission connector.
 * Tracks manuscripts using the public UUID link from Elsevier confirmation emails
 * (`https://track.authorhub.elsevier.com/?uuid=...`) — no account login required.
 */

import { fetchJsonSafe, fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { buildObservedRecord, collapseSpaces, extractEmbeddedJson, stripHtmlTags } from './base-connector.js';
import { normalizeDateIso } from '../core/stage-classifier.js';

const UUID_REGEX = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function extractElsevierUuid(input) {
  const str = String(input || '').trim();
  const match = str.match(UUID_REGEX);
  return match ? match[0].toLowerCase() : null;
}

/**
 * Normalizes JSON payloads returned by Elsevier's tracking backend into our schema.
 */
export function parseElsevierTrackerPayload(payload, uuid) {
  if (!payload || typeof payload !== 'object') return null;

  const root = payload.submission || payload.data || payload;
  const title = root.DocumentTitle || root.title || root.manuscriptTitle || '';
  const journal = root.JournalName || root.journalName || root.publicationName || root.JournalAcronym || 'Elsevier Journal';
  const manuscriptId = root.PubdNumber || root.manuscriptNumber || root.ManuscriptNumber || root.submissionId || uuid.slice(0, 8);
  const revision = Number(root.LatestRevisionNumber ?? root.currentRevision ?? root.Revision ?? 0);
  const submittedDate = normalizeDateIso(root.SubmissionDate || root.submissionDate || root.FirstSubmittedDate);

  // Extract reviewer metrics from revision events if present
  const events = Array.isArray(root.ReviewEvents)
    ? root.ReviewEvents
    : Array.isArray(root.Events)
      ? root.Events
      : Array.isArray(root.events)
        ? root.events
        : [];

  let latestDate = root.LastUpdated || root.lastUpdated || root.StatusDate || null;
  let invited = 0;
  let accepted = 0;
  let completed = 0;
  const eventTypes = new Set();

  for (const ev of events) {
    const revNum = ev.Revision ?? ev.revision;
    if (Number.isFinite(revNum) && Number.isFinite(revision) && revNum < revision) {
      continue;
    }
    const evName = String(ev.Event || ev.event || ev.type || '').toUpperCase();
    eventTypes.add(evName);
    if (evName.includes('REVIEWER_INVITED')) invited += 1;
    if (evName.includes('REVIEWER_ACCEPTED')) accepted += 1;
    if (evName.includes('REVIEWER_COMPLETED')) completed += 1;
    const evDate = ev.Date || ev.date || ev.timestamp;
    if (evDate && (!latestDate || Number(evDate) > Number(latestDate))) {
      latestDate = evDate;
    }
  }

  let rawStatus = root.Status || root.currentStatus || root.status || '';
  if (!rawStatus) {
    if (completed > 0 && completed >= accepted && accepted > 0) {
      rawStatus = 'Required Reviews Completed';
    } else if (invited > 0 || accepted > 0) {
      rawStatus = 'Under Review';
    } else {
      rawStatus = 'With Editor';
    }
  }

  const reviewCounters = (invited || accepted || completed)
    ? { invited, accepted, completed }
    : null;

  const subStatus = reviewCounters
    ? `Invited: ${invited}, Accepted: ${accepted}, Completed: ${completed}`
    : '';

  return buildObservedRecord({
    portalId: 'elsevier',
    publisher: 'Elsevier',
    manuscriptId,
    title: title || `Elsevier Submission (${manuscriptId})`,
    journal,
    rawStatus,
    subStatus,
    submittedDate,
    statusDate: normalizeDateIso(latestDate) || submittedDate,
    reviewCounters,
    revisionRound: Number.isFinite(revision) ? revision : 0,
    detailUrl: `https://track.authorhub.elsevier.com/?uuid=${uuid}`,
    portalUrl: `https://track.authorhub.elsevier.com/?uuid=${uuid}`,
  });
}

/**
 * Fallback parser for rendered HTML captured from track.authorhub.elsevier.com.
 */
export function parseElsevierPageHtml(html, uuid) {
  const embedded = extractEmbeddedJson(html);
  if (embedded) {
    const fromJson = parseElsevierTrackerPayload(embedded, uuid);
    if (fromJson) return fromJson;
  }

  const text = stripHtmlTags(html);
  if (!text || text.length < 40) return null;

  const titleMatch = text.match(/(?:Article title|Manuscript title|Title)[:\s]+([^\n]{5,300})/i);
  const journalMatch = text.match(/(?:Journal|Submitted to)[:\s]+([^\n]{3,160})/i);
  const statusMatch = text.match(/(?:Current status|Status)[:\s]+([^\n]{3,120})/i);
  const invitedMatch = text.match(/Review invitations sent[:\s]+(\d+)/i);
  const acceptedMatch = text.match(/Review invitations accepted[:\s]+(\d+)/i);
  const completedMatch = text.match(/Reviews completed[:\s]+(\d+)/i);

  if (!titleMatch && !statusMatch && !completedMatch) return null;

  const reviewCounters = (invitedMatch || acceptedMatch || completedMatch)
    ? {
        invited: invitedMatch ? Number(invitedMatch[1]) : 0,
        accepted: acceptedMatch ? Number(acceptedMatch[1]) : 0,
        completed: completedMatch ? Number(completedMatch[1]) : 0,
      }
    : null;

  return buildObservedRecord({
    portalId: 'elsevier',
    publisher: 'Elsevier',
    manuscriptId: uuid.slice(0, 8).toUpperCase(),
    title: collapseSpaces(titleMatch?.[1] || `Elsevier Manuscript (${uuid.slice(0, 8)})`),
    journal: collapseSpaces(journalMatch?.[1] || 'Elsevier Journal'),
    rawStatus: collapseSpaces(statusMatch?.[1] || (reviewCounters ? 'Under Review' : 'With Editor')),
    reviewCounters,
    detailUrl: `https://track.authorhub.elsevier.com/?uuid=${uuid}`,
    portalUrl: `https://track.authorhub.elsevier.com/?uuid=${uuid}`,
  });
}

/**
 * Polls a single Elsevier direct tracker entry.
 */
export async function syncElsevierTracker(tracker, options = {}) {
  const uuid = extractElsevierUuid(tracker.token || tracker.sourceUrl);
  if (!uuid) {
    throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, 'Invalid Elsevier tracking UUID or URL.');
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;

  // Try official public tracker frontend page first (and check for embedded data)
  const pageUrl = `https://track.authorhub.elsevier.com/?uuid=${encodeURIComponent(uuid)}`;
  const apiCandidates = [
    `https://track.authorhub.elsevier.com/api/submissions/${encodeURIComponent(uuid)}`,
    `https://tnlkuelk67.execute-api.us-east-1.amazonaws.com/custom/elsevier/retrieve?uuid=${encodeURIComponent(uuid)}`,
  ];

  for (const endpoint of apiCandidates) {
    try {
      const res = await fetchJsonSafe(endpoint, {
        fetchImpl,
        headers: { Accept: 'application/json' },
        timeoutMs: 15000,
      });
      if (res.ok && res.data && !res.barrier) {
        const parsed = parseElsevierTrackerPayload(res.data, uuid);
        if (parsed) return [parsed];
      }
    } catch {
      // Continue to next endpoint or HTML fallback
    }
  }

  const pageRes = await fetchTextSafe(pageUrl, { fetchImpl, timeoutMs: 20000 });
  if (pageRes.barrier) {
    throw new PortalTransportError(pageRes.barrier.kind, pageRes.barrier.reason, { url: pageUrl });
  }
  const fromHtml = parseElsevierPageHtml(pageRes.text, uuid);
  if (fromHtml) return [fromHtml];

  // If SPA requires live browser rendering, return a stub prompting tab capture or refresh via open page
  if (tracker.label) {
    return [
      buildObservedRecord({
        portalId: 'elsevier',
        publisher: 'Elsevier',
        manuscriptId: uuid.slice(0, 8).toUpperCase(),
        title: tracker.label,
        journal: 'Elsevier Journal',
        rawStatus: 'Open Elsevier tracking page to refresh SPA state',
        detailUrl: pageUrl,
        portalUrl: pageUrl,
      }),
    ];
  }

  throw new PortalTransportError(
    ERROR_CODES.PARSE_ERROR,
    'Elsevier tracker page rendered dynamically; open the tracking link once to capture live status.',
    { url: pageUrl }
  );
}
