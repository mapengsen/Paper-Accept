import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { parseMtsTables, parseMtsHtml, syncNatureMtsAccount } from '../src/connectors/nature-mts.js';
import { syncSingleAccount } from '../src/runtime/sync-orchestrator.js';
import { renderManuscriptsMarkdown } from '../src/core/archive-codec.js';
import { PaperRepository } from '../src/core/paper-repository.js';

const siteUrl = 'https://mts-nmeth.nature.com/';
const endpoint = siteUrl + 'cgi-bin/main.plex';
const label = 'View Manuscript # NMETH-A12345 18 days';
const list = '<h2>Live Manuscripts</h2>For manuscript status information, please visit the Researcher Home hub.'
  + '<a href="main.plex?view=ms&amp;session=private">View Manuscript #&nbsp;<b>NMETH-A12345</b> 18 days</a>';
const detail = '<table><tr><td>Manuscript #</td><td>NMETH-A12345</td></tr>'
  + '<tr><td>Manuscript Title:</td><td>Actual title</td></tr>'
  + '<tr><td>Current Status</td><td>With Editor</td></tr></table>';
const fields = [
  ['Manuscript #', 'NMETH-A12345'], ['Current Revision #', '2'], ['Submission Date', '3rd Dec 26'],
  ['Current Stage', 'Manuscript under consideration'], ['Title', 'Example paper title'], ['Author', 'private author'],
];
const stages = [
  ['Stage', 'Start Date'], ['Manuscript under consideration', '7th Dec 26'], ['Editor Assigned', '7th Dec 26'],
  ['Manuscript received', '3rd Dec 26'], ['Manuscript submitted', '3rd Dec 26'],
];
const asTable = (rows) => '<table>' + rows.map(([key, value]) =>
  '<tr><th>' + key + '</th><td>' + value + '</td></tr>').join('') + '</table>';
const authorPage = asTable(fields).replace('Current Stage', '<a href="?help">Current Stage</a>')
  + '<a href="main.plex?mail">Send Manuscript Correspondence</a><a href="?status=private">Check Status</a>';
const checked = asTable(fields) + asTable(stages);

it('reads Author Tasks → Live Manuscripts → View Manuscript → Check Status and the real stage dates', async () => {
  const requests = [];
  const pages = ['<a href="?live">Live Manuscripts (1)</a>', list, authorPage, checked];
  const rows = await syncNatureMtsAccount({ siteUrl }, { fetchImpl: async (url, init) => {
    requests.push(url);
    assert.equal(init.redirect, 'manual');
    assert.equal(init.method || 'GET', 'GET');
    return new Response(pages.shift());
  } });
  assert.deepEqual(requests, [endpoint, endpoint + '?live', endpoint + '?view=ms&session=private', endpoint + '?status=private']);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.title, 'Example paper title');
  assert.equal(row.rawStatus, 'Manuscript under consideration');
  assert.equal(row.stage, 'consideration');
  assert.equal(row.revisionRound, 2);
  assert.equal(row.submittedDate, '2026-12-03');
  assert.equal(row.statusDate, '2026-12-07');
  assert.equal(row.mtsDays, 18);
  assert.deepEqual(row.portalHistory, [
    { date: '2026-12-03', rawStatus: 'Manuscript submitted', stage: 'submitted' },
    { date: '2026-12-03', rawStatus: 'Manuscript received', stage: 'submitted' },
    { date: '2026-12-07', rawStatus: 'Editor Assigned', stage: 'editorial' },
    { date: '2026-12-07', rawStatus: 'Manuscript under consideration', stage: 'consideration' },
  ]);
  assert.ok(!JSON.stringify(rows).includes('private'));
  assert.deepEqual(parseMtsHtml(checked, endpoint)[0].portalHistory, row.portalHistory);
  const repo = new PaperRepository();
  await repo.mergeObservedManuscripts('nature_mts', parseMtsHtml(list, endpoint));
  await repo.mergeObservedManuscripts('nature_mts', rows);
  await repo.mergeObservedManuscripts('nature_mts', parseMtsHtml(list, endpoint));
  const [saved] = await repo.getManuscripts();
  assert.equal(saved.revisionRound, 2);
  assert.equal(saved.statusDate, row.statusDate);
  assert.deepEqual(saved.portalHistory, row.portalHistory);
  assert.equal(saved.history.length, 1);
  assert.deepEqual(await repo.getUnreadChanges(), []);
  assert.match(renderManuscriptsMarkdown([saved]), /2026-12-07.*Editor Assigned/);
});

