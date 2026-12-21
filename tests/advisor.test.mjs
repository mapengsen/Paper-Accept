import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractStructuredJson,
  normalizeAnthropicEndpoint,
  normalizeOpenAiEndpoint,
} from '../src/advisor/llm-gateway.js';
import { findVerifiedVenue, searchVenueDirectory } from '../src/advisor/venue-directory.js';
import {
  derivePublisherGuidelinesUrl,
  discoverLinksFromHomepageHtml,
} from '../src/advisor/guidelines-resolver.js';
import { recommendVenuesWithAi } from '../src/advisor/venue-recommender.js';

describe('AI Venue Recommender & Submission Guidelines Finder', () => {
  it('normalizes LLM endpoints and parses fenced or <think>-wrapped JSON', () => {
    assert.equal(
      normalizeOpenAiEndpoint('https://api.deepseek.com/v1/'),
      'https://api.deepseek.com/v1/chat/completions'
    );
    assert.equal(
      normalizeAnthropicEndpoint('https://api.anthropic.com/v1'),
      'https://api.anthropic.com/v1/messages'
    );

    const parsed = extractStructuredJson(
      '<think>Evaluating scope...</think>\n```json\n{"strategySummary":"Submit to PR","recommendations":[{"name":"Pattern Recognition",}]}\n```'
    );
    assert.equal(parsed.strategySummary, 'Submit to PR');
    assert.equal(parsed.recommendations[0].name, 'Pattern Recognition');
  });

  it('finds verified venues and synthesizes official publisher Author Guidelines URLs', () => {
    const tpami = findVerifiedVenue('TPAMI');
    assert.ok(tpami);
    assert.match(tpami.guidelinesUrl, /computer\.org/);
    assert.match(tpami.submissionUrl, /manuscriptcentral\.com/);

    const csVenues = searchVenueDirectory('vision', { category: 'cs_ai' });
    assert.ok(csVenues.length >= 2);

    const elsevier = derivePublisherGuidelinesUrl({
      homepageUrl: 'https://www.sciencedirect.com/journal/renewable-energy',
      publisher: 'Elsevier',
      name: 'Renewable Energy',
    });
    assert.equal(
      elsevier.guidelinesUrl,
      'https://www.sciencedirect.com/journal/renewable-energy/publish/guide-for-authors'
    );

    const springer = derivePublisherGuidelinesUrl({
      homepageUrl: 'https://link.springer.com/journal/10994',
      publisher: 'Springer Nature',
      name: 'Machine Learning',
    });
    assert.equal(springer.guidelinesUrl, 'https://link.springer.com/journal/10994/submission-guidelines');
    assert.equal(springer.submissionUrl, 'https://submission.springernature.com/new-submission/10994/3');

    const mdpi = derivePublisherGuidelinesUrl({
      homepageUrl: 'https://www.mdpi.com/journal/molecules',
      publisher: 'MDPI',
      name: 'Molecules',
    });
    assert.equal(mdpi.guidelinesUrl, 'https://www.mdpi.com/journal/molecules/instructions');

    const links = discoverLinksFromHomepageHtml(
      '<nav><a href="/authors/guide-for-authors">Guide for Authors</a><a href="https://mc.manuscriptcentral.com/demo">Submit your manuscript</a></nav>',
      'https://journal.example.org/'
    );
    assert.equal(links.guidelinesUrl, 'https://journal.example.org/authors/guide-for-authors');
    assert.equal(links.submissionUrl, 'https://mc.manuscriptcentral.com/demo');
  });

  it('runs end-to-end AI recommendation with OpenAlex verification and direct guidelines URLs', async () => {
    const fakeFetch = async (url) => {
      if (String(url).includes('/chat/completions')) {
        return new Response(
          JSON.stringify({
            model: 'deepseek-chat',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    strategySummary: 'Strong fit for computer vision & pattern recognition journals.',
                    paperStrengths: ['Novel architecture', 'Comprehensive benchmarks'],
                    recommendations: [
                      {
                        name: 'Pattern Recognition',
                        shortName: 'PR',
                        type: 'journal',
                        fitTier: 'target',
                        matchScore: 91,
                        publisher: 'Elsevier',
                        issn: '0031-3203',
                        indexing: 'SCI Q1',
                        reason: 'Matches methodological vision contributions.',
                        risks: 'Needs strong ablation studies.',
                        advice: 'Include runtime comparison table.',
                      },
                      {
                        name: 'Machine Learning',
                        shortName: 'MLJ',
                        type: 'journal',
                        fitTier: 'safe',
                        matchScore: 84,
                        publisher: 'Springer',
                        issn: '0885-6125',
                        indexing: 'SCI Q2',
                        reason: 'Solid match for learning theory and empirical results.',
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (String(url).includes('api.openalex.org/sources')) {
        const isMlj = String(url).includes('0885-6125');
        return new Response(
          JSON.stringify({
            results: [
              isMlj
                ? {
                    display_name: 'Machine Learning',
                    issn_l: '0885-6125',
                    host_organization_name: 'Springer Nature',
                    homepage_url: 'https://link.springer.com/journal/10994',
                    is_oa: false,
                    summary_stats: { '2yr_mean_citedness': 6.4, h_index: 210 },
                  }
                : {
                    display_name: 'Pattern Recognition',
                    issn_l: '0031-3203',
                    host_organization_name: 'Elsevier',
                    homepage_url: 'https://www.sciencedirect.com/journal/pattern-recognition',
                    is_oa: false,
                    summary_stats: { '2yr_mean_citedness': 8.2, h_index: 260 },
                  },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const result = await recommendVenuesWithAi({
      input: {
        title: 'Self-Supervised Graph Vision',
        abstract: 'We propose a self-supervised visual representation learning method.',
      },
      profile: {
        name: 'DeepSeek',
        protocol: 'openai',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
      },
      apiKey: 'sk-mock-key',
      fetchImpl: fakeFetch,
    });

    assert.equal(result.recommendations.length, 2);
    const pr = result.recommendations[0];
    assert.equal(pr.name, 'Pattern Recognition');
    assert.equal(pr.verified, true);
    assert.equal(pr.impactMetric, 8.2);
    assert.equal(
      pr.guidelinesUrl,
      'https://www.sciencedirect.com/journal/pattern-recognition/publish/guide-for-authors'
    );

    const mlj = result.recommendations[1];
    assert.equal(mlj.guidelinesUrl, 'https://link.springer.com/journal/10994/submission-guidelines');
    assert.equal(mlj.submissionUrl, 'https://submission.springernature.com/new-submission/10994/3');
  });
});
