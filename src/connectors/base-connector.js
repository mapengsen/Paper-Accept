/**
 * Paper Accept — Shared HTML parsing, entity decoding, table extraction,
 * and normalized manuscript record utilities (zero external dependencies).
 */

import { classifyEditorialStage, normalizeDateIso, parseReviewCounters } from '../core/stage-classifier.js';

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '—',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  hellip: '...',
};

export function decodeHtmlEntities(input) {
  return String(input || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code.startsWith('#x') || code.startsWith('#X')) {
      const cp = parseInt(code.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    if (code.startsWith('#')) {
      const cp = parseInt(code.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

export function stripHtmlTags(html) {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

export function collapseSpaces(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

export function extractPageTitle(html) {
  const m = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? collapseSpaces(stripHtmlTags(m[1])) : '';
}

export function extractFirstHeading(html) {
  const m = String(html || '').match(/<h[12][^>]*>([\s\S]*?)<\/h[12]>/i);
  return m ? collapseSpaces(stripHtmlTags(m[1])) : '';
}

export function extractFirstHref(cellHtml, baseUrl = '') {
  const m = String(cellHtml || '').match(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const raw = m ? (m[1] || m[2] || m[3] || '') : '';
  if (!raw || raw.startsWith('javascript:') || raw.startsWith('#')) return '';
  try {
    return baseUrl ? new URL(decodeHtmlEntities(raw), baseUrl).href : decodeHtmlEntities(raw);
  } catch {
    return decodeHtmlEntities(raw);
  }
}

/**
 * Extracts all HTML tables with headers, cell text, cell raw HTML, and first link.
 */
export function extractHtmlTables(html, baseUrl = '') {
  const source = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const tables = [];
  const tableRegex = /<table\b([^>]*)>([\s\S]*?)<\/table>/gi;
  let tableMatch;

  while ((tableMatch = tableRegex.exec(source)) !== null) {
    const attrs = tableMatch[1] || '';
    const inner = tableMatch[2] || '';
    // Skip outer layout tables that wrap nested tables
    if (/<table\b/i.test(inner)) continue;

    const rows = [];
    const rowRegex = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(inner)) !== null) {
      const rowHtml = rowMatch[1];
      const cells = [];
      const cellRegex = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
      let cellMatch;
      while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
        const tag = cellMatch[1].toLowerCase();
        const cellHtml = cellMatch[2];
        cells.push({
          tag,
          text: collapseSpaces(stripHtmlTags(cellHtml)),
          multilineText: stripHtmlTags(cellHtml),
          html: cellHtml,
          href: extractFirstHref(cellHtml, baseUrl),
        });
      }
      if (cells.length) rows.push(cells);
    }

    if (rows.length < 2) continue;

    // Identify header row: prefer first row made mostly of <th>, else first row
    let headerIdx = rows.findIndex((r) => r.filter((c) => c.tag === 'th').length >= Math.ceil(r.length / 2));
    if (headerIdx < 0) headerIdx = 0;

    const headers = rows[headerIdx].map((c) => c.text);
    const bodyRows = rows.slice(headerIdx + 1).filter((r) => r.some((c) => c.text));

    tables.push({
      attrs,
      headers,
      rows: bodyRows,
    });
  }

  return tables;
}

/**
 * Extracts key/value pairs from <dl> or 2-column label/value tables.
 */
export function extractKeyValuePairs(html) {
  const pairs = {};
  const source = String(html || '');

  const dlRegex = /<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi;
  let m;
  while ((m = dlRegex.exec(source)) !== null) {
    const k = collapseSpaces(stripHtmlTags(m[1])).replace(/:$/, '').toLowerCase();
    const v = collapseSpaces(stripHtmlTags(m[2]));
    if (k && v) pairs[k] = v;
  }

  const trRegex = /<tr\b[^>]*>\s*<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>\s*<td\b[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi;
  while ((m = trRegex.exec(source)) !== null) {
    const k = collapseSpaces(stripHtmlTags(m[1])).replace(/:$/, '').toLowerCase();
    const v = collapseSpaces(stripHtmlTags(m[2]));
    if (k && v && k.length < 60 && !(k in pairs)) {
      pairs[k] = v;
    }
  }
  return pairs;
}

/**
 * Attempts to extract embedded JSON blobs like Next.js __NEXT_DATA__ or inline JSON scripts.
 */
export function extractEmbeddedJson(html, idPattern = /__NEXT_DATA__/i) {
  const regex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = regex.exec(String(html || ''))) !== null) {
    const attrs = m[1] || '';
    const body = (m[2] || '').trim();
    if (!body) continue;
    if (idPattern.test(attrs) || /application\/(?:ld\+)?json/i.test(attrs)) {
      try {
        return JSON.parse(body);
      } catch {
        // Keep scanning
      }
    }
  }
  return null;
}

export function inferJournalFromUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    const hostParts = u.hostname.split('.');
    if (u.hostname.endsWith('manuscriptcentral.com')) {
      const slug = u.pathname.split('/').filter(Boolean)[0];
      if (slug) return slug.toUpperCase().replace(/[-_]+/g, ' ');
    }
    if (u.hostname.endsWith('editorialmanager.com')) {
      const slug = u.pathname.split('/').filter(Boolean)[0];
      if (slug) return slug.toUpperCase();
    }
    if (hostParts.length >= 3 && !['www', 'mc', 'mc03', 'mc04', 'submit', 'authors', 'submission'].includes(hostParts[0])) {
      return hostParts[0].toUpperCase();
    }
    return u.hostname;
  } catch {
    return 'Unknown Journal';
  }
}

export function buildObservedRecord(fields) {
  const rawStatus = collapseSpaces(fields.rawStatus || fields.status || '');
  const subStatus = collapseSpaces(fields.subStatus || '');
  const stage = fields.stage || classifyEditorialStage(rawStatus, subStatus);
  const reviewCounters = fields.reviewCounters || parseReviewCounters(`${rawStatus} ${subStatus}`);

  return {
    portalId: fields.portalId || 'web',
    portalLabel: fields.portalLabel || '',
    manuscriptId: collapseSpaces(fields.manuscriptId || ''),
    title: collapseSpaces(fields.title || '') || 'Untitled Manuscript',
    journal: collapseSpaces(fields.journal || '') || inferJournalFromUrl(fields.detailUrl || fields.portalUrl || ''),
    publisher: collapseSpaces(fields.publisher || ''),
    authors: collapseSpaces(fields.authors || ''),
    abstract: collapseSpaces(fields.abstract || ''),
    rawStatus: rawStatus || 'Submitted',
    subStatus,
    stage,
    submittedDate: normalizeDateIso(fields.submittedDate),
    statusDate: normalizeDateIso(fields.statusDate),
    reviewCounters,
    revisionRound: Number.isFinite(fields.revisionRound) ? fields.revisionRound : 0,
    detailUrl: fields.detailUrl || '',
    portalUrl: fields.portalUrl || '',
  };
}