it('ignores cross-origin status links, mismatched IDs and stale history for a different stage', async () => {
  for (const page of [checked.replace('A12345', 'A77777'), checked.replace('Manuscript under consideration', 'With Editor')]) {
    const result = await syncNatureMtsAccount({ siteUrl }, {
      fetchImpl: async (url) => new Response(url === endpoint ? authorPage : page),
    });
    assert.equal(result.length, 1);
    assert.equal(result[0].statusDate, null);
    assert.equal(result[0].portalHistory, undefined);
  }
  const calls = [];
  await syncNatureMtsAccount({ siteUrl }, { fetchImpl: async (url) => {
    calls.push(url);
    return new Response(authorPage.replace('?status=private', 'https://mts-ncomms.nature.com/cgi-bin/main.plex?other'));
  } });
  assert.deepEqual(calls, [endpoint]);
});

it('prefers the matching status tab to an incomplete list, repairing old dates without fake changes', async (t) => {
  const repo = new PaperRepository();
  const rows = parseMtsHtml(authorPage, endpoint);
  await repo.mergeObservedManuscripts('nature_mts', [{ ...rows[0], stage: 'review', statusDate: '2026-12-21' }]);
  const account = await repo.upsertPortalAccount({ siteUrl, portalId: 'nature_mts', hasSecret: true, authMode: 'credentials' });
  globalThis.chrome = {
    tabs: {
      query: async () => [1, 2].map((id) => ({ id, url: endpoint + '?tab=' + id })),
      sendMessage: async (id) => ({ ok: true, portalId: 'nature_mts', url: siteUrl,
        manuscripts: parseMtsHtml(id === 1 ? list : checked, endpoint) }),
    },
  };
  t.after(() => { delete globalThis.chrome; });
  const res = await syncSingleAccount(account, { repo, fetchImpl: async (url) =>
    new Response(url === endpoint ? list : '<input type="password">') });
  assert.equal(res.count, 1);
  assert.equal(res.changes, 0);
  const [paper] = await repo.getManuscripts();
  assert.equal(paper.stage, 'consideration');
  assert.equal(paper.statusDate, '2026-12-07');
  assert.equal(paper.portalHistory.length, 4);
  assert.equal(paper.history.length, 1);
});

it('recognizes link-only Live Manuscripts without guessing title, date or stage', () => {
  const rows = parseMtsHtml(list + list, endpoint);
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.title, 'NMETH-A12345');
  assert.equal(row.mtsDays, 18);
  assert.equal(row.rawStatus, 'Live Manuscripts');
  assert.equal(row.stage, 'unknown');
  assert.ok(!row.submittedDate);
  assert.deepEqual(parseMtsHtml(list.replace('Live Manuscripts', 'Reviewer Tasks'), endpoint), []);
  assert.deepEqual(parseMtsHtml(list.replace('View Manuscript', 'Withdraw Manuscript'), endpoint), []);
  assert.deepEqual(parseMtsTables([], siteUrl, [{ label: 'View Manuscript # NMETH-A12345 1 day' }])[0].mtsDays, 1);
  assert.ok(!JSON.stringify(rows).includes('private'));
});

it('reads only same-journal details and never substitutes another paper or a login response', async () => {
  for (const [page, title] of [[detail, 'Actual title'], [detail.replace('12345', '98765'), 'NMETH-A12345'],
    ['<input type="password">' + detail, 'NMETH-A12345']]) {
    const seen = [];
    const rows = await syncNatureMtsAccount({ siteUrl }, { fetchImpl: async (url, init) => {
      seen.push(url);
      assert.equal(init.redirect, 'manual');
      return new Response(url === endpoint ? list
        + '<a href="https://mts-ncomms.nature.com/cgi-bin/main.plex?other">View Manuscript # NMETH-123 2 days</a>'
        + '<a href="javascript:alert(0)">View Manuscript # NMETH-456 3 days</a>'
        + '<a href="/cgi-bin/remove.plex?delete">View Manuscript # NMETH-789 1 day</a>' : page);
    } });
    assert.deepEqual(seen, [endpoint, endpoint + '?view=ms&session=private']);
    assert.equal(rows[0].title, title);
    assert.equal(rows[0].mtsDays, 18);
    assert.ok(!JSON.stringify(rows).includes('private'));
  }
});

