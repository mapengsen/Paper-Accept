import { it } from 'node:test';
import assert from 'node:assert/strict';
import { defaultCipherBox } from '../src/core/cipher-box.js';
import { PaperRepository } from '../src/core/paper-repository.js';
import { natureMtsLoginSite, parseMtsTables } from '../src/connectors/nature-mts.js';
import { inspectMtsLogin, readMtsWithLogin } from '../src/runtime/nature-mts-session.js';
import { syncSingleAccount, runFullSync } from '../src/runtime/sync-orchestrator.js';

const methods = 'https://mts-nmeth.nature.com/';
const comms = 'https://mts-ncomms.nature.com/';
const endpoint = methods + 'cgi-bin/main.plex';
const account = { id: 'nm', portalId: 'nature_mts', siteUrl: methods, authMode: 'credentials', hasSecret: true };
const login = { username: 'sample-nm', password: 'fixture-only', siteUrl: methods };
const loginWall = async () => new Response('<form id="login_page"><input type="password"></form>');

it('accepts only explicitly configured MTS sites for credential use', () => {
  for (const site of [methods, comms, 'https://mts-natmachintell.nature.com/']) {
    assert.equal(natureMtsLoginSite(site + 'cgi-bin/main.plex?x=temp').siteUrl, site);
  }
  for (const url of ['https://mts-unknown.nature.com/', 'https://mts-nmeth.nature.com.example.org/',
    'https://mts-spd.nature.com/', 'http://mts-nmeth.nature.com/', 'https://www.nature.com/']) {
    assert.equal(natureMtsLoginSite(url), null);
  }
});

it('submits only the exact MTS login form, never a reset, cross-site or challenge form', (t) => {
  const form = { action: endpoint, method: 'post', target: '' };
  const input = () => ({ form, getClientRects: () => [1], hasAttribute: () => false, value: '' });
  const user = input(), pass = input(), submit = input();
  let submitted = 0;
  form.querySelector = (selector) => selector.includes('#login[') ? user : selector.includes('#password') ? pass : submit;
  form.querySelectorAll = () => [pass];
  form.requestSubmit = (button) => { assert.equal(button, submit); submitted++; };
  globalThis.window = {};
  window.top = window;
  globalThis.location = new URL(endpoint);
  globalThis.document = { body: { innerText: 'Login Name Password' }, querySelector: (s) => s.startsWith('form#') ? form : null };
  t.after(() => { delete globalThis.window; delete globalThis.location; delete globalThis.document; });
  assert.equal(inspectMtsLogin(methods, null), 'login');
  assert.equal(inspectMtsLogin(comms, login), 'manual');
  form.action = comms + 'cgi-bin/main.plex';
  assert.equal(inspectMtsLogin(methods, login), 'manual');
  form.action = endpoint;
  document.body.innerText = 'Enter the verification code';
  assert.equal(inspectMtsLogin(methods, login), 'manual');
  document.body.innerText = 'Incorrect password';
  assert.equal(inspectMtsLogin(methods, login), 'rejected');
  document.body.innerText = 'Login Name Password';
  form.querySelectorAll = () => [pass, input()];
  assert.equal(inspectMtsLogin(methods, login), 'manual');
  assert.equal(submitted, 0);
  assert.equal(pass.value, '');
  form.querySelectorAll = () => [pass];
  assert.equal(inspectMtsLogin(methods, login), 'submitted');
  assert.equal(submitted, 1);
  assert.equal(user.value, login.username);
  assert.equal(pass.value, login.password);
  let next;
  location.assign = (url) => { next = url; };
  document.querySelector = () => null;
  document.body.innerText = 'Author Tasks Live Manuscripts (1)';
  document.querySelectorAll = () => [{ textContent: 'Submit Manuscript', href: endpoint + '?submit' },
    { textContent: 'Live Manuscripts (1)', href: endpoint + '?list' }];
  assert.equal(inspectMtsLogin(methods, null), 'opening');
  assert.equal(next, endpoint + '?list');
  document.body.innerText = 'Author Tasks Live Manuscripts (0)';
  assert.equal(inspectMtsLogin(methods, null), 'empty');
});

