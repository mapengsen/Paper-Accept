/**
 * Nature Portfolio's eJournalPress sites have separate author dashboards.
 * Never persist a main.plex query string (it may identify a login session).
 */
import { buildObservedRecord, collapseSpaces, extractFirstHref, stripHtmlTags } from './base-connector.js';
import { ERROR_CODES, fetchTextSafe, PortalTransportError } from '../core/safe-fetch.js';
import { classifyEditorialStage, normalizeDateIso } from '../core/stage-classifier.js';

export const MTS_JOURNALS = Object.freeze({
  nmeth: 'Nature Methods',
  ncomms: 'Nature Communications',
  natmachintell: 'Nature Machine Intelligence',
  nature: 'Nature',
  nmed: 'Nature Medicine',
  ng: 'Nature Genetics',
  nbt: 'Nature Biotechnology',
  ncb: 'Nature Cell Biology',
  nn: 'Nature Neuroscience',
  nsmb: 'Nature Structural & Molecular Biology',
  natbiomedeng: 'Nature Biomedical Engineering',
  natcomputsci: 'Nature Computational Science',
  nathumbehav: 'Nature Human Behaviour',
  nchem: 'Nature Chemistry',
  nphys: 'Nature Physics',
  natmetab: 'Nature Metabolism',
  nataging: 'Nature Aging',
  natsynth: 'Nature Synthesis',
  commsbio: 'Communications Biology',
  npjdigitalmed: 'npj Digital Medicine',
});

export function natureMtsSite(url) {
  try {
    const u = new URL(url);
    const slug = u.hostname.match(/^mts-([a-z0-9-]+)\.nature\.com$/)?.[1];
    if (!slug || ['common', 'spd'].includes(slug) || u.protocol !== 'https:' || u.port || u.username || u.password) return null;
    // Keep the original identity for existing accounts and vault bindings.
    // Some MTS roots redirect HTTPS to HTTP. Only navigate to the HTTPS app.
    return {
      siteUrl: u.origin + '/',
      endpoint: u.origin + '/cgi-bin/main.plex',
      journal: MTS_JOURNALS[slug] || 'Nature MTS (' + slug + ')',
    };
  } catch {
    return null;
  }
}

// Additional MTS sites can still be tracked in session mode. Only the
// journal-specific sites in the built-in directory support saved passwords.
export function natureMtsLoginSite(url) {
  const site = natureMtsSite(url);
  if (!site) return null;
  return Object.keys(MTS_JOURNALS).some((slug) => site.siteUrl === 'https://mts-' + slug + '.nature.com/')
    ? site : null;
}

