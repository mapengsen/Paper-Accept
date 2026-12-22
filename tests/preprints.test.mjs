import { it } from 'node:test';
import assert from 'node:assert/strict';
import { parseBioRxiv, parseAuthorTables, PREPRINT_SITES } from '../src/connectors/preprints.js';
import { runAccountConnector, runDirectTrackerConnector, detectPortalFromUrl } from '../src/connectors/registry.js';
import { missingJournalSites } from '../src/connectors/journal-sites.js';
import { PaperRepository } from '../src/core/paper-repository.js';
import { syncSingleAccount, syncSingleDirectTracker } from '../src/runtime/sync-orchestrator.js';

const doi = '10.1101/2024.01.02.123456';
const paper = (version) => ({ doi, title: 'Sample title ' + version, version, date: '2024-01-0' + version });
const bio = parseBioRxiv(doi);
const response = (collection) => async () => new Response(JSON.stringify({ collection }));

it('normalizes public identifiers, HTML, PDF, DOI links and version suffixes', () => {
  assert.deepEqual(parseBioRxiv('https://www.biorxiv.org/content/' + doi + 'v2.full.pdf'), bio);
  assert.deepEqual(parseBioRxiv('https://doi.org/' + doi), bio);
  assert.equal(parseBioRxiv('10.64898/2026.01.10.123456').kind, 'biorxiv');
  for (const bad of ['https://arxiv.org.fake.com/abs/2401.12345', 'https://arxiv.org/user/',
    'https://www.biorxiv.org/content/2401.12345', '10.1101/../../', '2401.12345?v=1', 'http://127.0.0.1/abs/2401.12345']) {
    assert.equal(parseBioRxiv(bad), null);
  }
});

it('rejects all public arXiv trackers and reads only dashboard entries', async () => {
  for (const value of ['arXiv:2401.12345', 'https://arxiv.org/abs/2401.12345', 'hep-th/9901001v5',
    'https://arxiv.org/pdf/2401.12345v2.pdf', 'https://doi.org/10.48550/arXiv.2401.12345']) {
    assert.equal(parseBioRxiv(value), null);
  }
  let fetched = false;
  await assert.rejects(runDirectTrackerConnector({ kind: 'arxiv', token: '2401.12345' }, {
    fetchImpl: async () => { fetched = true; },
  }), /account-only/);
  assert.equal(fetched, false);
  const rows = parseAuthorTables('arxiv', [[['Identifier','Title','Actions'],['arXiv:2401.12345v2','Owned article','Replace']]]);
  assert.equal(rows[0].rawStatus, 'arXiv v2');
  assert.equal(rows[0].manuscriptId, '2401.12345');
  assert.equal(detectPortalFromUrl('https://arxiv.org/user/other'), null);
});

it('deduplicates bioRxiv links, records ordered revisions and preserves newer data on partial or stale responses', async () => {
  const repo = new PaperRepository();
  const tr = await repo.upsertDirectTracker(bio);
  assert.equal((await repo.upsertDirectTracker(parseBioRxiv(doi + 'v3'))).id, tr.id);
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
  assert.equal(rows[0].stage, 'on_hold');
  assert.equal(rows[0].detailUrl, PREPRINT_SITES.arxiv.dashboard);
  assert.equal(rows[0].statusDate, null);
  assert.equal(detectPortalFromUrl('https://arxiv.org/abs/2401.12345'), null);
  assert.equal(missingJournalSites([]).filter((s) => PREPRINT_SITES[s.portalId]).length, 2);
});

it('keeps seven-digit arXiv submissions private, including numbers resembling an old archive ID', () => {
  const rows = parseAuthorTables('arxiv', [[['Identifier', 'Title', 'Status'],
    ['submit/8123456', 'Paper A', 'on hold'],
    ['submit/9901001', 'Paper B', 'Submitted'],
    ['submit/9901002', 'Paper C', 'Processing'],
    ['submit/9901003', 'Paper D', 'Incomplete'],
    ['submit/9901004', 'Paper E', ''],
    ['submit/9901005v1', 'Invalid ID', ''],
    ['hep-th/9901001v3', 'Legacy', ''],
    ['arXiv:2401.12345', 'Public', ''],
  ]]);
  assert.deepEqual(rows.map(r => r.stage), ['on_hold', 'queued', 'processing', 'draft', 'preprint', 'preprint']);
  assert.ok(rows.slice(0, 4).every(r => r.detailUrl === PREPRINT_SITES.arxiv.dashboard));
  assert.equal(rows[4].detailUrl, 'https://arxiv.org/abs/hep-th/9901001');
  assert.equal(rows[4].rawStatus, 'arXiv v3');
  assert.equal(rows[5].detailUrl, 'https://arxiv.org/abs/2401.12345');
});

it('repairs stored arXiv stages, links and timelines silently, even before the next sync', async () => {
  const repo = new PaperRepository();
  const id = 'submit/9901001';
  const table = (status) => parseAuthorTables('arxiv', [[['Identifier','Title','Status'], [id,'Example',status]]]);
  const [entry] = table('on hold');
  await repo.mergeObservedManuscripts('arxiv', [entry]);
  const [saved] = await repo.getManuscripts();
  const legacy = { ...saved, stage: 'preprint', detailUrl: 'https://arxiv.org/abs/' + id, notes: 'Keep me',
    history: [{ ...saved.history[0], rawStatus: 'submitted', stage: 'preprint' },
      { ...saved.history[0], stage: 'preprint' }] };
  await repo.saveManuscripts([legacy]);
  const [fixed] = await repo.getManuscripts();
  assert.equal(fixed.detailUrl, PREPRINT_SITES.arxiv.dashboard);
  assert.equal(fixed.stage, 'on_hold');
  assert.equal(fixed.notes, 'Keep me');
  assert.equal(fixed.lastChangedAt, saved.lastChangedAt);
  assert.deepEqual(fixed.history.map(e => e.stage), ['queued', 'on_hold']);
  assert.doesNotMatch(JSON.stringify(await repo.exportSnapshot()), /abs\/submit/);
  assert.deepEqual((await repo.mergeObservedManuscripts('arxiv', table('on hold'))).changeEvents, []);
  assert.deepEqual(await repo.getUnreadChanges(), []);
  assert.equal((await repo.getManuscripts())[0].history.length, 2);
  const { changeEvents } = await repo.mergeObservedManuscripts('arxiv', table('submitted'));
  assert.equal(changeEvents.length, 1);
  assert.equal(changeEvents[0].fromStage, 'on_hold');
  assert.equal(changeEvents[0].toStage, 'queued');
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