function browserStub(t, states, tabUrl = endpoint) {
  const calls = { submissions: 0, tabs: 0, closed: 0, reads: 0 };
  let doc = 0;
  const rows = parseMtsTables([[['Manuscript #', 'Title', 'Status'], ['NM-1234', 'Example', 'With Editor']]], methods);
  globalThis.chrome = {
    windows: { create() { assert.fail('MTS must not open a separate window'); } },
    tabs: {
      async create(opts) {
        assert.deepEqual(opts, { url: endpoint, active: false });
        calls.tabs++;
        return { id: 21 };
      },
      async remove(id) { assert.equal(id, 21); calls.closed++; },
      query: async () => [],
      get: async () => ({ status: 'complete', url: tabUrl }),
      sendMessage: async () => ({ ok: true, portalId: 'nature_mts', url: methods, manuscripts: rows }),
    },
    scripting: {
      async executeScript({ target, args }) {
        assert.equal(target.tabId, 21);
        if (args[1]) {
          assert.deepEqual(target.documentIds, ['doc-' + doc]);
          assert.equal(args[1].password, login.password);
          calls.submissions++;
          return [{ result: 'submitted' }];
        }
        assert.deepEqual(target.frameIds, [0]);
        return [{ result: states.shift(), documentId: 'doc-' + ++doc }];
      },
    },
  };
  t.after(() => { delete globalThis.chrome; });
  return { calls, cipher: { getSecret: async () => { calls.reads++; return login; } } };
}

it('renews the session once, opens the author folder and merges status during scheduled sync', async (t) => {
  const { calls, cipher } = browserStub(t, ['login', 'opening', 'inspect']);
  const repo = new PaperRepository();
  await repo.upsertPortalAccount(account);
  const result = await runFullSync({ repo, cipher, fetchImpl: loginWall });
  assert.deepEqual(result.summary.errors, []);
  assert.deepEqual(calls, { submissions: 1, tabs: 1, closed: 1, reads: 1 });
  const [paper] = await repo.getManuscripts();
  assert.equal(paper.journal, 'Nature Methods');
  assert.equal(paper.rawStatus, 'With Editor');
  assert.ok(!JSON.stringify(await repo.exportSnapshot()).includes(login.password));
});

it('skips the MTS root that downgrades to HTTP and never follows a redirect from the login endpoint', async (t) => {
  const { calls, cipher } = browserStub(t, ['inspect']);
  const repo = new PaperRepository();
  const requests = [];
  const result = await syncSingleAccount(account, { repo, cipher, fetchImpl: async (url, init) => {
    requests.push([url, init.redirect]);
    return Response.redirect('http://mts-nmeth.nature.com/cgi-bin/main.plex', 301);
  } });
  assert.deepEqual(requests, [[endpoint, 'manual']]);
  assert.equal(result.count, 1);
  assert.equal(calls.tabs, 1);
  assert.equal(calls.reads, 0);
});