const FIELDS = {
  manuscriptId: /^(?:(?:manuscript|tracking|submission|paper|ms\.?)\s*)?(?:number|no\.?|id|#)$/i,
  revisionRound: /^(?:current\s+)?revision\s*(?:number|no\.?|#)$/i,
  title: /^(?:(?:manuscript|paper|article|submission)\s+)?title$/i,
  rawStatus: /^(?:current\s+)?(?:(?:manuscript|submission|editorial|review)\s+)?(?:status|stage|decision)$/i,
  submittedDate: /^(?:date submitted|submission date|date received|submitted(?: on)?|received)$/i,
  statusDate: /^(?:last updated|status date|date of (?:last )?decision|last modified)$/i,
};
function fieldFor(label) {
  const text = collapseSpaces(label).replace(/\s*:$/, '');
  return Object.keys(FIELDS).find((name) => FIELDS[name].test(text));
}

// The author folder can consist entirely of "View Manuscript # … 18 days"
// links. Days here do not establish a submission date or an editorial stage.
const LIVE_LINK = /^view manuscript\s*#\s*([a-z][a-z0-9]*-(?=[\w./-]*\d)[\w./-]{2,64})(?:\s+(\d{1,5})\s+days?)?$/i;

function readStageHistory(tables) {
  for (const table of tables) {
    const start = table.findIndex(([stage, date]) => /^stage$/i.test(stage) && /^start date$/i.test(date));
    if (start < 0) continue;
    const history = [];
    for (const [label, value] of table.slice(start + 1)) {
      const rawStatus = collapseSpaces(label);
      const date = normalizeDateIso(value);
      if (rawStatus && date) history.push({ date, rawStatus, stage: classifyEditorialStage(rawStatus) });
    }
    // Check Status lists the latest event first. Reverse before sorting to
    // preserve the relative order of changes that happened on the same day.
    if (history.length) return history.reverse().sort((a, b) => a.date.localeCompare(b.date));
  }
  return [];
}

function detailIds(tables) {
  const ids = new Set();
  for (const table of tables) {
    for (const [label, value] of table) {
      if (fieldFor(label) !== 'manuscriptId') continue;
      const id = collapseSpaces(value).toUpperCase();
      if (/^(?=.*\d)[\w./-]{3,80}$/.test(id)) ids.add(id);
    }
  }
  return ids;
}

export function parseMtsTables(tables, url, live = []) {
  const site = natureMtsSite(url);
  if (!site) return [];
  const records = new Map();
  function add(row, expectedId) {
    const manuscriptId = collapseSpaces(row.manuscriptId || expectedId);
    const title = collapseSpaces(row.title);
    const rawStatus = collapseSpaces(row.rawStatus);
    if (!/^(?=.*\d)[\w./-]{3,80}$/.test(manuscriptId)) return;
    if (expectedId ? manuscriptId.toUpperCase() !== expectedId : !title || !rawStatus) return;
    if (/^(?:view|track|live manuscripts?|author tasks|manuscript (?:home|title)|title|n\/a)$/i.test(title)) return;
    if (/^(?:view|check|show)(?: manuscript)? status$|researcher home|please visit/i.test(rawStatus)) return;
    const key = manuscriptId.toUpperCase();
    const prev = records.get(key);
    const status = rawStatus || prev?.rawStatus || 'Live Manuscripts';
    const record = buildObservedRecord({
      ...prev, ...row, manuscriptId, title: title || prev?.title || key, rawStatus: status, stage: undefined,
      journal: site.journal, portalId: 'nature_mts', publisher: 'Nature Portfolio',
      detailUrl: site.endpoint, portalUrl: site.endpoint,
    });
    if (/^\d+$/.test(row.revisionRound)) record.revisionRound = Number(row.revisionRound);
    else if (prev?.revisionRound == null) delete record.revisionRound;
    if (status === 'Live Manuscripts') record.statusIsFallback = true;
    if (prev?.mtsDays != null) record.mtsDays = prev.mtsDays;
    records.set(key, record);
  }
  parsePage(tables);
  for (const entry of live) {
    const label = LIVE_LINK.exec(collapseSpaces(entry.label));
    if (!label) continue;
    const id = label[1].toUpperCase();
    if (!records.has(id)) add({}, id);
    if (label[2]) records.get(id).mtsDays = Number(label[2]);
    parsePage(entry.tables || [], id);
    if (entry.statusTables?.length) parsePage(entry.statusTables, id, true);
  }
  return Array.from(records.values());

  function parsePage(page, expectedId, requireId = false) {
    const ids = detailIds(page);
    if (expectedId && (requireId || ids.size) && (ids.size !== 1 || !ids.has(expectedId))) return;
    for (const table of page) parseTable(table, expectedId);
    if (ids.size !== 1) return;
    const record = records.get([...ids][0]);
    if (!record || record.statusIsFallback) return;
    const history = readStageHistory(page);
    const current = history.at(-1);
    if (current && current.rawStatus.toLowerCase() === record.rawStatus.toLowerCase()) {
      record.portalHistory = history;
      record.statusDate = current.date;
    }
  }

  function parseTable(table, expectedId) {
    if (table.some(([label, date]) => /^stage$/i.test(label) && /^start date$/i.test(date))) return;
    if (table.some((row) => row.some((cell) => /^(?:reviewer tasks|review assignments|manuscripts to review|review due date|reviewer role)$/i.test(cell)))) return;
    let headers;
    let detail = {};
    for (const row of table) {
      const fields = row.map(fieldFor);
      if (fields.includes('manuscriptId') && fields.includes('title') && fields.includes('rawStatus')) {
        headers = fields;
      } else if (headers) {
        const record = {};
        headers.forEach((field, i) => { if (field && !record[field]) record[field] = row[i]; });
        add(record, expectedId);
      } else if (fields[0] && row.length >= 2) {
        if (fields[0] === 'manuscriptId' && detail.manuscriptId) {
          add(detail, expectedId);
          detail = {};
        }
        detail[fields[0]] = row.slice(1).find(Boolean);
      }
    }
    if (detail.title || detail.rawStatus) add(detail, expectedId);
  }
}

function extractMtsPage(html, url) {
  const source = String(html || '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const tables = [];
  // Ignore outer layout tables. An inner results table can have a td header.
  for (const block of source.matchAll(/<table\b[^>]*>((?:(?!<table\b)[\s\S])*?)<\/table>/gi)) {
    const table = [];
    for (const row of block[1].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      table.push(Array.from(row[1].matchAll(/<(?:th|td)\b[^>]*>([\s\S]*?)<\/(?:th|td)>/gi),
        (cell) => collapseSpaces(stripHtmlTags(cell[1]))));
    }
    tables.push(table);
  }
  const live = [];
  const text = collapseSpaces(stripHtmlTags(source));
  if (/\blive manuscripts\b/i.test(text) && !/\b(?:reviewer tasks|review assignments|manuscripts to review)\b/i.test(text)) {
    for (const link of source.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      const label = collapseSpaces(stripHtmlTags(link[1]));
      if (LIVE_LINK.test(label)) live.push({ label, href: extractFirstHref(link[0], url) });
    }
  }
  let statusHref = '';
  if (detailIds(tables).size === 1 && !readStageHistory(tables).length) {
    for (const link of source.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
      if (/^check status$/i.test(collapseSpaces(stripHtmlTags(link[1])))) {
        statusHref = extractFirstHref(link[0], url);
        break;
      }
    }
  }
  return { tables, live, statusHref };
}

export function parseMtsHtml(html, url) {
  const { tables, live } = extractMtsPage(html, url);
  return parseMtsTables(tables, url, live);
}

// A list, an expired older tab and an open Check Status page can coexist.
// Enrich the same manuscript only, keeping a fresh status over stale history.
export function mergeMtsPages(rows) {
  const byId = new Map();
  for (const record of rows) {
    const id = record.manuscriptId.toUpperCase();
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, record);
      continue;
    }
    const sameStatus = prev.rawStatus === record.rawStatus;
    const better = (prev.statusIsFallback && !record.statusIsFallback)
      || (!record.statusIsFallback && record.statusDate && prev.statusDate && record.statusDate > prev.statusDate)
      || (sameStatus && !prev.portalHistory?.length && record.portalHistory?.length);
    const [main, extra] = better ? [record, prev] : [prev, record];
    const merged = { ...main };
    if (main.title === main.manuscriptId && extra.title) merged.title = extra.title;
    if (!main.submittedDate && extra.submittedDate) merged.submittedDate = extra.submittedDate;
    if (main.mtsDays == null && extra.mtsDays != null) merged.mtsDays = extra.mtsDays;
    byId.set(id, merged);
  }
  return [...byId.values()];
}

export async function syncNatureMtsAccount(account, options = {}) {
  const site = natureMtsSite(account.siteUrl);
  if (!site) throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, '请填写期刊的 https://mts-nmeth.nature.com/ 投稿网址。');
  async function read(url) {
    let page;
    try {
      page = await fetchTextSafe(url, {
        credentials: 'include', redirect: 'manual', fetchImpl: options.fetchImpl, timeoutMs: 12000,
      });
    } catch (err) {
      if (err instanceof PortalTransportError && ![ERROR_CODES.NETWORK_ERROR, ERROR_CODES.TIMEOUT].includes(err.code)) throw err;
      const timedOut = err.code === ERROR_CODES.TIMEOUT;
      throw new PortalTransportError(timedOut ? ERROR_CODES.TIMEOUT : ERROR_CODES.NETWORK_ERROR,
        site.journal + (timedOut ? ' 连接超时。' : ' 投稿页连接失败。') + '请点击「打开官网」检查网络连接。');
    }
    if (page.status === 0 || [301, 302, 303, 307, 308].includes(page.status)) {
      throw new PortalTransportError(ERROR_CODES.PORTAL_REDIRECT, '投稿页要求跳转，请在浏览器中打开该刊官网。');
    }
    if (page.barrier && page.barrier.kind !== ERROR_CODES.AUTH_EXPIRED) {
      throw new PortalTransportError(page.barrier.kind, page.barrier.reason);
    }
    if (page.barrier || natureMtsSite(page.url)?.siteUrl !== site.siteUrl
        || /<input\b[^>]*type\s*=\s*["']?password\b/i.test(page.text)) {
      throw new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, site.journal + ' 需在期刊官网登录，进入 Author Tasks → Live Manuscripts。');
    }
    if (!page.ok) throw new PortalTransportError(ERROR_CODES.NETWORK_ERROR, '期刊网站返回 HTTP ' + page.status, { status: page.status });
    return page.text;
  }
  function isJournalLink(href) {
    if (natureMtsSite(href)?.siteUrl !== site.siteUrl) return false;
    const target = new URL(href);
    return target.pathname === '/cgi-bin/main.plex' && Boolean(target.search);
  }
  async function readStatus({ tables, statusHref }) {
    if (!isJournalLink(statusHref)) return [];
    const status = extractMtsPage(await read(statusHref), site.endpoint);
    const ids = detailIds(status.tables);
    return ids.size === 1 && ids.has([...detailIds(tables)][0]) ? status.tables : [];
  }
  async function readList(html) {
    const page = extractMtsPage(html, site.endpoint);
    const { tables, live } = page;
    if (page.statusHref) {
      const status = await readStatus(page).catch(() => []);
      if (status.length) tables.push(...status);
    }
    // Only a labelled, same-site View Manuscript link may be read. Never
    // store the session URL or follow a redirect to a different endpoint.
    const seen = new Set();
    for (const entry of live) {
      const href = entry.href;
      if (!isJournalLink(href) || seen.has(href)) continue;
      seen.add(href);
      try {
        const detail = extractMtsPage(await read(href), site.endpoint);
        entry.tables = detail.tables;
        if (detailIds(detail.tables).has(LIVE_LINK.exec(entry.label)[1].toUpperCase())) {
          entry.statusTables = await readStatus(detail);
        }
      } catch (err) {
        // A missing detail page must not discard other papers in the folder.
        if ([ERROR_CODES.RATE_LIMITED, ERROR_CODES.HUMAN_CHALLENGE, ERROR_CODES.AUTH_EXPIRED].includes(err.code)) break;
      }
    }
    return parseMtsTables(tables, site.siteUrl, live);
  }
  const home = await read(site.endpoint);
  const rows = await readList(home);
  if (rows.length) return rows;
  // Follow the read-only Author Tasks folder only. Do not submit forms or
  // evaluate javascript: links. The live reader handles those pages on visit.
  for (const link of home.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = collapseSpaces(stripHtmlTags(link[1]));
    if (!/^(?:live manuscripts|active manuscripts|submitted manuscripts)(?:\s*\(\d+\))?$/i.test(label)) continue;
    const href = extractFirstHref(link[0], site.endpoint);
    if (!isJournalLink(href)) continue;
    return readList(await read(href));
  }
  return [];
}
