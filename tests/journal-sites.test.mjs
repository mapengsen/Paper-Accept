import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { VERIFIED_VENUES } from '../src/advisor/venue-directory.js';
import { JOURNAL_SITES, accountMatchesSearch, accountSiteKey, missingJournalSites } from '../src/connectors/journal-sites.js';
import { PORTAL_CATALOG, detectPortalFromUrl, getLiveSyncUrlsForAccount } from '../src/connectors/registry.js';
import { natureMtsSite, parseMtsHtml, parseMtsTables, syncNatureMtsAccount } from '../src/connectors/nature-mts.js';
import { PaperRepository } from '../src/core/paper-repository.js';
import { addAllJournalSites } from '../src/runtime/journal-enrollment.js';
import { inspectPortalInLiveTab } from '../src/runtime/live-tab-reader.js';
import { runFullSync, syncSingleAccount } from '../src/runtime/sync-orchestrator.js';

const methods = 'https://mts-nmeth.nature.com/';
const comms = 'https://mts-ncomms.nature.com/';
const nmi = 'https://mts-natmachintell.nature.com/';
const list = [
  ['Manuscript #', 'Manuscript Title', 'Current Status', 'Decision', 'Submitted On'],
  ['NM-2026-1234', 'Example & test', 'With editor', '', '16 Dec 2026'],
];
const html = '<table><tr><td><table>' + list.map((row) =>
  '<tr>' + row.map((s) => '<td>' + s.replace('&', '&amp;') + '</td>').join('') + '</tr>'
).join('') + '</table></td></tr></table>';

describe('journal site catalog', () => {
  it('includes every account platform and every supported journal submission URL exactly once', () => {
    const sites = missingJournalSites([]);
    assert.equal(sites.length, new Set(sites.map((s) => s.siteUrl)).size);
    assert.deepEqual(new Set(sites.map((s) => s.portalId)),
      new Set(PORTAL_CATALOG.filter((p) => p.category === 'account').map((p) => p.id)));
    for (const site of sites) {
      assert.equal(detectPortalFromUrl(site.siteUrl)?.id, site.portalId, site.siteUrl);
      assert.ok(accountSiteKey(site.portalId, site.siteUrl));
      assert.equal(new URL(site.siteUrl).protocol, 'https:');
    }
    for (const venue of VERIFIED_VENUES.filter((v) => v.type === 'journal')) {
      const portal = detectPortalFromUrl(venue.submissionUrl);
      if (portal?.category !== 'account') continue;
      assert.ok(JOURNAL_SITES.get(accountSiteKey(portal.id, venue.submissionUrl))?.journals.includes(venue.name), venue.name);
    }
    assert.equal(accountSiteKey('scholarone', 'https://mc.manuscriptcentral.com/'), '');
    assert.equal(accountSiteKey('editorial_manager', 'https://www.editorialmanager.com/'), '');
  });

  it('maps abbreviations to distinct Nature author portals and retains the shared SNAPP site', () => {
    for (const [query, url] of [[' nm ', methods], ['NC', comms], ['nmi', nmi], ['Nature Machine Intelligence', nmi]]) {
      const results = missingJournalSites([]).filter((a) => accountMatchesSearch(a, query));
      assert.deepEqual(results.map((a) => a.siteUrl), [url]);
      assert.equal(results[0].portalId, 'nature_mts');
      assert.deepEqual(getLiveSyncUrlsForAccount(results[0]), [url + 'cgi-bin/main.plex']);
    }
    const [snapp] = missingJournalSites([]).filter((a) => accountMatchesSearch(a, 'Genome Biology'));
    assert.equal(snapp.portalId, 'springer_snapp');
    assert.equal(detectPortalFromUrl('https://researcher.nature.com/your-submissions').id, 'springer_snapp');
    assert.equal(detectPortalFromUrl('https://www.nature.com/nmeth/'), null);
  });

  it('preserves existing credentials and settings across repeated clicks, including URL aliases', async () => {
    const repo = new PaperRepository();
    const account = await repo.upsertPortalAccount({
      portalId: 'scholarone', siteUrl: 'https://mc.manuscriptcentral.com/TPAMI-CS/?test=1',
      authMode: 'credentials', hasSecret: true, username: 'test', enabled: false, label: 'Existing',
    });
    await repo.upsertPortalAccount({ portalId: 'editorial_manager', siteUrl: 'https://editorialmanager.com/PR/' });
    await repo.upsertPortalAccount({ portalId: 'springer_snapp', siteUrl: 'https://submission.springernature.com/your-submissions' });
    await repo.upsertPortalAccount({ portalId: 'paperplaza', siteUrl: 'https://css.paperplaza.net/journals/scripts/start.pl' });
    const first = await addAllJournalSites(repo, { tabs: [] });
    assert.equal(first.added, JOURNAL_SITES.size - 4);
    const before = await repo.getPortalAccounts();
    assert.deepEqual(before[0], account);
    assert.ok(before.slice(4).every((a) => a.catalogPending && !a.hasSecret && a.authMode === 'session'));
    assert.equal((await addAllJournalSites(repo, { tabs: [] })).added, 0);
    assert.deepEqual(await repo.getPortalAccounts(), before);
    assert.deepEqual(await repo.getManuscripts(), []);
    assert.deepEqual(await repo.getDirectTrackers(), []);
  });

  it('connects only matching open author pages, leaving other sites dormant', async () => {
    const repo = new PaperRepository();
    const seen = [];
    const tabs = [methods, comms, nmi, 'https://www.nature.com/', methods].map((url, i) => ({ id: i + 1, url }));
    const result = await addAllJournalSites(repo, {
      tabs, inspect(id) {
        seen.push(id);
        if (id === 5) throw new Error('Tab closed');
        return { portalId: 'nature_mts', url: id === 2 ? methods : tabs[id - 1].url,
          loginRequired: id === 3, manuscripts: parseMtsTables([list], methods) };
      },
    });
    assert.deepEqual(seen, [1, 2, 3, 5]);
    assert.equal(result.connected, 1);
    const active = (await repo.getPortalAccounts()).filter((a) => !a.catalogPending);
    assert.deepEqual(active.map((a) => a.siteUrl), [methods]);
    assert.deepEqual((await repo.getManuscripts()).map((m) => m.journal), ['Nature Methods']);
    assert.deepEqual(await repo.getUnreadChanges(), []);
    const requests = [];
    const sync = await runFullSync({ repo, tabs: [], fetchImpl: async (url) => {
      requests.push(url);
      return new Response(html);
    } });
    assert.equal(sync.summary.accountsSynced, 1);
    assert.deepEqual(requests, [methods + 'cgi-bin/main.plex']);
    assert.equal((await repo.getManuscripts()).length, 1);
  });
});