it('recovers from Failed to fetch in an inactive tab and clears the stale error', async (t) => {
  const { calls, cipher } = browserStub(t, ['login', 'inspect']);
  const repo = new PaperRepository();
  const saved = await repo.upsertPortalAccount({ ...account, lastError: 'Failed to fetch' });
  const result = await syncSingleAccount(saved, { repo, cipher, force: true,
    fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(result.ok, true);
  assert.equal(result.count, 1);
  assert.equal(calls.submissions, 1);
  assert.equal(calls.tabs, 1);
  const [updated] = await repo.getPortalAccounts();
  assert.equal(updated.id, saved.id);
  assert.equal(updated.lastError, null);
  assert.equal(updated.credentialRejected, false);
});

it('does not submit credentials on a network failure in session mode or on explicit server errors', async (t) => {
  const { calls, cipher } = browserStub(t, []);
  const repo = new PaperRepository();
  const result = await syncSingleAccount({ ...account, hasSecret: false, authMode: 'session' }, { repo, cipher,
    fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
  assert.equal(result.code, 'NETWORK_ERROR');
  assert.match(result.error, /投稿页连接失败/);
  for (const status of [429, 503]) {
    const error = await syncSingleAccount(account, { repo, cipher, fetchImpl: async () => new Response('', { status }) });
    assert.equal(error.ok, false);
    assert.equal(error.code, status === 429 ? 'RATE_LIMITED' : 'NETWORK_ERROR');
  }
  assert.equal(calls.tabs, 0);
  assert.equal(calls.reads, 0);
});

it('distinguishes an unreachable browser login page from a rejected password', async (t) => {
  const { calls, cipher } = browserStub(t, []);
  chrome.scripting.executeScript = async () => { throw new Error('Cannot access error page'); };
  const repo = new PaperRepository();
  const result = await syncSingleAccount(account, { repo, cipher,
    fetchImpl: async () => { throw new DOMException('timeout', 'AbortError'); } });
  assert.equal(result.code, 'NETWORK_ERROR');
  assert.match(result.error, /未提交密码/);
  assert.equal(calls.reads, 0);
  assert.equal(calls.closed, 1);
  assert.equal((await repo.getPortalAccounts())[0].credentialRejected, false);
});

it('reuses an authenticated session without reading the password or launching a window', async (t) => {
  const { calls, cipher } = browserStub(t, []);
  const repo = new PaperRepository();
  const result = await syncSingleAccount(account, { repo, cipher, fetchImpl: async () =>
    new Response('<table><tr><th>Manuscript #</th><th>Title</th><th>Status</th></tr><tr><td>NM-1234</td><td>Example</td><td>Submitted</td></tr></table>') });
  assert.equal(result.count, 1);
  assert.equal(result.loginSubmitted, false);
  assert.equal(calls.reads, 0);
  assert.equal(calls.tabs, 0);
});

it('stops after a rejected login even for a forced sync or concurrent clicks', async (t) => {
  const { calls, cipher } = browserStub(t, ['login', 'login']);
  const repo = new PaperRepository();
  const opts = { repo, cipher, fetchImpl: loginWall, force: true };
  const first = syncSingleAccount(account, opts);
  assert.equal((await syncSingleAccount(account, opts)).skipped, true);
  assert.equal((await first).code, 'INVALID_CREDENTIALS');
  const [saved] = await repo.getPortalAccounts();
  assert.equal(saved.credentialRejected, true);
  assert.equal((await syncSingleAccount(saved, opts)).skipped, true);
  assert.equal(calls.submissions, 1);
});

it('hands verification to the user and suspends periodic retries', async (t) => {
  const { calls, cipher } = browserStub(t, ['manual']);
  const repo = new PaperRepository();
  const result = await syncSingleAccount(account, { repo, cipher, fetchImpl: loginWall });
  assert.equal(result.code, 'HUMAN_CHALLENGE');
  assert.deepEqual(calls, { submissions: 0, tabs: 1, closed: 0, reads: 0 });
  assert.equal((await repo.getPortalAccounts())[0].catalogPending, true);
  assert.equal((await runFullSync({ repo, cipher, fetchImpl: loginWall })).summary.accountsSynced, 0);
});

it('closes the inactive tab without a verification prompt on an unrecognised author page', async (t) => {
  const { calls, cipher } = browserStub(t, ['inspect']);
  const repo = new PaperRepository();
  chrome.tabs.sendMessage = async () => ({ ok: true, portalId: 'nature_mts', url: methods, manuscripts: [] });
  const result = await syncSingleAccount(account, { repo, cipher, fetchImpl: loginWall });
  assert.equal(result.code, 'PARSE_ERROR');
  assert.deepEqual(calls, { submissions: 0, tabs: 1, closed: 1, reads: 0 });
  assert.equal((await repo.getPortalAccounts())[0].catalogPending, false);
});

it('reuses the previously paused author list and restores tracking without unlocking a password', async (t) => {
  const { calls, cipher } = browserStub(t, []);
  const repo = new PaperRepository();
  const saved = await repo.upsertPortalAccount({ ...account, catalogPending: true, lastError: 'verification' });
  chrome.tabs.query = async () => [{ id: 123, url: endpoint + '?session=private' }];
  chrome.tabs.sendMessage = async (id) => {
    assert.equal(id, 123);
    return { ok: true, portalId: 'nature_mts', url: methods,
      manuscripts: parseMtsTables([], methods, [{ label: 'View Manuscript # NMETH-A12345 18 days' }]) };
  };
  const result = await syncSingleAccount(saved, { repo, cipher, fetchImpl: loginWall, force: true });
  assert.equal(result.count, 1);
  assert.deepEqual(calls, { submissions: 0, tabs: 0, closed: 0, reads: 0 });
  const [updated] = await repo.getPortalAccounts();
  assert.equal(updated.lastError, null);
  assert.equal(updated.catalogPending, false);
  assert.ok(!JSON.stringify(await repo.exportSnapshot()).includes('private'));
});

it('never submits credentials for a different journal or after a cross-site redirect', async (t) => {
  const { calls, cipher } = browserStub(t, ['login']);
  await assert.rejects(readMtsWithLogin(account, { getSecret: async () => ({ ...login, siteUrl: comms }) }),
    { code: 'INVALID_CREDENTIALS' });
  chrome.tabs.get = async () => ({ status: 'complete', url: comms + 'cgi-bin/main.plex' });
  await assert.rejects(readMtsWithLogin(account, cipher), { code: 'DISALLOWED_ORIGIN' });
  assert.equal(calls.reads, 0);
  assert.equal(calls.submissions, 0);
});

it('stores the login only in the local vault, updates one catalog entry and supports forgetting it', async (t) => {
  let handle;
  const noop = { addListener() {} };
  const workspace = 'chrome-extension://fixture/pages/workspace.html';
  globalThis.chrome = {
    runtime: { onInstalled: noop, onStartup: noop, onMessage: { addListener(fn) { handle = fn; } },
      getURL: (path) => 'chrome-extension://fixture/' + path },
    alarms: { onAlarm: noop }, notifications: { onClicked: noop }, tabs: { query: async () => [] },
  };
  t.after(() => { delete globalThis.chrome; });
  await import('../src/runtime/service-hub.js');
  const send = (msg, url = workspace + '#portals') => new Promise((resolve) => handle(msg, { url }, resolve));
  const state = async () => (await send({ type: 'AP_GET_BOOTSTRAP_STATE' })).data;
  await send({ type: 'AP_ADD_ALL_JOURNALS' });
  const initial = await state();
  const pending = initial.accounts.find((a) => a.siteUrl === methods);
  const input = { type: 'AP_SAVE_PORTAL_ACCOUNT', password: login.password,
    account: { id: pending.id, siteUrl: endpoint + '?session=transient', username: login.username, portalId: 'nature_mts', authMode: 'credentials' } };
  assert.equal((await send(input, methods)).ok, false);
  assert.equal((await send({ ...input, password: '' })).ok, false);
  assert.equal((await send({ ...input, account: { ...input.account, siteUrl: comms } })).ok, false);
  assert.equal((await send(input)).ok, true);
  const after = await state();
  assert.equal(initial.accounts.length, after.accounts.length);
  const saved = after.accounts.find((a) => a.id === pending.id);
  assert.equal(saved.hasSecret, true);
  assert.equal(saved.catalogPending, false);
  assert.equal(saved.siteUrl, methods);
  assert.deepEqual(await defaultCipherBox.getSecret('acct:' + saved.id), login);
  for (const privateValue of [login.username, login.password, 'transient']) {
    assert.ok(!JSON.stringify(after).includes(privateValue));
    assert.ok(!JSON.stringify(await defaultCipherBox._readMap()).includes(privateValue));
  }
  const forget = { type: 'AP_SAVE_PORTAL_ACCOUNT', forgetLogin: true,
    account: { id: saved.id, siteUrl: methods, portalId: 'nature_mts', authMode: 'session' } };
  assert.equal((await send(forget)).ok, true);
  assert.equal(await defaultCipherBox.getSecret('acct:' + saved.id), null);
  assert.equal((await state()).accounts.find((a) => a.id === saved.id).hasSecret, false);
});
