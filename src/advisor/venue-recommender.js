/**
 * Paper Accept — AI-Powered Journal & Conference Recommendation Engine.
 * Prompts the user's configured LLM API and automatically enriches every
 * recommendation with verified metadata, OpenAlex metrics, and direct
 * Author Guidelines + Submission Portal URLs.
 */

import { callLlmChat } from './llm-gateway.js';
import { resolveVenueGuidelines } from './guidelines-resolver.js';

export function buildVenueRecommendationPrompts(input, lang = 'zh-CN') {
  const isZh = lang.startsWith('zh');
  const count = Math.min(10, Math.max(3, Number(input.count) || 5));

  const systemPrompt = isZh
    ? [
        '你是一位资深国际学术期刊副主编与顶会领域主席（Area Chair），精通各学科 SCI/SSCI/EI 期刊与 CCF 会议的收稿范围、审稿偏好与录用标准。',
        '你的任务是根据作者提供的论文信息与投稿要求，推荐真实存在、权威、高度契合的目标期刊或学术会议。',
        '严禁编造不存在的期刊或会议；尽量提供准确的英文全称、常见简称、出版社和标准 ISSN（如果不确定 ISSN 可留空字符串）。',
        '请按冲刺推荐(reach)、精准匹配(target)、稳妥保底(safe)三个梯度合理分布。',
        '必须严格输出合法 JSON 对象，所有说明字段使用简体中文，期刊/会议英文全称保持官方英文名称。',
      ].join('\n')
    : [
        'You are a senior Associate Editor and Area Chair familiar with peer-reviewed journals (SCI/SSCI/EI) and top conferences across disciplines.',
        'Recommend only real, well-established venues that genuinely fit the submitted manuscript and author constraints.',
        'Never fabricate venues; provide official full English venue names, standard abbreviations, publishers, and ISSNs (leave ISSN empty if unsure).',
        'Distribute recommendations thoughtfully across reach, target, and safe tiers.',
        'Respond strictly with a single valid JSON object.',
      ].join('\n');

  const userPrompt = [
    `Please recommend ${count} academic venues for the following manuscript:`,
    '',
    `- Title: ${input.title}`,
    `- Abstract: ${input.abstract}`,
    input.keywords ? `- Keywords: ${input.keywords}` : null,
    input.field ? `- Discipline / Field: ${input.field}` : null,
    input.articleType ? `- Article Type: ${input.articleType}` : null,
    `- Target Venue Type: ${input.venueType || 'both'} (journal / conference / both)`,
    input.tierPreference ? `- Indexing / Tier Preference: ${input.tierPreference}` : null,
    input.openAccessPreference ? `- Open Access Preference: ${input.openAccessPreference}` : null,
    input.extraNotes ? `- Additional Author Constraints: ${input.extraNotes}` : null,
    '',
    'Return ONLY a valid JSON object matching this exact schema:',
    '{',
    '  "strategySummary": "2-3 sentence overall submission strategy tailored to this paper",',
    '  "paperStrengths": ["key strength 1", "key strength 2"],',
    '  "recommendations": [',
    '    {',
    '      "name": "Official Full English Venue Name",',
    '      "shortName": "Common Acronym (e.g. IEEE TPAMI, CVPR)",',
    '      "type": "journal or conference",',
    '      "fitTier": "reach or target or safe",',
    '      "matchScore": 88,',
    '      "publisher": "Publisher Name (e.g. IEEE, Elsevier, Springer Nature, ACM)",',
    '      "issn": "XXXX-XXXX or empty string",',
    '      "indexing": "e.g. SCI Q1 / CCF-A / EI",',
    '      "openAccess": "Hybrid / Gold OA / Diamond OA / Proceedings",',
    '      "reviewCycle": "Typical review turnaround e.g. 2-4 months",',
    '      "reason": "Specific explanation of why this paper matches the venue scope and recent papers",',
    '      "risks": "Main reviewer objections or desk-reject risks to watch out for",',
    '      "advice": "Concrete pre-submission improvement or framing tip",',
    '      "homepageUrl": "Official homepage URL if known, otherwise empty string"',
    '    }',
    '  ]',
    '}',
  ]
    .filter((line) => line !== null)
    .join('\n');

  return { systemPrompt, userPrompt };
}

