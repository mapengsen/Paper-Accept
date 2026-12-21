/**
 * Accept paper — Direct Author Guidelines & Submission Portal Resolver.
 *
 * 3-Layer resolution pipeline:
 *  1) Instant verified match against curated academic directory (`venue-directory.js`)
 *  2) Live metadata verification via OpenAlex `/sources` & Crossref `/journals` APIs
 *  3) Publisher-specific official Author Guidelines URL synthesis + homepage link discovery
 *  + Optional LLM-powered submission rules extractor (word limits, template, blind review, APC)
 */

import { fetchJsonSafe, fetchTextSafe } from '../core/safe-fetch.js';
import { decodeHtmlEntities, stripHtmlTags } from '../connectors/base-connector.js';
import { findVerifiedVenue } from './venue-directory.js';
import { callLlmChat } from './llm-gateway.js';

const OPENALEX_SOURCES_API = 'https://api.openalex.org/sources';
const CROSSREF_JOURNALS_API = 'https://api.crossref.org/journals';

/**
 * Derives official Author Guidelines / Instructions for Authors URLs
 * from a verified journal homepage URL, ISSN, and publisher name.
 */
export function derivePublisherGuidelinesUrl({ homepageUrl = '', publisher = '', issn = '', name = '' }) {
  const pub = String(publisher || '').toLowerCase();
  const cleanIssn = String(issn || '').replace(/[^0-9xX]/g, '');

  try {
    if (homepageUrl) {
      const u = new URL(homepageUrl);
      const host = u.hostname.toLowerCase();
      const path = u.pathname.replace(/\/+$/, '');

      // Elsevier ScienceDirect
      if (host.includes('sciencedirect.com') && /\/journal\/([^/]+)/i.test(path)) {
        const slug = path.match(/\/journal\/([^/]+)/i)[1];
        return {
          guidelinesUrl: `https://www.sciencedirect.com/journal/${slug}/publish/guide-for-authors`,
          urlSource: 'publisher_pattern',
        };
      }

      // Springer Link
      if (host.includes('link.springer.com') && /\/journal\/(\d+)/i.test(path)) {
        const jid = path.match(/\/journal\/(\d+)/i)[1];
        return {
          guidelinesUrl: `https://link.springer.com/journal/${jid}/submission-guidelines`,
          submissionUrl: `https://submission.springernature.com/new-submission/${jid}/3`,
          urlSource: 'publisher_pattern',
        };
      }

      // Nature Portfolio
      if (host.endsWith('nature.com') && path && path !== '/') {
        const slug = path.split('/').filter(Boolean)[0];
        return {
          guidelinesUrl: `https://www.nature.com/${slug}/submission-guidelines`,
          urlSource: 'publisher_pattern',
        };
      }

      // MDPI
      if (host.includes('mdpi.com') && /\/journal\/([^/]+)/i.test(path)) {
        const slug = path.match(/\/journal\/([^/]+)/i)[1];
        return {
          guidelinesUrl: `https://www.mdpi.com/journal/${slug}/instructions`,
          submissionUrl: `https://susy.mdpi.com/user/manuscripts/upload/?journal=${slug}`,
          urlSource: 'publisher_pattern',
        };
      }

      // Wiley Online Library
      if (host.includes('onlinelibrary.wiley.com')) {
        const jCode = path.match(/\/journal\/([0-9xX]{8})/)?.[1] || cleanIssn;
        if (jCode) {
          return {
            guidelinesUrl: `https://onlinelibrary.wiley.com/page/journal/${jCode.toLowerCase()}/homepage/author-guidelines`,
            urlSource: 'publisher_pattern',
          };
        }
      }

      // PLOS
      if (host.includes('journals.plos.org') && path) {
        const slug = path.split('/').filter(Boolean)[0];
        return {
          guidelinesUrl: `https://journals.plos.org/${slug}/s/submission-guidelines`,
          urlSource: 'publisher_pattern',
        };
      }

      // Frontiers
      if (host.includes('frontiersin.org') && /\/journals\/([^/]+)/i.test(path)) {
        const slug = path.match(/\/journals\/([^/]+)/i)[1];
        return {
          guidelinesUrl: `https://www.frontiersin.org/journals/${slug}/for-authors/author-guidelines`,
          urlSource: 'publisher_pattern',
        };
      }

      // Taylor & Francis
      if (host.includes('tandfonline.com')) {
        const code = path.match(/\/journals\/([a-z0-9]+)/i)?.[1];
        if (code) {
          return {
            guidelinesUrl: `https://www.tandfonline.com/action/authorSubmission?show=instructions&journalCode=${code}`,
            urlSource: 'publisher_pattern',
          };
        }
      }

      // ACM Digital Library
      if (host === 'dl.acm.org' && /\/journal\/([^/]+)/i.test(path)) {
        const slug = path.match(/\/journal\/([^/]+)/i)[1];
        return {
          guidelinesUrl: `https://dl.acm.org/journal/${slug}/author-guidelines`,
          urlSource: 'publisher_pattern',
        };
      }

      // Oxford Academic
      if (host === 'academic.oup.com' && path) {
        const slug = path.split('/').filter(Boolean)[0];
        return {
          guidelinesUrl: `https://academic.oup.com/${slug}/pages/General_Instructions`,
          urlSource: 'publisher_pattern',
        };
      }

      // SAGE Journals
      if (host.includes('journals.sagepub.com')) {
        const slug = path.match(/\/home\/([a-z0-9]+)/i)?.[1];
        if (slug) {
          return {
            guidelinesUrl: `https://journals.sagepub.com/author-instructions/${slug}`,
            urlSource: 'publisher_pattern',
          };
        }
      }

      // Cambridge Core
      if (host.includes('cambridge.org') && /\/journals\/([^/]+)/i.test(path)) {
        const slug = path.match(/\/journals\/([^/]+)/i)[1];
        return {
          guidelinesUrl: `https://www.cambridge.org/core/journals/${slug}/information/author-instructions`,
          urlSource: 'publisher_pattern',
        };
      }

      // ACS Publications
      if (host.includes('pubs.acs.org') && /\/journal\/([a-z0-9]+)/i.test(path)) {
        const coden = path.match(/\/journal\/([a-z0-9]+)/i)[1];
        return {
          guidelinesUrl: `https://publish.acs.org/publish/author_guidelines?coden=${coden}`,
          submissionUrl: 'https://acs.manuscriptcentral.com/acs',
          urlSource: 'publisher_pattern',
        };
      }

      // APS Physical Review
      if (host.includes('journals.aps.org') && path) {
        const slug = path.split('/').filter(Boolean)[0];
        return {
          guidelinesUrl: `https://journals.aps.org/${slug}/authors`,
          submissionUrl: 'https://authors.aps.org/Submissions/',
          urlSource: 'publisher_pattern',
        };
      }

      // AIP Publishing
      if (host.includes('pubs.aip.org') && /\/aip\/([a-z0-9]+)/i.test(path)) {
        const slug = path.match(/\/aip\/([a-z0-9]+)/i)[1];
        return {
          guidelinesUrl: `https://pubs.aip.org/aip/${slug}/pages/preppapers`,
          submissionUrl: `https://${slug}.peerx-press.org/`,
          urlSource: 'publisher_pattern',
        };
      }
    }
  } catch {
    // Malformed homepageUrl
  }

  // Publisher-level fallback by publisher name
  if (pub.includes('ieee')) {
    return {
      guidelinesUrl: 'https://journals.ieeeauthorcenter.ieee.org/create-your-ieee-journal-article/',
      submissionUrl: 'https://ieee.submission.researchexchange.com/',
      urlSource: 'publisher_pattern',
    };
  }

  return {
    guidelinesUrl: homepageUrl || buildGuidelinesSearchUrl(name),
    urlSource: homepageUrl ? 'homepage_only' : 'search_fallback',
  };
}

