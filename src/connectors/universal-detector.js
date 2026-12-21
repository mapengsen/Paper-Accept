/**
 * Accept paper — Universal heuristic manuscript table & card detector.
 * Works on Editorial Manager, OJS, eJournalPress, ScholarOne, AGU, SIAM,
 * and arbitrary academic submission dashboards without hardcoding selectors.
 */

import {
  buildObservedRecord,
  collapseSpaces,
  extractHtmlTables,
  extractPageTitle,
  inferJournalFromUrl,
} from './base-connector.js';
import { classifyEditorialStage, normalizeDateIso } from '../core/stage-classifier.js';
import { EDITORIAL_STAGES } from '../core/schema.js';

const HEADER_MATCHERS = {
  id: /^(?:ms\.?\s*id|manuscript\s*(?:id|no\.?|number|#)|paper\s*(?:id|no\.?|number|#)|submission\s*(?:id|no\.?|number)|tracking\s*(?:id|number)|article\s*id|ref(?:erence)?\s*(?:no\.?|id)?|编号|稿件编号|稿件号)$/i,
  idLoose: /(?:manuscript|paper|submission|article|tracking|ref)\s*(?:id|no\.?|number|#)|\bid\b|稿件号|编号/i,
  title: /(?:manuscript\s*)?title|article\s*title|paper\s*title|submission\s*title|论文题目|稿件标题|标题|题名/i,
  status: /(?:current\s*)?status|decision|stage|workflow|state|progress|审稿状态|当前状态|状态|处理结果/i,
  journal: /journal|publication|venue|conference|track|期刊|刊物|会议/i,
  submitted: /(?:date\s*)?submitted|submission\s*date|created|received|initial\s*date|投稿日期|投稿时间|收稿日期/i,
  updated: /status\s*date|last\s*(?:updated|modified)|decision\s*date|action\s*date|更新时间|状态日期/i,
  authors: /author|submitter|correspond|作者/i,
};

function mapHeaderColumns(headers) {
  const cols = {
    id: -1,
    title: -1,
    status: -1,
    journal: -1,
    submitted: -1,
    updated: -1,
    authors: -1,
  };

  headers.forEach((rawHeader, idx) => {
    const h = collapseSpaces(rawHeader);
    if (!h) return;
    if (cols.id < 0 && HEADER_MATCHERS.id.test(h)) cols.id = idx;
    else if (cols.title < 0 && HEADER_MATCHERS.title.test(h)) cols.title = idx;
    else if (cols.status < 0 && HEADER_MATCHERS.status.test(h)) cols.status = idx;
    else if (cols.journal < 0 && HEADER_MATCHERS.journal.test(h)) cols.journal = idx;
    else if (cols.submitted < 0 && HEADER_MATCHERS.submitted.test(h)) cols.submitted = idx;
    else if (cols.updated < 0 && HEADER_MATCHERS.updated.test(h)) cols.updated = idx;
    else if (cols.authors < 0 && HEADER_MATCHERS.authors.test(h)) cols.authors = idx;
  });

  // Second pass with loose ID matcher
  if (cols.id < 0) {
    headers.forEach((rawHeader, idx) => {
      if (idx === cols.title || idx === cols.status) return;
      if (cols.id < 0 && HEADER_MATCHERS.idLoose.test(collapseSpaces(rawHeader))) {
        cols.id = idx;
      }
    });
  }

  let score = 0;
  if (cols.status >= 0) score += 3;
  if (cols.title >= 0) score += 3;
  if (cols.id >= 0) score += 2;
  if (cols.submitted >= 0 || cols.updated >= 0) score += 1;
  if (cols.journal >= 0) score += 1;

  return { cols, score };
}

function looksLikeEmptyNotice(text) {
  return /^(?:no\s+(?:records|manuscripts|submissions|items|results)|none|empty|暂无|没有)/i.test(
    collapseSpaces(text)
  );
}

/**
 * Extracts manuscripts from raw HTML using semantic table header scoring.
 */
export function scanHtmlForManuscripts(html, options = {}) {
  const pageUrl = options.url || '';
  const portalId = options.portalId || 'web';
  const publisher = options.publisher || '';
  const fallbackJournal = options.journal || cleanJournalTitle(extractPageTitle(html), pageUrl);

  const tables = extractHtmlTables(html, pageUrl);
  const candidates = [];

  for (const table of tables) {
    const { cols, score } = mapHeaderColumns(table.headers);
    if (score < 4) continue; // Needs at least title+submitted or status+id/title

    for (const row of table.rows) {
      const joinedText = row.map((c) => c.text).join(' ').trim();
      if (!joinedText || looksLikeEmptyNotice(joinedText)) continue;

      const idCell = cols.id >= 0 ? row[cols.id] : null;
      const titleCell = cols.title >= 0 ? row[cols.title] : null;
      const statusCell = cols.status >= 0 ? row[cols.status] : null;
      const journalCell = cols.journal >= 0 ? row[cols.journal] : null;
      const submittedCell = cols.submitted >= 0 ? row[cols.submitted] : null;
      const updatedCell = cols.updated >= 0 ? row[cols.updated] : null;
      const authorsCell = cols.authors >= 0 ? row[cols.authors] : null;

      let title = titleCell?.text || '';
      let manuscriptId = idCell?.text || '';
      let rawStatus = statusCell?.multilineText?.split('\n')[0]?.trim() || statusCell?.text || '';
      const subStatus = statusCell?.multilineText?.split('\n').slice(1).join(' | ').trim() || '';

      // If no explicit status column, scan remaining cells for a recognizable stage
      if (!rawStatus) {
        for (const cell of row) {
          if (classifyEditorialStage(cell.text) !== EDITORIAL_STAGES.UNKNOWN) {
            rawStatus = cell.text;
            break;
          }
        }
      }

      // Skip navigation/footer rows that have neither a title nor a manuscript code
      if (!title && !manuscriptId) continue;
      if (title.length < 3 && !manuscriptId) continue;

      // Clean action labels appended to title cells
      title = title.replace(/\s*(?:View Submission|Action Links|View Details|Download PDF)$/i, '').trim();

      const detailUrl = titleCell?.href || idCell?.href || statusCell?.href || pageUrl;

      candidates.push(
        buildObservedRecord({
          portalId,
          publisher,
          manuscriptId,
          title: title || `Manuscript ${manuscriptId}`,
          journal: journalCell?.text || fallbackJournal,
          authors: authorsCell?.text || '',
          rawStatus: rawStatus || 'Submitted',
          subStatus,
          submittedDate: submittedCell?.text || findFirstDateInRow(row),
          statusDate: updatedCell?.text || '',
          detailUrl,
          portalUrl: pageUrl,
        })
      );
    }
  }

  return deduplicateScanned(candidates);
}

/**
 * Live-DOM scanner intended for injected content scripts (works on JS-rendered SPAs).
 */
export function scanLiveDocumentForManuscripts(doc, pageUrl = '') {
  if (!doc) return [];
  const results = [];

  // 1) Try standard HTML table serialization via scanHtmlForManuscripts
  const html = doc.body?.innerHTML || '';
  if (html) {
    results.push(
      ...scanHtmlForManuscripts(html, {
        url: pageUrl,
        journal: cleanJournalTitle(doc.title || '', pageUrl),
      })
    );
  }

  // 2) Fallback: detect SPA card lists (common in SNAPP, Wiley, IEEE ReX, OJS v3)
  if (!results.length && typeof doc.querySelectorAll === 'function') {
    const cardSelectors = [
      '[data-testid*="submission" i]',
      '[data-testid*="manuscript" i]',
      '[class*="submission-card" i]',
      '[class*="manuscript-card" i]',
      '[class*="submission-item" i]',
      '.submissions-list li',
      'article',
    ];
    const seenEl = new Set();
    for (const sel of cardSelectors) {
      const nodes = doc.querySelectorAll(sel);
      for (const node of nodes) {
        if (seenEl.has(node)) continue;
        seenEl.add(node);
        const text = collapseSpaces(node.innerText || node.textContent || '');
        if (text.length < 20 || text.length > 2500) continue;

        const stage = classifyEditorialStage(text);
        if (stage === EDITORIAL_STAGES.UNKNOWN) continue;

        const heading = node.querySelector('h1,h2,h3,h4,a[href*="submission"],a[href*="manuscript"]');
        const title = collapseSpaces(heading?.textContent || '');
        if (!title || title.length < 5) continue;

        const idMatch = text.match(/\b([A-Z]{2,10}[-_]\d{2,4}[-_][A-Z0-9-]{2,12}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/);
        const statusBadge = node.querySelector('[class*="status" i], [class*="badge" i], [class*="stage" i], [data-testid*="status" i]');
        const rawStatus = collapseSpaces(statusBadge?.textContent || '') || stage;
        const link = node.querySelector('a[href]');

        results.push(
          buildObservedRecord({
            portalId: 'web',
            manuscriptId: idMatch ? idMatch[1] : '',
            title,
            journal: cleanJournalTitle(doc.title || '', pageUrl),
            rawStatus,
            detailUrl: link?.href || pageUrl,
            portalUrl: pageUrl,
          })
        );
      }
    }
  }

  return deduplicateScanned(results);
}

function findFirstDateInRow(cells) {
  for (const c of cells) {
    const iso = normalizeDateIso(c.text);
    if (iso) return iso;
  }
  return null;
}

export function cleanJournalTitle(rawTitle, urlStr) {
  const cleaned = collapseSpaces(rawTitle)
    .replace(/\s*[-–|·:]\s*(?:ScholarOne Manuscripts|Editorial Manager|Author Center|Author Portal|Manuscripts|Submissions|Track your submission|Research Exchange).*$/i, '')
    .replace(/^(?:ScholarOne Manuscripts|Editorial Manager|Author Dashboard)\s*[-–|·:]\s*/i, '')
    .trim();
  if (cleaned && cleaned.length >= 2 && cleaned.length <= 120 && !/^login|sign in$/i.test(cleaned)) {
    return cleaned;
  }
  return inferJournalFromUrl(urlStr);
}

function deduplicateScanned(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = `${item.manuscriptId.toLowerCase()}::${item.title.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}