describe('Nature MTS author tracking', () => {
  it('checks more than one open tab without mixing journals or launching login windows', async (t) => {
    const inspected = [];
    globalThis.chrome = {
      windows: { create() { assert.fail('Unexpected login window'); } },
      tabs: {
        query: async () => [comms, methods, methods].map((url, i) => ({ id: i + 1, url })),
        sendMessage: async (id) => {
          inspected.push(id);
          return { ok: true, portalId: 'nature_mts', url: methods,
            manuscripts: id === 3 ? parseMtsTables([list], methods) : [] };
        },
      },
    };
    t.after(() => { delete globalThis.chrome; });
    const result = await inspectPortalInLiveTab({ portalId: 'nature_mts', urls: [methods] });
    assert.equal(result.manuscripts.length, 1);
    assert.deepEqual(inspected, [2, 3]);
    const missing = await inspectPortalInLiveTab({ portalId: 'nature_mts', urls: [nmi] });
    assert.equal(missing.manuscripts.length, 0);
  });

  it('parses nested lists, repeated headers and vertical detail tables without storing session URLs', () => {
    const url = methods + 'cgi-bin/main.plex?session=private';
    const records = parseMtsHtml(html, url);
    assert.deepEqual(records, parseMtsTables([list, list], methods));
    assert.equal(records[0].title, 'Example & test');
    assert.equal(records[0].rawStatus, 'With editor');
    assert.equal(records[0].submittedDate, '2026-12-16');
    assert.equal(records[0].journal, 'Nature Methods');
    assert.equal(records[0].detailUrl, methods + 'cgi-bin/main.plex');
    assert.ok(!JSON.stringify(records).includes('private'));
    const vertical = [['Manuscript No.:', 'NCOMMS-1234'], ['Title:', 'A test'], ['Manuscript Status', 'Under Review']];
    const [record] = parseMtsTables([vertical], comms);
    assert.equal(record.journal, 'Nature Communications');
    assert.equal(record.manuscriptId, 'NCOMMS-1234');
    assert.equal(record.rawStatus, 'Under Review');
  });

  it('ignores incomplete data, reviewer tasks, survey noise and unsupported origins', () => {
    const noise = [['Title', 'Status'], ['How was your experience today?', 'Submitted']];
    assert.deepEqual(parseMtsTables([noise, [list[0], ['1234', 'Title', 'Submitted']],
      [['Reviewer Tasks'], ...list], [list[0], ['1234', 'A title', '']]], methods), []);
    for (const url of ['https://mts-nmeth.nature.com.example.org/', 'https://mts-common.nature.com/', 'http://mts-nmeth.nature.com/']) {
      assert.equal(natureMtsSite(url), null);
      assert.deepEqual(parseMtsTables([list], url), []);
    }
  });

  it('follows only the same-journal live folder, then activates single-site polling', async () => {
    const repo = new PaperRepository();
    await addAllJournalSites(repo, { tabs: [] });
    const account = (await repo.getPortalAccounts()).find((a) => a.siteUrl === nmi);
    const urls = [];
    const result = await syncSingleAccount(account, { repo, fetchImpl: async (url, init) => {
      urls.push(url);
      assert.equal(init.credentials, 'include');
      return new Response(url === nmi + 'cgi-bin/main.plex' ? `
        <a href="${comms}cgi-bin/main.plex">Live Manuscripts</a>
        <a href="javascript:void(0)">Live Manuscripts</a>
        <a href="main.plex?view=live&amp;session=private">Live Manuscripts (1)</a>` : html);
    } });
    assert.equal(result.count, 1);
    assert.deepEqual(urls, [nmi + 'cgi-bin/main.plex', nmi + 'cgi-bin/main.plex?view=live&session=private']);
    assert.equal((await repo.getManuscripts())[0].journal, 'Nature Machine Intelligence');
    assert.equal((await repo.getPortalAccounts()).filter((a) => !a.catalogPending).length, 1);
    assert.ok(!JSON.stringify(await repo.exportSnapshot()).includes('private'));
  });

  it('reports signed-out pages without returning a fabricated manuscript', async () => {
    await assert.rejects(syncNatureMtsAccount({ siteUrl: methods }, {
      fetchImpl: async () => new Response('<input type="password">' + html),
    }), { code: 'AUTH_EXPIRED' });
  });
});
