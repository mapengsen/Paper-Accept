import { classifyEditorialStage, normalizeDateIso } from './stage-classifier.js';
import { EDITORIAL_STAGES } from './schema.js';

// SNAPP uses the same UUID on the dashboard, progress page and revision page.
// Feedback links can carry an entire detail URL in their query string.
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const FEEDBACK = /^(?:how was your experience(?: today)?\??|an image of a cartoon face\b.*|give (?:us )?feedback)$/i;
const STEP = /^(?:[-–—:]\s*)?(?:in progress|done|completed?|pending|not started)$/i;
const PAGE_LABEL = /^(?:(?:track |manage )?(?:your |all |active )?submissions?|(?:view |track |show )?(?:submission )?(?:details|progress|history)|current status|progress so far of your submission|need help\??|submitted|with (?:the )?editor|technical check|peer review|under review|untitled (?:springer nature submission|manuscript)|springer nature submission \([a-f0-9]{8}\))$/i;

export function snappDetailId(url) {
  try {
    const { protocol, hostname, pathname } = new URL(url);
    if (protocol !== 'https:' || !/^(?:submission\.springernature\.com|researcher\.nature\.com|track\.springernature\.com)$/i.test(hostname)) return '';
    const id = pathname.match(/^\/(?:submission-details|submit-revision|submissions?)\/([^/]+)(?:\/|$)/i)?.[1];
    return UUID.test(id) ? id.toLowerCase() : '';
  } catch {
    return '';
  }
}

export function snappUuid(record) {
  const code = String(record.manuscriptId || '').trim();
  return snappDetailId(record.detailUrl) || (UUID.test(code) ? code.toLowerCase() : '');
}

export function isSnappTitle(value) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return Boolean(text && !UUID.test(text) && !FEEDBACK.test(text) && !STEP.test(text)
    && !PAGE_LABEL.test(text) && !/^(?:view submission details\b|you have an editor assessing your submission|your submission has |sign in$|log in$)/i.test(text)
    && !/\s*[-–—:]\s*(?:in progress|done|completed?)$/i.test(text));
}

export function isSnappArtifact(record) {
  return FEEDBACK.test(record.title) || FEEDBACK.test(record.journal)
    || STEP.test(record.title) || /^(?:https?:\/\/)?(?:[\w-]+\.)?surveymonkey\./i.test(record.detailUrl);
}

export function isSnappFallbackJournal(value) {
  return !value || /^(?:Springer Nature(?: Journal)?|Unknown Journal|Your submissions|Submission Details.*)$/i.test(value);
}

// Do not use journal names, shortened IDs or the number of visible cards
// to decide which saved manuscripts to keep.
export function splitLegacySnappRecords(list) {
  const kept = [];
  const artifacts = [];
  for (const record of list) {
    const automatic = record.portalId === 'springer_snapp' && !record.sources?.includes('manual')
      && !record.notes && !record.abstract && !record.resubmissionOfId && !record.resubmittedAsId;
    if (automatic && isSnappArtifact(record) && (!STEP.test(record.title) || !record.manuscriptId)) {
      artifacts.push(record);
    } else {
      kept.push(record);
    }
  }
  return { kept, artifacts };
}

// The portal's dated events are distinct from the user's local observation
// history. Re-reading the same list should never produce change notifications.
function normalizeHistory(events) {
  const history = [];
  for (const event of events || []) {
    const date = normalizeDateIso(event.date);
    const rawStatus = String(event.rawStatus || '').trim();
    if (!date || !rawStatus) continue;
    let stage = classifyEditorialStage(rawStatus);
    if (/^amendment requested$/i.test(rawStatus)) stage = EDITORIAL_STAGES.REVISION;
    if (/^ready for editorial assignment$/i.test(rawStatus)) stage = EDITORIAL_STAGES.EDITORIAL;
    history.push({ date, rawStatus, stage });
  }
  return history.sort((a, b) => a.date.localeCompare(b.date));
}

export function normalizeSnappObservations(rows) {
  const byId = new Map();
  for (const row of rows) {
    if (!row || isSnappArtifact(row) || !isSnappTitle(row.title)) continue;
    const manuscriptId = snappUuid(row) || String(row.manuscriptId || '').trim();
    if (!manuscriptId) continue;
    const key = manuscriptId.toLowerCase();
    const previous = byId.get(key);
    const current = { ...row, manuscriptId };
    const history = normalizeHistory(row.portalHistory);
    if (history.length) {
      current.portalHistory = history;
      current.submittedDate = history.find((ev) => /^submission received$/i.test(ev.rawStatus))?.date || row.submittedDate;
      current.statusDate ||= history.at(-1).date;
    }
    if (isSnappFallbackJournal(row.journal)) current.journal = previous?.journal || 'Springer Nature';
    if (previous && row.statusIsFallback) {
      byId.set(key, { ...previous, journal: current.journal });
    } else {
      byId.set(key, current);
    }
  }
  return Array.from(byId.values());
}