export function buildGuidelinesSearchUrl(venueName) {
  const q = `"${String(venueName || '').trim()}" ("Guide for Authors" OR "Instructions for Authors" OR "Author Guidelines" OR "Call for Papers")`;
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

/**
 * Extracts explicit "Guide for Authors" and "Submit Manuscript" anchors from a journal homepage HTML.
 */
export function discoverLinksFromHomepageHtml(html, baseUrl) {
  const anchorRegex = /<a\b[^>]*href\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let guidelinesUrl = '';
  let submissionUrl = '';
  let match;

  while ((match = anchorRegex.exec(String(html || ''))) !== null) {
    const rawHref = decodeHtmlEntities(match[1] || match[2] || match[3] || '').trim();
    const label = stripHtmlTags(match[4] || '').trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;

    let resolved = '';
    try {
      resolved = new URL(rawHref, baseUrl).href;
    } catch {
      continue;
    }

    if (
      !guidelinesUrl
      && /(?:guide\s+for\s+authors|instructions?\s+for\s+authors|author\s+guidelines|submission\s+guidelines|information\s+for\s+authors|write\s+for\s+us|call\s+for\s+papers)/i.test(`${label} ${resolved}`)
    ) {
      guidelinesUrl = resolved;
    }

    if (
      !submissionUrl
      && /(?:submit\s+(?:your\s+)?(?:manuscript|paper|article)|submission\s+portal|manuscriptcentral\.com|editorialmanager\.com|researchexchange\.com|papercept\.net|susy\.mdpi\.com|openreview\.net)/i.test(`${label} ${resolved}`)
    ) {
      submissionUrl = resolved;
    }

    if (guidelinesUrl && submissionUrl) break;
  }

  return { guidelinesUrl, submissionUrl };
}

/**
 * Queries OpenAlex `/sources` for canonical journal metadata, homepage URL,
 * 2-year citation impact, h-index, OA status, and APC.
 */
export async function lookupOpenAlexVenue(query, options = {}) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  const isIssn = /^\d{4}-\d{3}[\dXx]$/.test(clean);
  const url = isIssn
    ? `${OPENALEX_SOURCES_API}?filter=issn:${encodeURIComponent(clean)}&per-page=5`
    : `${OPENALEX_SOURCES_API}?search=${encodeURIComponent(clean)}&per-page=${options.limit || 5}`;

  const res = await fetchJsonSafe(url, {
    headers: { Accept: 'application/json' },
    timeoutMs: 12000,
    fetchImpl: options.fetchImpl,
  });

  if (!res.ok || !Array.isArray(res.data?.results)) return [];

  return res.data.results.map((src) => {
    const homepageUrl = src.homepage_url || '';
    const publisher = src.host_organization_name || '';
    const issn = src.issn_l || (Array.isArray(src.issn) ? src.issn[0] : '') || '';
    const derived = derivePublisherGuidelinesUrl({
      homepageUrl,
      publisher,
      issn,
      name: src.display_name,
    });

    const impact = src.summary_stats?.['2yr_mean_citedness'];
    return {
      name: src.display_name,
      shortName: src.abbreviated_title || '',
      type: src.type === 'conference' ? 'conference' : 'journal',
      publisher,
      issn,
      homepageUrl,
      guidelinesUrl: derived.guidelinesUrl,
      submissionUrl: derived.submissionUrl || '',
      urlSource: derived.urlSource,
      openAccess: src.is_oa ? (src.apc_usd === 0 ? 'Diamond OA' : 'Gold OA') : 'Hybrid / Subscription',
      apcUsd: typeof src.apc_usd === 'number' ? src.apc_usd : null,
      impactMetric: typeof impact === 'number' ? Number(impact.toFixed(2)) : null,
      hIndex: src.summary_stats?.h_index ?? null,
      worksCount: src.works_count ?? null,
      openAlexId: src.id || '',
      verified: true,
    };
  });
}