/**
 * Runs the full AI recommendation + live metadata & guidelines URL verification flow.
 */
export async function recommendVenuesWithAi({
  input,
  profile,
  apiKey,
  lang = 'zh-CN',
  verifyLive = true,
  fetchImpl = globalThis.fetch,
}) {
  if (!input?.title?.trim() || !input?.abstract?.trim()) {
    throw new Error('Both paper title and abstract are required for AI recommendations.');
  }

  const { systemPrompt, userPrompt } = buildVenueRecommendationPrompts(input, lang);

  const llmResult = await callLlmChat({
    profile,
    apiKey,
    systemPrompt,
    userPrompt,
    expectJson: true,
    maxTokens: 3600,
    fetchImpl,
  });

  const payload = llmResult.json || {};
  const rawList = Array.isArray(payload.recommendations)
    ? payload.recommendations
    : Array.isArray(payload.venues)
      ? payload.venues
      : [];

  if (!rawList.length) {
    throw new Error('The model did not return any venue recommendations. Please try again or switch model.');
  }

  // Enrich every recommended venue with verified directory + OpenAlex + direct Author Guidelines URL
  const enriched = await Promise.all(
    rawList.map(async (item) => {
      const resolved = await resolveVenueGuidelines(item, {
        offlineOnly: !verifyLive,
        probeHomepage: false,
        fetchImpl,
      });

      const score = Math.min(100, Math.max(1, Math.round(Number(item.matchScore) || 75)));
      const fitTier = ['reach', 'target', 'safe'].includes(String(item.fitTier || '').toLowerCase())
        ? String(item.fitTier).toLowerCase()
        : (score >= 88 ? 'target' : score >= 78 ? 'reach' : 'safe');

      return {
        name: resolved.name || item.name,
        shortName: item.shortName || resolved.shortName || '',
        type: item.type || resolved.type || 'journal',
        fitTier,
        matchScore: score,
        publisher: resolved.publisher || item.publisher || '',
        issn: resolved.issn || item.issn || '',
        indexing: item.indexing || resolved.indexing || '',
        openAccess: resolved.openAccess || item.openAccess || '',
        apcUsd: resolved.apcUsd ?? null,
        impactMetric: resolved.impactMetric ?? null,
        hIndex: resolved.hIndex ?? null,
        reviewCycle: item.reviewCycle || resolved.reviewCycle || '',
        templateHint: resolved.templateHint || '',
        reason: String(item.reason || '').trim(),
        risks: String(item.risks || '').trim(),
        advice: String(item.advice || '').trim(),
        homepageUrl: resolved.homepageUrl || item.homepageUrl || '',
        guidelinesUrl: resolved.guidelinesUrl,
        submissionUrl: resolved.submissionUrl || '',
        searchFallbackUrl: resolved.searchFallbackUrl,
        urlSource: resolved.urlSource,
        verified: Boolean(resolved.verified),
      };
    })
  );

  // Sort by matchScore descending within recommendations
  enriched.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));

  return {
    input: {
      title: input.title.trim(),
      abstract: input.abstract.trim(),
      keywords: input.keywords || '',
      field: input.field || '',
      venueType: input.venueType || 'both',
      tierPreference: input.tierPreference || '',
      openAccessPreference: input.openAccessPreference || '',
    },
    model: llmResult.model,
    provider: profile.name || profile.provider,
    latencyMs: llmResult.latencyMs,
    strategySummary: String(payload.strategySummary || '').trim(),
    paperStrengths: Array.isArray(payload.paperStrengths) ? payload.paperStrengths : [],
    recommendations: enriched,
    createdAt: Date.now(),
  };
}
