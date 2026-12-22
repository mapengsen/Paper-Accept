/**
 * Paper Accept — Springer Nature (SNAPP & Nature Research Hub) connector.
 * Covers Nature series, BMC, Scientific Reports, and Springer journals via
 * `https://researcher.nature.com/your-submissions` and `https://submission.springernature.com/`.
 */

import { fetchJsonSafe, fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { isSnappArtifact, isSnappFallbackJournal, isSnappTitle, snappDetailId } from '../core/snapp-record.js';
import {
  buildObservedRecord, collapseSpaces, extractEmbeddedJson, extractFirstHref,
  extractKeyValuePairs, extractPageTitle, stripHtmlTags,
} from './base-connector.js';
import { scanHtmlForManuscripts } from './universal-detector.js';

export const SNAPP_DASHBOARD_URLS = Object.freeze([
  'https://researcher.nature.com/your-submissions',
  'https://submission.springernature.com/your-submissions',
  'https://submission.springernature.com/',
]);

function textOf(html) {
  return collapseSpaces(stripHtmlTags(html));
}

function readSnappHistory(html) {
  const list = html.match(/(?:id=["']submission-history-modal["']|Submission status history)[\s\S]*?<(?:ul|ol)\b[^>]*>([\s\S]*?)<\/(?:ul|ol)>/i)?.[1];
  if (!list) return [];
  const history = [];
  for (const item of list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const time = item[1].match(/<time\b[^>]*>([\s\S]*?)<\/time>/i);
    if (!time) continue;
    const rawStatus = textOf(item[1].slice(0, time.index)).replace(/\s+on$/i, '');
    history.push({ rawStatus, date: textOf(time[1]) });
  }
  return history;
}

// A dashboard <li> contains a second list of author / journal / UUID metadata.
// Match balanced containers, not the first closing </li> or </div>. Never use
// a wrapper containing multiple submissions as a source of shared metadata.
function* submissionBlocks(html, pageUrl) {
  const stack = [];
  for (const match of html.matchAll(/<(\/?)(article|li|section|div|main|a)\b[^>]*>/gi)) {
    const [tag, close, name] = match;
    const kind = name.toLowerCase();
    if (kind === 'a') {
      if (close) continue;
      const url = extractFirstHref(tag, pageUrl);
      const id = snappDetailId(url);
      if (!id) continue;
      for (const block of stack) block.links.set(id, url);
    } else if (!close) {
      stack.push({ kind, start: match.index + tag.length, links: new Map() });
    } else if (stack.at(-1)?.kind === kind) {
      const { start, links } = stack.pop();
      if (links.size !== 1) continue;
      const [[id, url]] = links;
      yield { id, url, html: html.slice(start, match.index), kind };
    }
  }
}

function readSnappBlock(html, id, url, journalHint = '') {
  const kv = extractKeyValuePairs(html);
  const headings = Array.from(html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi), (m) => textOf(m[2]));
  const label = html.match(/<(?:span|p|div)\b[^>]*(?:class|data-testid)=["'][^"']*(?:manuscript|article|submission)[-_]?title[^"']*["'][^>]*>([\s\S]*?)<\//i);
  const title = [
    kv['manuscript title'], kv['article title'], kv.title, textOf(label?.[1]), ...headings,
    ...Array.from(html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi))
      .filter((m) => snappDetailId(extractFirstHref(m[0], url)) === id)
      .map((m) => textOf(m[1])),
  ].find(isSnappTitle) || '';

  const items = Array.from(html.matchAll(/<li\b([^>]*)>((?:(?!<li\b)[\s\S])*?)<\/li>/gi),
    (m) => ({ attrs: m[1], text: textOf(m[2]) }));
  const idIndex = items.findIndex((item) => item.text.toLowerCase().includes(id));
  const previous = items[idIndex - 1]?.text || '';
  const journal = kv.journal || kv['submitted to'] || kv.publication
    || textOf(html.match(/(?:class|data-testid)=["'][^"']*journal[^"']*["'][^>]*>([\s\S]*?)<\/[a-z0-9]+>/i)?.[1])
    || (previous && !/author\s*:/i.test(previous) && previous !== title ? previous : '')
    || journalHint || 'Springer Nature';

  // The screen-reader suffix can be in a separate span. Keep it until the
  // current step has been selected, then strip it from the display text.
  const current = items.find(({ attrs }) => /aria-current=["'](?:step|true)["']/i.test(attrs))
    || items.find(({ text }) => /[-–—:]\s*in progress$/i.test(text));
  const status = current?.text.replace(/\s*[-–—:]\s*in progress$/i, '')
    || kv['current status'] || kv.status || kv.stage
    || textOf(html.match(/(?:class|data-testid)=["'][^"']*status-badge[^"']*["'][^>]*>([^<]+)/i)?.[1]);
  const statusDate = kv['last updated'] || kv['last update']
    || textOf(html.match(/<time\b[^>]*>([\s\S]*?)<\/time>/i)?.[1]);
  return {
    portalId: 'springer_snapp', publisher: 'Springer Nature', manuscriptId: id,
    title, journal, rawStatus: status, statusDate, detailUrl: url,
    submittedDate: kv['submitted on'] || kv['submission date'] || kv['date submitted'],
    portalUrl: SNAPP_DASHBOARD_URLS[0],
  };
}

function snappCandidates(html, pageUrl) {
  const cleaned = String(html || '')
    .replace(/<!--[\s\S]*?-->|<(script|style|nav|footer|aside|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const main = cleaned.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || cleaned;
  const pageId = snappDetailId(pageUrl);
  if (pageId) {
    const journal = extractPageTitle(cleaned).match(/^Submission Details\s*:\s*(.+)/i)?.[1];
    const detail = readSnappBlock(main, pageId, pageUrl, journal);
    detail.portalHistory = readSnappHistory(cleaned);
    return [detail];
  }

  const cards = new Map();
  for (const block of submissionBlocks('<main>' + main + '</main>', pageUrl)) {
    const prev = cards.get(block.id);
    if (prev?.complete) continue;
    const row = readSnappBlock(block.html, block.id, block.url);
    if (!row.title && prev?.row.title) continue;
    cards.set(block.id, { row, complete: ['li', 'article'].includes(block.kind) && Boolean(row.title) });
  }
  return Array.from(cards.values(), ({ row }) => row);
}

function toSnappRecords(rows) {
  return rows.filter((row) => isSnappTitle(row.title) && !isSnappArtifact(row)).map((row) => ({
    ...buildObservedRecord({ ...row, rawStatus: row.rawStatus || 'Submitted' }),
    ...(row.portalHistory?.length ? { portalHistory: row.portalHistory } : {}),
    statusIsFallback: !row.rawStatus,
  }));
}

export function parseSnappHtmlCards(html, pageUrl = SNAPP_DASHBOARD_URLS[0]) {
  return toSnappRecords(snappCandidates(html, pageUrl));
}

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

  const rows = items
    .filter((s) => s && typeof s === 'object' && !isSnappArtifact({ ...s, detailUrl: s.url }))
    .map((s) => {
      const id = snappDetailId(s.url) || s.submissionId || s.id || s.manuscriptId || s.displayId || '';
      const title = [s.manuscriptTitle, s.articleTitle, s.title].find(isSnappTitle);
      const journal = s.journalTitle || s.journalName || s.journal?.title || s.journal?.name || 'Springer Nature';
      const status = s.currentStage?.name || s.statusName || s.status?.label || s.status || s.stage;
      const submittedDate = s.submittedAt || s.submissionDate || s.createdAt || '';
      const statusDate = s.updatedAt || s.statusChangedAt || s.lastModified || '';
      const detailUrl = snappDetailId(s.url) ? s.url : (id
        ? `https://submission.springernature.com/submission-details/${encodeURIComponent(id)}`
        : SNAPP_DASHBOARD_URLS[0]);

      return {
        portalId: 'springer_snapp',
        publisher: 'Springer Nature',
        manuscriptId: String(id),
        title,
        journal,
        rawStatus: typeof status === 'string' ? status : '',
        submittedDate,
        statusDate,
        detailUrl,
        portalUrl: SNAPP_DASHBOARD_URLS[0],
      };
    });
  return toSnappRecords(rows.filter((row) => row.manuscriptId));
}

// The dashboard summary ("passed technical checks") can lag the actual
// workflow step. Only read an official, UUID-matched detail page.
async function completeSnappCard(card, fetchImpl) {
  if (card.title && card.rawStatus && !isSnappFallbackJournal(card.journal)) return card;
  const url = 'https://submission.springernature.com/submission-details/' + card.manuscriptId;
  if (snappDetailId(url) !== card.manuscriptId) return card;
  try {
    const res = await fetchTextSafe(url, { credentials: 'include', fetchImpl, timeoutMs: 10000 });
    if (!res.ok || res.barrier || snappDetailId(res.url) !== card.manuscriptId) return card;
    const [detail] = snappCandidates(res.text, res.url);
    if (!detail?.title) return card;
    return {
      ...card,
      title: detail.title,
      journal: isSnappFallbackJournal(detail.journal) ? card.journal : detail.journal,
      rawStatus: detail.rawStatus || card.rawStatus,
      statusDate: detail.statusDate || card.statusDate,
      submittedDate: detail.submittedDate || card.submittedDate,
      portalHistory: detail.portalHistory,
    };
  } catch {
    return card;
  }
}

export function resolveSnappDashboardUrls(siteUrl = '') {
  const clean = String(siteUrl || '').trim();
  if (snappDetailId(clean)) return [...SNAPP_DASHBOARD_URLS, clean];
  if (!clean || /^https?:\/\/submission\.springernature\.com\/?$/i.test(clean)) {
    return [...SNAPP_DASHBOARD_URLS];
  }
  return Array.from(new Set([clean, ...SNAPP_DASHBOARD_URLS]));
}

export async function syncSnappAccount(account, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const candidateUrls = resolveSnappDashboardUrls(account.siteUrl);

  let sawLoginWall = false;

  for (const targetUrl of candidateUrls) {
    try {
      const pageRes = await fetchTextSafe(targetUrl, {
        credentials: 'include',
        fetchImpl,
        timeoutMs: 20000,
      });

      if (pageRes.barrier?.kind === ERROR_CODES.AUTH_EXPIRED) {
        sawLoginWall = true;
        continue;
      }
      if (pageRes.barrier) {
        throw new PortalTransportError(pageRes.barrier.kind, pageRes.barrier.reason, { url: targetUrl });
      }
      if (/idp(?:-personal-authenticator)?\.springernature\.com|identity\.springernature\.com/i.test(pageRes.url || '')) {
        sawLoginWall = true;
        continue;
      }

      const pageUrl = pageRes.url || targetUrl;
      const cards = snappCandidates(pageRes.text, pageUrl);
      if (cards.length) {
        const completed = [];
        for (const card of cards) {
          completed.push(snappDetailId(pageUrl) ? card : await completeSnappCard(card, fetchImpl));
        }
        const rows = toSnappRecords(completed);
        if (rows.length) return rows;
      }

      const embedded = extractEmbeddedJson(pageRes.text);
      if (embedded) {
        const parsed = parseSnappSubmissions(embedded);
        if (parsed.length) return parsed;
      }

      const tableRows = scanHtmlForManuscripts(pageRes.text, {
        url: pageRes.url || targetUrl,
        portalId: 'springer_snapp',
        publisher: 'Springer Nature',
        journal: 'Springer Nature',
      }).filter((row) => row.manuscriptId && isSnappTitle(row.title) && !isSnappArtifact(row));
      if (tableRows.length) return tableRows;
    } catch (err) {
      if (err instanceof PortalTransportError && err.code === ERROR_CODES.HUMAN_CHALLENGE) throw err;
    }
  }

  // Try JSON endpoint if user has an active session cookie
  try {
    const apiRes = await fetchJsonSafe('https://submission.springernature.com/api/submissions', {
      credentials: 'include',
      headers: { Accept: 'application/json' },
      fetchImpl,
      timeoutMs: 12000,
    });
    if (apiRes.ok && apiRes.data && !apiRes.barrier) {
      const parsed = parseSnappSubmissions(apiRes.data);
      if (parsed.length) return parsed;
    }
  } catch {
    // Non-fatal; orchestrator will hydrate via Live Tab Reader
  }

  if (sawLoginWall) {
    throw new PortalTransportError(
      ERROR_CODES.AUTH_EXPIRED,
      'Springer Nature 未检测到已登录会话，请先打开官网登录一次再查询。',
      { url: SNAPP_DASHBOARD_URLS[0] }
    );
  }

  return [];
}