/**
 * Fallback lookup via Crossref `/journals` when OpenAlex misses or times out.
 */
export async function lookupCrossrefVenue(query, options = {}) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  const isIssn = /^\d{4}-\d{3}[\dXx]$/.test(clean);
  const url = isIssn
    ? `${CROSSREF_JOURNALS_API}/${encodeURIComponent(clean)}`
    : `${CROSSREF_JOURNALS_API}?query=${encodeURIComponent(clean)}&rows=5`;

  const res = await fetchJsonSafe(url, {
    headers: { Accept: 'application/json' },
    timeoutMs: 12000,
    fetchImpl: options.fetchImpl,
  });

  if (!res.ok || !res.data?.message) return [];

  const rawItems = isIssn ? [res.data.message] : (res.data.message.items || []);
  return rawItems.filter(Boolean).map((item) => {
    const issn = Array.isArray(item.ISSN) ? item.ISSN[0] : '';
    const derived = derivePublisherGuidelinesUrl({
      publisher: item.publisher || '',
      issn,
      name: item.title || '',
    });
    return {
      name: item.title || clean,
      shortName: '',
      type: 'journal',
      publisher: item.publisher || '',
      issn,
      homepageUrl: '',
      guidelinesUrl: derived.guidelinesUrl,
      submissionUrl: derived.submissionUrl || '',
      urlSource: derived.urlSource,
      openAccess: '',
      apcUsd: null,
      impactMetric: null,
      verified: true,
    };
  });
}