it('fills in details on the same paper and preserves them across later list-only checks', async () => {
  const repo = new PaperRepository();
  const first = Date.UTC(2026, 1, 1);
  const sync = (records, day) => repo.mergeObservedManuscripts('nature_mts', records, { now: first + day * 86400000 });
  await sync(parseMtsHtml(list, endpoint), 0);
  const [initial] = await repo.getManuscripts();
  await sync(parseMtsHtml(detail, endpoint), 1);
  const [before] = await repo.getManuscripts();
  const changes = await sync(parseMtsHtml(list.replace('18 days', '20 days'), endpoint), 2);
  const papers = await repo.getManuscripts();
  assert.equal(papers.length, 1);
  assert.equal(papers[0].id, initial.id);
  assert.equal(papers[0].title, 'Actual title');
  assert.equal(papers[0].rawStatus, 'With Editor');
  assert.equal(papers[0].statusDate, before.statusDate);
  assert.equal(papers[0].mtsDays, 20);
  assert.deepEqual(papers[0].history, before.history);
  assert.deepEqual(changes.changeEvents, []);
});

it('reads the open author list without navigation or sending the session URL to the worker', async () => {
  const script = await readFile(new URL('../src/injected/page-inspector.js', import.meta.url), 'utf8');
  let listener;
  const sent = [], requests = [];
  const doc = (text, links = [], rows = []) => ({
    body: { innerText: text, textContent: text },
    querySelector: () => null,
    querySelectorAll(selector) {
      if (selector === 'a[href]') return links.map(([textContent, url]) => ({ textContent, getAttribute: () => url }));
      if (selector === 'table' && rows.length) return rows.map((table) => ({ querySelector: () => null, closest: () => null,
        rows: table.map((row) => ({ cells: row.map((textContent) => ({ textContent })) })) }));
      return [];
    },
  });
  const context = {
    document: doc('Author Tasks Live Manuscripts (1)', [['Live Manuscripts (1)', 'main.plex?folder=private']]),
    location: new URL(endpoint), URL, AbortSignal, setTimeout() {},
    chrome: { runtime: { onMessage: { addListener(fn) { listener = fn; } }, sendMessage(msg) {
      sent.push(msg);
      return { manuscripts: parseMtsTables(msg.tables, siteUrl, msg.live) };
    } } },
    fetch: async (url, init) => {
      requests.push(url);
      assert.equal(init.mode, 'same-origin');
      assert.equal(init.redirect, 'error');
      return new Response(['folder', 'detail', 'history'][requests.length - 1], { headers: { 'Content-Type': 'text/html' } });
    },
    DOMParser: class {
      parseFromString(page) {
        if (page === 'folder') return doc('Live Manuscripts ' + label, [[label, 'main.plex?view=private']]);
        if (page === 'detail') return doc('detail', [['Check Status', '?check=private']], [fields]);
        return doc('history', [], [fields, stages]);
      }
    },
  };
  vm.runInNewContext(script, context);
  const check = () => new Promise((resolve) => listener({ type: 'AP_INSPECT_CURRENT_PAGE' }, {}, resolve));
  const result = await check();
  assert.equal(result.ok, true);
  assert.equal(result.manuscripts[0].title, 'Example paper title');
  assert.equal(result.manuscripts[0].rawStatus, 'Manuscript under consideration');
  assert.equal(result.manuscripts[0].statusDate, '2026-12-07');
  assert.equal(result.manuscripts[0].portalHistory.length, 4);
  assert.equal(result.manuscripts[0].mtsDays, 18);
  assert.deepEqual(requests, [endpoint + '?folder=private', endpoint + '?view=private', endpoint + '?check=private']);
  context.document = doc('Live Manuscripts ' + label, [[label, 'https://example.org/?private']]);
  assert.equal((await check()).manuscripts[0].rawStatus, 'Live Manuscripts');
  assert.equal(requests.length, 3);
  assert.ok(!JSON.stringify([result, sent]).includes('private'));
});
