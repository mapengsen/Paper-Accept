import { it } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTextSafe } from '../src/core/safe-fetch.js';
import { PaperRepository } from '../src/core/paper-repository.js';
import { buildScholarOneAuthorUrl, syncScholarOneAccount } from '../src/connectors/scholarone-portal.js';
import { getLiveSyncUrlsForAccount, syncCustomWebWatch } from '../src/connectors/registry.js';
import { accountSiteKey, JOURNAL_SITES } from '../src/connectors/journal-sites.js';
import { runFullSync, syncSingleAccount } from '../src/runtime/sync-orchestrator.js';

const root = 'https://mc.manuscriptcentral.com/';
const journal = root + 'tpami-cs';
const dashboard = journal + '?NEXT_PAGE=AUTHOR_DASHBOARD';
const account = { portalId: 'scholarone', siteUrl: journal };

it('rejects ScholarOne roots before fetch, including custom watches and query-only URLs', async () => {
  const requests = [];
  const options = { fetchImpl: async (url) => { requests.push(url); return new Response(''); } };
  for (const url of [root, root + '?NEXT_PAGE=AUTHOR_DASHBOARD', root + '/#login', journal + '/..',
    'https://mc03.manuscriptcentral.com', 'https://acs.manuscriptcentral.com/', root + '%2F', 'http://www.scholarone.com/']) {
    assert.throws(() => buildScholarOneAuthorUrl(url), { code: 'PARSE_ERROR' });
    assert.equal(accountSiteKey('scholarone', url), '');
    assert.deepEqual(getLiveSyncUrlsForAccount({ ...account, siteUrl: url }), []);
    await assert.rejects(syncScholarOneAccount({ ...account, siteUrl: url }, options), { code: 'PARSE_ERROR' });
    await assert.rejects(syncCustomWebWatch({ url }, options), { code: 'PARSE_ERROR' });
    await assert.rejects(fetchTextSafe(url, options), { code: 'PARSE_ERROR' });
  }
  for (const url of ['', 'http://www.scholarone.com/', 'https://example.com/tpami-cs']) {
    await assert.rejects(syncScholarOneAccount({ ...account, siteUrl: url }, options), { code: 'PARSE_ERROR' });
  }
  assert.deepEqual(requests, []);
});

it('skips old invalid accounts and watches on scheduled and forced sync without deleting them', async () => {
  const repo = new PaperRepository();
  const saved = await repo.upsertPortalAccount({ ...account, siteUrl: root, hasSecret: true });
  const watch = await repo.upsertCustomWatch({ url: root, hasHostPermission: true });
  const requests = [];
  for (const force of [false, true]) {
    const result = await runFullSync({ repo, force, fetchImpl: async (url) => { requests.push(url); return new Response(''); } });
    assert.equal(result.summary.accountsSynced, 0);
    assert.equal(result.summary.watchesSynced, 0);
    assert.deepEqual(result.summary.errors, []);
  }
  assert.deepEqual(await repo.getPortalAccounts(), [saved]);
  assert.deepEqual(await repo.getCustomWatches(), [watch]);
  assert.deepEqual(requests, []);
});

it('prevents redirect following for ScholarOne only and keeps every catalog journal usable', async () => {
  for (const site of JOURNAL_SITES.values()) {
    if (site.portalId !== 'scholarone') continue;
    assert.equal(buildScholarOneAuthorUrl(site.siteUrl), site.siteUrl + '?NEXT_PAGE=AUTHOR_DASHBOARD');
    assert.deepEqual(getLiveSyncUrlsForAccount(site), [site.siteUrl]);
  }
  assert.equal(buildScholarOneAuthorUrl(journal + '/?session=old#tab'), dashboard);
  for (const redirect of [Response.redirect('http://www.scholarone.com/', 302), { type: 'opaqueredirect', status: 0 }]) {
    const requests = [];
    const fetchImpl = async (url, init) => {
      requests.push([url, init.credentials, init.redirect]);
      return redirect;
    };
    await assert.rejects(syncScholarOneAccount(account, { fetchImpl }), { code: 'PORTAL_REDIRECT' });
    assert.deepEqual(requests, [[dashboard, 'include', 'manual']]);
  }
  const other = await fetchTextSafe('https://example.com/', { fetchImpl: async (_, init) => {
    assert.equal(init.redirect, undefined);
    return new Response('ok');
  } });
  assert.equal(other.text, 'ok');
});

it('uses an already open author dashboard after an opaque redirect, without launching a new window', async (t) => {
  const repo = new PaperRepository();
  const saved = await repo.upsertPortalAccount(account);
  const opened = [];
  globalThis.chrome = {
    windows: { create(url) { opened.push(url); } },
    tabs: {
      query: async () => [{ id: 1, url: root + 'other-journal' }, { id: 2, url: journal + '?view=author' }],
      sendMessage: async (id) => ({
        ok: true, portalId: 'scholarone', url: journal,
        manuscripts: [{ manuscriptId: 'TEST-001', title: 'Sample ' + id, journal: 'TPAMI', rawStatus: 'Submitted' }],
      }),
    },
  };
  t.after(() => { delete globalThis.chrome; });
  const result = await syncSingleAccount(saved, { repo, force: true,
    fetchImpl: async () => ({ type: 'opaqueredirect', status: 0 }),
  });
  assert.equal(result.count, 1);
  assert.deepEqual((await repo.getManuscripts()).map((m) => m.title), ['Sample 2']);
  assert.deepEqual(opened, []);
});