/**
 * Full 3-layer venue & guidelines resolver for a single venue name/object.
 * Combines curated directory + live OpenAlex/Crossref verification + homepage probe.
 */
export async function resolveVenueGuidelines(venueInput, options = {}) {
  const name = typeof venueInput === 'string' ? venueInput : (venueInput?.name || '');
  const issn = typeof venueInput === 'object' ? (venueInput?.issn || '') : '';
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  // Layer 1: Curated verified directory
  const curated = findVerifiedVenue(name, issn);

  // Layer 2: Live OpenAlex metadata enrichment (gives live 2yr citation impact & APC!)
  let liveMeta = null;
  if (!options.offlineOnly) {
    try {
      const oaResults = await lookupOpenAlexVenue(issn || curated?.issn || name, {
        limit: 3,
        fetchImpl,
      });
      liveMeta = pickBestLiveMatch(oaResults, curated?.name || name, issn || curated?.issn);
    } catch {
      // Non-fatal: continue with Crossref or curated directory
    }

    if (!liveMeta && !curated) {
      try {
        const crResults = await lookupCrossrefVenue(issn || name, { fetchImpl });
        liveMeta = pickBestLiveMatch(crResults, name, issn);
      } catch {
        // Non-fatal
      }
    }
  }

  if (curated) {
    return {
      ...curated,
      issn: curated.issn || liveMeta?.issn || '',
      impactMetric: liveMeta?.impactMetric ?? null,
      hIndex: liveMeta?.hIndex ?? null,
      apcUsd: liveMeta?.apcUsd ?? null,
      urlSource: 'verified_directory',
      verified: true,
      searchFallbackUrl: buildGuidelinesSearchUrl(curated.name),
    };
  }

  if (liveMeta) {
    let { guidelinesUrl, submissionUrl, urlSource } = liveMeta;

    // Optional Layer 3: If we only have homepageUrl, try discovering the exact Author Guidelines link
    if (options.probeHomepage && liveMeta.homepageUrl && urlSource === 'homepage_only') {
      try {
        const page = await fetchTextSafe(liveMeta.homepageUrl, { fetchImpl, timeoutMs: 8000 });
        if (page.ok && !page.barrier) {
          const found = discoverLinksFromHomepageHtml(page.text, page.url || liveMeta.homepageUrl);
          if (found.guidelinesUrl) {
            guidelinesUrl = found.guidelinesUrl;
            urlSource = 'homepage_extracted';
          }
          if (found.submissionUrl && !submissionUrl) {
            submissionUrl = found.submissionUrl;
          }
        }
      } catch {
        // Keep homepage fallback
      }
    }

    return {
      ...liveMeta,
      guidelinesUrl: guidelinesUrl || buildGuidelinesSearchUrl(liveMeta.name),
      submissionUrl: submissionUrl || liveMeta.homepageUrl || '',
      urlSource,
      verified: true,
      searchFallbackUrl: buildGuidelinesSearchUrl(liveMeta.name),
    };
  }

  // Fallback when venue is niche/new (e.g., new workshop or conference not in OpenAlex)
  const fallback = derivePublisherGuidelinesUrl({
    homepageUrl: typeof venueInput === 'object' ? venueInput.homepageUrl : '',
    publisher: typeof venueInput === 'object' ? venueInput.publisher : '',
    issn,
    name,
  });

  return {
    name,
    shortName: typeof venueInput === 'object' ? (venueInput.shortName || '') : '',
    type: typeof venueInput === 'object' ? (venueInput.type || 'journal') : 'journal',
    publisher: typeof venueInput === 'object' ? (venueInput.publisher || '') : '',
    issn,
    homepageUrl: typeof venueInput === 'object' ? (venueInput.homepageUrl || '') : '',
    guidelinesUrl: fallback.guidelinesUrl || buildGuidelinesSearchUrl(name),
    submissionUrl: fallback.submissionUrl || '',
    urlSource: fallback.urlSource || 'search_fallback',
    openAccess: typeof venueInput === 'object' ? (venueInput.openAccess || '') : '',
    impactMetric: null,
    apcUsd: null,
    verified: false,
    searchFallbackUrl: buildGuidelinesSearchUrl(name),
  };
}

