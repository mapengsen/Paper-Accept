import { it } from 'node:test';
import assert from 'node:assert/strict';
import { parsePreprint, parseAuthorTables, PREPRINT_SITES } from '../src/connectors/preprints.js';
import { runAccountConnector, runDirectTrackerConnector, detectPortalFromUrl } from '../src/connectors/registry.js';
import { missingJournalSites } from '../src/connectors/journal-sites.js';
import { PaperRepository } from '../src/core/paper-repository.js';
import { syncSingleAccount, syncSingleDirectTracker } from '../src/runtime/sync-orchestrator.js';

const arxiv = parsePreprint('arXiv:2401.12345');
const doi = '10.1101/2024.01.02.123456';
const paper = (version) => ({ doi, title: 'Sample title ' + version, version, date: '2024-01-0' + version });
const bio = parsePreprint(doi);
const response = (collection) => async () => new Response(JSON.stringify({ collection }));

it('normalizes public identifiers, HTML, PDF, DOI links and version suffixes', () => {
  assert.equal(arxiv.token, '2401.12345');
  for (const url of ['https://arxiv.org/pdf/2401.12345v2.pdf?key=ignored', 'https://arxiv.org/html/2401.12345v2',
    'https://doi.org/10.48550/arXiv.2401.12345', 'https://arxiv.org/abs/2401.12345#v1']) {
    assert.deepEqual(parsePreprint(url), arxiv);
  }
  assert.equal(parsePreprint('hep-th/9901001v5').token, 'hep-th/9901001');
  assert.deepEqual(parsePreprint('https://www.biorxiv.org/content/' + doi + 'v2.full.pdf'), bio);
  assert.deepEqual(parsePreprint('https://doi.org/' + doi), bio);
  assert.equal(parsePreprint('10.64898/2026.01.10.123456').kind, 'biorxiv');
  for (const bad of ['https://arxiv.org.fake.com/abs/2401.12345', 'https://arxiv.org/user/',
    'https://www.biorxiv.org/content/2401.12345', '10.1101/../../', '2401.12345?v=1', 'http://127.0.0.1/abs/2401.12345']) {
    assert.equal(parsePreprint(bad), null);
  }
});

it('reads real arXiv history markup and omits credentials on public fetches', async () => {
  const rows = await runDirectTrackerConnector(arxiv, { fetchImpl: async (url, init) => {
    assert.equal(url, 'https://arxiv.org/abs/2401.12345');
    assert.equal(init.credentials, 'omit');
    return new Response('<meta name="citation_title" content="A &amp; B" /><div class="submission-history">' +
      '<strong><a href="/abs/2401.12345v1">[v1]</a></strong> Sat, 6 Jan 2024 17:20:33 UTC<br>' +
      '<strong>[v2]</strong> Mon, 12 Feb 2024 13:15:12 UTC</div>');
  } });
  assert.equal(rows[0].title, 'A & B');
  assert.equal(rows[0].rawStatus, 'arXiv v2');
  assert.deepEqual(rows[0].portalHistory.map((v) => v.date), ['2024-01-06', '2024-02-12']);
  await assert.rejects(runDirectTrackerConnector(arxiv, { fetchImpl: async () => new Response('<title>Log in</title>') }));
});

it('deduplicates bioRxiv links, records ordered revisions and preserves newer data on partial or stale responses', async () => {
  const repo = new PaperRepository();
  const tr = await repo.upsertDirectTracker(bio);
  assert.equal((await repo.upsertDirectTracker(parsePreprint(doi + 'v3'))).id, tr.id);
  const sync = (data) => syncSingleDirectTracker(tr, { repo, fetchImpl: response(data) });
  assert.equal((await sync([paper(1)])).ok, true);
  assert.equal((await sync([paper(2), paper(1), { ...paper(3), doi: 'other' }])).changes, 1);
  assert.equal((await sync([paper(2), paper(1)])).changes, 0);
  await sync([paper(1)]);
  assert.equal((await sync([])).ok, false);
  const listed = parseAuthorTables('biorxiv', [[['DOI', 'Title'], [doi, 'Older title']]]);
  await repo.mergeObservedManuscripts('biorxiv', listed);
  const records = await repo.getManuscripts();
  assert.equal(records.length, 1);
  assert.equal(records[0].title, 'Sample title 2');
  assert.equal(records[0].rawStatus, 'bioRxiv v2');
  assert.equal(records[0].portalHistory.length, 2);
  assert.equal(records[0].history.length, 2);
});

it('uses the active arXiv session for Article Submissions without treating actions or expiry as status', async () => {
  const rows = await runAccountConnector({ portalId: 'arxiv', siteUrl: 'https://invalid.example/' }, {
    fetchImpl: async (url, init) => {
      assert.equal(url, PREPRINT_SITES.arxiv.dashboard);
      assert.equal(init.credentials, 'include');
      return new Response('<table><tr><th>Identifier</th><th>Type</th><th>Title</th><th>Status</th><th>Actions</th><th>Expires</th></tr>' +
        '<tr><td>submit/123456</td><td>New</td><td>Test article</td><td>on hold</td><td>Delete</td><td>1 Jan 2025</td></tr></table>');
    },
  });
  assert.equal(rows[0].rawStatus, 'on hold');
  assert.equal(rows[0].manuscriptId, 'submit/123456');
  assert.equal(rows[0].statusDate, null);
  assert.equal(detectPortalFromUrl(arxiv.sourceUrl), null);
  assert.equal(missingJournalSites([]).filter((s) => PREPRINT_SITES[s.portalId]).length, 2);
});

it('reads bioRxiv author tables including detail pages, without storing session links', async () => {
  const calls = [];
  const records = await runAccountConnector({ portalId: 'biorxiv' }, { fetchImpl: async (url) => {
    calls.push(url);
    if (calls.length === 1) return new Response('<a href="https://other.example/">Author Area</a><a href="/cgi/author?session=private">Author Area</a>');
    return new Response('<table><tr><td>Manuscript #:</td><td>BIORXIV-2025-01</td></tr>' +
      '<tr><td>Title</td><td>Sample preprint</td></tr><tr><td>Current Status</td><td>Screening</td></tr></table>');
  } });
  assert.equal(calls[1], 'https://submit.biorxiv.org/cgi/author?session=private');
  assert.equal(records[0].rawStatus, 'Screening');
  assert.doesNotMatch(JSON.stringify(records), /session/);
  assert.deepEqual(parseAuthorTables('biorxiv', [[['Title','Status'],['How did we do?','Submitted']]]), []);
});

it('never creates a login window when a preprint account needs a new session', async (t) => {
  let opened = false;
  globalThis.chrome = { tabs: { query: async () => [] }, windows: { create() { opened = true; } } };
  t.after(() => { delete globalThis.chrome; });
  const repo = new PaperRepository();
  const account = await repo.upsertPortalAccount({ portalId: 'arxiv', siteUrl: PREPRINT_SITES.arxiv.dashboard });
  const result = await syncSingleAccount(account, { repo, fetchImpl: async () => new Response('<input type="password">') });
  assert.equal(result.count, 0);
  assert.match(result.notice, /signed-in/);
  assert.equal(opened, false);
});
