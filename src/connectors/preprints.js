import { buildObservedRecord, collapseSpaces, decodeHtmlEntities, extractHtmlTables, stripHtmlTags } from './base-connector.js';
import { fetchTextSafe } from '../core/safe-fetch.js';
import { normalizeDateIso } from '../core/stage-classifier.js';

export const PREPRINT_SITES = Object.freeze({
  arxiv: { name: 'arXiv', dashboard: 'https://arxiv.org/user/', section: 'Article Submissions' },
  biorxiv: { name: 'bioRxiv', dashboard: 'https://submit.biorxiv.org/', section: 'Author Area' },
});

export function authorPortal(url) {
  try {
    const u = new URL(url);
    if (u.origin === 'https://arxiv.org' && /^\/user(?:\/|$)/.test(u.pathname)) return 'arxiv';
    if (u.origin === 'https://submit.biorxiv.org') return 'biorxiv';
  } catch { /* Not an author dashboard. */ }
  return null;
}

// Never fetch the pasted URL. Remove version pins, query strings and fragments
// and reconstruct requests exclusively on the official hosts.
export function parsePreprint(input) {
  let id = String(input || '').trim();
  let kind;
  if (/^https?:\/\//i.test(id)) {
    let url;
    try { url = new URL(id); } catch { return null; }
    if (url.port || url.username || url.password) return null;
    id = url.pathname.slice(1).replace(/\/$/, '');
    if (/^(?:www\.|export\.)?arxiv\.org$/.test(url.hostname) && /^(?:abs|html|pdf)\//.test(id)) {
      kind = 'arxiv';
      id = id.slice(id.indexOf('/') + 1);
    } else if (/^(?:www\.)?biorxiv\.org$/.test(url.hostname) && id.startsWith('content/')) {
      kind = 'biorxiv';
      id = id.slice(8);
    } else if (!/^(?:dx\.)?doi\.org$/.test(url.hostname)) return null;
  }
  id = id.replace(/^doi:\s*/i, '').replace(/^10\.48550\/arxiv\./i, 'arXiv:')
    .replace(/\.(?:full(?:\.pdf)?|abstract|pdf)$/i, '').replace(/v[1-9]\d*$/i, '');
  const arxiv = id.match(/^(?:arxiv:\s*)?(\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|[a-z][a-z.-]*\/\d{7})$/i);
  if (kind !== 'biorxiv' && arxiv) {
    const token = arxiv[1].toLowerCase();
    return { kind: 'arxiv', token, sourceUrl: 'https://arxiv.org/abs/' + token };
  }
  if (kind !== 'arxiv' && /^10\.(?:1101|64898)\/(?:\d{4}\.\d\d\.\d\d\.)?\d{4,10}$/.test(id)) {
    return { kind: 'biorxiv', token: id, sourceUrl: 'https://www.biorxiv.org/content/' + id };
  }
  return null;
}