function pickBestLiveMatch(results, targetName, targetIssn = '') {
  if (!Array.isArray(results) || !results.length) return null;
  const cleanIssn = String(targetIssn || '').replace(/[^0-9xX]/g, '').toUpperCase();
  if (cleanIssn.length === 8) {
    const byIssn = results.find(
      (r) => r.issn && r.issn.replace(/[^0-9xX]/g, '').toUpperCase() === cleanIssn
    );
    if (byIssn) return byIssn;
  }

  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const target = norm(targetName);
  const exact = results.find((r) => norm(r.name) === target);
  if (exact) return exact;

  // Require reasonable lexical overlap so OpenAlex search noise isn't mismatched
  const targetTokens = new Set(target.split(' ').filter((w) => w.length > 2));
  let best = null;
  let bestScore = 0;

  for (const r of results) {
    const tokens = norm(r.name).split(' ').filter((w) => w.length > 2);
    if (!tokens.length) continue;
    const overlap = tokens.filter((w) => targetTokens.has(w)).length;
    const score = overlap / Math.max(targetTokens.size, tokens.length);
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }

  return bestScore >= 0.45 ? best : null;
}

/**
 * Fetches an official Author Guidelines URL (or uses pasted text) and calls the user's
 * configured LLM to produce a crisp, actionable submission checklist.
 */
export async function extractSubmissionChecklistWithAi({
  venueName,
  guidelinesUrl,
  rawGuidelinesText = '',
  profile,
  apiKey,
  lang = 'zh-CN',
  fetchImpl = globalThis.fetch,
}) {
  let pageText = String(rawGuidelinesText || '').trim();
  let fetchedFromUrl = false;

  if (!pageText && guidelinesUrl) {
    try {
      const res = await fetchTextSafe(guidelinesUrl, { fetchImpl, timeoutMs: 18000 });
      if (res.ok && !res.barrier) {
        const stripped = stripHtmlTags(res.text);
        if (stripped.length >= 200) {
          pageText = stripped.slice(0, 18000);
          fetchedFromUrl = true;
        }
      }
    } catch {
      // Will fall back to LLM knowledge with explicit note
    }
  }

  const isZh = lang.startsWith('zh');
  const systemPrompt = isZh
    ? '你是严谨的学术期刊投稿编辑助手。请仅输出合法的 JSON 对象，不要输出额外解释文字。'
    : 'You are a meticulous academic editorial assistant. Return ONLY a valid JSON object with no extra commentary.';

  const sourceBlock = pageText
    ? `Official Author Guidelines page excerpt (${guidelinesUrl}):\n"""\n${pageText}\n"""`
    : `Could not fetch the live page directly (${guidelinesUrl || 'N/A'}). Provide known standard author guidelines for "${venueName}" and clearly note items that should be double-checked on the official page.`;

  const userPrompt = `Extract a structured submission checklist for "${venueName}".
Language for all string values: ${isZh ? 'Simplified Chinese (简体中文)' : 'English'}.

${sourceBlock}

Return JSON with this exact schema:
{
  "venueName": "${venueName}",
  "sourceMode": "${fetchedFromUrl ? 'live_page' : (rawGuidelinesText ? 'pasted_text' : 'llm_knowledge')}",
  "pageAndWordLimits": "string",
  "formatAndTemplate": "string",
  "reviewModel": "string (e.g., Single-blind / Double-blind / Open peer review)",
  "requiredMaterials": ["string"],
  "figuresAndReferences": "string",
  "apcAndOpenAccess": "string",
  "deskRejectWarnings": ["string"]
}`;

  const result = await callLlmChat({
    profile,
    apiKey,
    systemPrompt,
    userPrompt,
    expectJson: true,
    maxTokens: 1600,
    fetchImpl,
  });

  return {
    ...result.json,
    guidelinesUrl,
    fetchedFromUrl,
    model: result.model,
    extractedAt: Date.now(),
  };
}
