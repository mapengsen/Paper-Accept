/**
 * Accept paper — Springer Nature (SNAPP & Nature Research Hub) connector.
 * Covers Nature series, BMC, Scientific Reports, and Springer journals via
 * `https://researcher.nature.com/your-submissions` and `https://submission.springernature.com/`.
 */

import { fetchJsonSafe, fetchTextSafe, PortalTransportError, ERROR_CODES } from '../core/safe-fetch.js';
import { buildObservedRecord, extractEmbeddedJson } from './base-connector.js';
import { scanHtmlForManuscripts } from './universal-detector.js';

export const SNAPP_DASHBOARD_URLS = Object.freeze([
  'https://researcher.nature.com/your-submissions',
  'https://submission.springernature.com/',
]);

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const SNAPP_NOISE_RE = /how\s+was\s+your\s+experience|cartoon\s+face|very\s+unhappy|give\s+feedback/i;

/**
 * Extracts Springer Nature submission cards from SSR HTML while stripping
 * feedback widgets and progress-stepper sub-items.
 */
export function parseSnappHtmlCards(html, pageUrl = SNAPP_DASHBOARD_URLS[0]) {
  const cleaned = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<(?:header|footer|nav|aside)\b[\s\S]*?<\/(?:header|footer|nav|aside)>/gi, '')
    .replace(/<[^>]+class="[^"]*(?:feedback|survey|visually-hidden|sr-only)[^"]*"[^>]*>[\s\S]*?<\/[a-z0-9]+>/gi, '');

  const records = [];
  const seen = new Set();
  const blockRegex = /<(article|li|div)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;

  while ((m = blockRegex.exec(cleaned)) !== null) {
    const snippet = m[2];
    if (snippet.length < 40 || snippet.length > 5000) continue;
    if (SNAPP_NOISE_RE.test(snippet)) continue;

    const linkMatch = snippet.match(/href="(https?:\/\/[^"]*(?:submission-details|submissions)\/([0-9a-f-]{36})[^"]*|\/(?:submission-details|submissions)\/([0-9a-f-]{36})[^"]*)"/i);
    if (!linkMatch) continue;

    const uuid = (linkMatch[2] || linkMatch[3] || '').toLowerCase();
    if (!uuid || seen.has(uuid)) continue;

    // Ensure block contains only one unique submission UUID
    const allUuids = new Set((snippet.match(new RegExp(UUID_PATTERN.source, 'gi')) || []).map((u) => u.toLowerCase()));
    if (allUuids.size > 1) continue;

    const titleMatch = snippet.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
    const title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
    if (!title || SNAPP_NOISE_RE.test(title) || /^[-–—]/.test(title)) continue;

    const journalMatch = snippet.match(/(?:Journal|Submitted to)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/i)
      || snippet.match(/class="[^"]*journal[^"]*"[^>]*>([\s\S]*?)<\/[a-z0-9]+>/i);
    const journal = journalMatch
      ? journalMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
      : 'Springer Nature';

    const activeStepMatch = snippet.match(/aria-current="step"[^>]*>([\s\S]*?)<\/li>/i)
      || snippet.match(/<li[^>]*>([^<]*(?:With editor|Technical check|Peer review|Under review|Revision|Decision|Accepted|Rejected)[^<]*in\s+progress[^<]*)<\/li>/i);
    const rawStatus = activeStepMatch
      ? activeStepMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s*[-–—:]\s*in\s+progress\s*$/i, '').replace(/\s+/g, ' ').trim()
      : 'Submitted';

    const href = linkMatch[1].startsWith('http')
      ? linkMatch[1]
      : new URL(linkMatch[1], pageUrl).href;

    seen.add(uuid);
    records.push(
      buildObservedRecord({
        portalId: 'springer_snapp',
        publisher: 'Springer Nature',
        manuscriptId: uuid,
        title,
        journal,
        rawStatus,
        detailUrl: href,
        portalUrl: SNAPP_DASHBOARD_URLS[0],
      })
    );
  }

  return records;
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

  return items
    .filter((s) => s && typeof s === 'object')
    .map((s) => {
      const id = s.id || s.submissionId || s.manuscriptId || s.displayId || '';
      const title = s.title || s.articleTitle || s.manuscriptTitle || 'Untitled Springer Nature Submission';
      const journal = s.journalTitle || s.journal?.title || s.journal?.name || 'Springer Nature Journal';
      const status = s.currentStage?.name || s.statusName || s.status || s.stage || 'Submitted';
      const submittedDate = s.submittedAt || s.submissionDate || s.createdAt || '';
      const statusDate = s.updatedAt || s.statusChangedAt || s.lastModified || '';
      const detailUrl = s.url || (id
        ? `https://submission.springernature.com/submission-details/${encodeURIComponent(id)}`
        : SNAPP_DASHBOARD_URLS[0]);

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
        portalUrl: SNAPP_DASHBOARD_URLS[0],
      });
    });
}

export function resolveSnappDashboardUrls(siteUrl = '') {
  const clean = String(siteUrl || '').trim();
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

      const embedded = extractEmbeddedJson(pageRes.text);
      if (embedded) {
        const parsed = parseSnappSubmissions(embedded);
        if (parsed.length) return parsed;
      }

      const cardRows = parseSnappHtmlCards(pageRes.text, pageRes.url || targetUrl);
      if (cardRows.length) return cardRows;

      const tableRows = scanHtmlForManuscripts(pageRes.text, {
        url: pageRes.url || targetUrl,
        portalId: 'springer_snapp',
        publisher: 'Springer Nature',
        journal: 'Springer Nature',
      });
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