function arxivVersions(html, token) {
  const meta = [...html.matchAll(/<meta\b[^>]*>/gi)].map(([tag]) => tag);
  const get = (field) => {
    const tag = meta.find((s) => s.includes('"' + field + '"') || s.includes("'" + field + "'"));
    return decodeHtmlEntities(tag?.match(/\bcontent\s*=\s*(["'])(.*?)\1/is)?.[2]);
  };
  const id = get('citation_arxiv_id');
  if (id && parsePreprint(id)?.token !== token) return [];
  const title = get('citation_title') || stripHtmlTags(html.match(/<h1[^>]*class="title[^"]*"[^>]*>(.*?)<\/h1>/is)?.[1]).replace(/^Title:\s*/i, '');
  const history = stripHtmlTags(html.match(/<div[^>]*class=["']submission-history["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]);
  return [...history.matchAll(/\[v(\d+)\]\s*(?:[a-z]{3},\s*)?(\d{1,2} [a-z]{3} \d{4})/gi)]
    .map(([, n, date]) => ({ title, version: Number(n), date: normalizeDateIso(date) }));
}

function biorxivVersions(text, token) {
  let data;
  try { data = JSON.parse(text); } catch { return []; }
  return (Array.isArray(data?.collection) ? data.collection : [])
    .filter((v) => v.doi === token && (!v.server || /^biorxiv$/i.test(v.server)))
    .map((v) => ({ title: stripHtmlTags(v.title), version: Number(v.version), date: normalizeDateIso(v.date) }));
}

export async function syncPublicPreprint(tracker, { fetchImpl } = {}) {
  const target = parsePreprint(tracker.token);
  if (!target || target.kind !== tracker.kind) throw new Error('Invalid arXiv ID or bioRxiv DOI.');
  const { kind, token, sourceUrl } = target;
  const url = kind === 'arxiv' ? sourceUrl : 'https://api.biorxiv.org/details/biorxiv/' + token;
  const { text, ok, status } = await fetchTextSafe(url, { fetchImpl, credentials: 'omit', redirect: 'error', cache: 'no-store' });
  const name = PREPRINT_SITES[kind].name;
  if (!ok) throw new Error(name + ' HTTP ' + status);
  const versions = (kind === 'arxiv' ? arxivVersions(text, token) : biorxivVersions(text, token))
    .filter((v) => Number.isInteger(v.version) && v.version > 0 && v.date)
    .sort((a, b) => a.version - b.version);
  const latest = versions.at(-1);
  if (!latest?.title?.trim()) throw new Error(name + ' · 未找到公开版本，请核对编号或稍后重试 / No public version found.');
  const portalHistory = versions.map((v) => ({ date: v.date, stage: 'preprint', rawStatus: name + ' v' + v.version }));
  const record = buildObservedRecord({
    portalId: kind, portalLabel: name, journal: name, title: latest.title, manuscriptId: token,
    stage: 'preprint', rawStatus: portalHistory.at(-1).rawStatus, submittedDate: versions[0].date,
    statusDate: latest.date, revisionRound: latest.version, detailUrl: sourceUrl, portalUrl: sourceUrl,
  });
  return [{ ...record, portalHistory }];
}

// Keep private submission numbers distinct from public article IDs. The author
// dashboard can also list announced articles, sometimes without their version.
export function parseAuthorTables(kind, tables) {
  const site = PREPRINT_SITES[kind];
  if (!site) return [];
  const result = new Map();
  const field = (s) => collapseSpaces(s).replace(/\s*:$/, '').toLowerCase();
  for (const rows of tables) {
    if (!rows.length || rows.some((r) => r.some((s) => /^(reviewer tasks|review due date|review assignments)$/i.test(s)))) continue;
    const idField = /^(?:identifier|doi|arxiv id|(?:manuscript|paper|article|submission|ms)\s*(?:id|number|no\.?|#))$/;
    const titleField = /^(?:(?:article|manuscript|paper|submission) )?title$/;
    const statusField = /^(?:(?:current|manuscript|submission|article) )?(?:status|stage|decision)$/;
    const index = rows.findIndex((r) => r.some((s) => titleField.test(field(s))) && r.some((s) => idField.test(field(s))));
    const vertical = index < 0;
    const headers = (vertical ? rows.map((r) => r[0]) : rows[index]).map(field);
    const data = vertical ? [rows.map((r) => r[1])] : rows.slice(index + 1);
    for (const row of data) {
      const get = (re) => collapseSpaces(row[headers.findIndex((s) => re.test(s))] || '');
      const id = get(idField);
      const title = get(titleField);
      const status = get(statusField);
      if (!title || !/\d/.test(id) || id.length > 90 || title.length > 1000 || status.length > 120) continue;
      const published = parsePreprint(id);
      const article = published?.kind === kind ? published : null;
      if (!status && !article) continue;
      const manuscriptId = article?.token || id;
      result.set(manuscriptId, buildObservedRecord({
        portalId: kind, journal: site.name, portalLabel: site.name, manuscriptId, title,
        rawStatus: status || 'Posted', stage: article ? 'preprint' : 'submitted',
        submittedDate: get(/^(?:date submitted|submitted(?: on)?|submission date|date received)$/),
        statusDate: get(/^(?:last updated|status date|updated|last modified|date posted)$/),
        detailUrl: article?.sourceUrl || site.dashboard, portalUrl: site.dashboard,
      }));
    }
  }
  return [...result.values()];
}

export async function syncPreprintAccount(account, { fetchImpl } = {}) {
  const kind = account.portalId;
  const site = PREPRINT_SITES[kind];
  const read = async (url) => {
    const res = await fetchTextSafe(url, { fetchImpl, credentials: 'include', cache: 'no-store' });
    if (!res.ok || authorPortal(res.url) !== kind || /<input\b[^>]*type=["']?password/i.test(res.text)) return [];
    const tables = extractHtmlTables(res.text.replace(/<table\b[^>]*>(?=(?:(?!<\/?table\b)[\s\S])*<table\b)/gi, ''), res.url);
    const records = parseAuthorTables(kind, tables.map((t) => [t.headers, ...t.rows.map((r) => r.map((c) => c.text))]));
    if (!records.length && kind === 'biorxiv' && url === site.dashboard) {
      for (const [, href, label] of res.text.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        if (!/^(?:author area|submitted manuscripts|my manuscripts|manuscript status)(?:\s*\(\d+\))?$/i.test(stripHtmlTags(label))) continue;
        const next = new URL(decodeHtmlEntities(href), res.url);
        if (authorPortal(next) === kind && next.href !== url && !next.hash && !next.username && !next.password) return read(next.href);
      }
    }
    return records;
  };
  return read(site.dashboard);
}
