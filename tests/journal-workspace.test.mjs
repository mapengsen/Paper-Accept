import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createTranslator } from '../src/core/locale-engine.js';
import { renderDashboardTab } from '../src/views/tab-dashboard.js';
import { renderPortalsTab } from '../src/views/tab-portals.js';
import { openNatureLogin } from '../src/views/nature-login.js';
import { JOURNAL_SITES } from '../src/connectors/journal-sites.js';
import { parseAuthorTables } from '../src/connectors/preprints.js';

const i18n = createTranslator('zh-CN');
function element(value = '') {
  const children = new Map();
  return {
    value, style: {}, events: {},
    addEventListener(name, fn) { this.events[name] = fn; },
    querySelector(key) {
      if (!children.has(key)) children.set(key, element());
      return children.get(key);
    },
    querySelectorAll() { return []; },
    setAttribute(key, val) { this[key] = val; }, removeAttribute(key) { delete this[key]; },
  };
}

it('saves and forgets the login from the selected journal’s dialog without pre-filling a password', async (t) => {
  const requests = [];
  const modal = element();
  const form = modal.querySelector('#ap-modal-body').querySelector('#mts-login-form');
  const username = Object.assign(element(), { focus() {} });
  const password = element();
  form.elements = { username, password };
  globalThis.chrome = { runtime: { sendMessage(msg, reply) {
    requests.push(msg);
    reply({ ok: true, syncResult: { ok: true, loginSubmitted: true, count: 1 } });
  } } };
  globalThis.document = {
    body: { appendChild() {} },
    getElementById: (id) => id === 'ap-toast-stack' ? { appendChild() {} } : null,
    createElement: () => modal,
  };
  t.mock.method(globalThis, 'setTimeout', () => {});
  t.after(() => { delete globalThis.chrome; delete globalThis.document; });
  const ctx = { i18n, reload: async () => {} };
  const account = { id: 'one', portalId: 'nature_mts', siteUrl: 'https://mts-nmeth.nature.com/' };
  openNatureLogin(account, ctx);
  assert.match(modal.innerHTML, /Nature Methods/);
  assert.match(modal.innerHTML, /保存并查稿/);
  assert.doesNotMatch(modal.innerHTML, /忘记密码并停用/);
  username.value = 'sample';
  password.value = 'fixture-only';
  await form.events.submit({ preventDefault() {} });
  assert.equal(password.value, '');
  assert.equal(requests[0].account.siteUrl, account.siteUrl);
  assert.equal(requests[0].account.authMode, 'credentials');
  assert.equal(requests[0].verifyNow, true);
  openNatureLogin({ ...account, hasSecret: true }, ctx);
  assert.doesNotMatch(modal.innerHTML, /fixture-only/);
  assert.match(modal.innerHTML, /忘记密码并停用/);
  await form.querySelector('[data-forget-login]').events.click();
  assert.equal(requests[1].forgetLogin, true);
  assert.equal(requests[1].password, '');
  assert.equal(requests[1].verifyNow, false);
});

it('opens every manuscript timeline by default and remembers collapse per paper during rerenders', () => {
  const stage = element();
  const button = Object.assign(element(), { dataset: { toggleId: 'one' } });
  stage.querySelectorAll = (key) => key === '[data-toggle-id]' ? [button] : [];
  const ctx = { i18n, state: { manuscripts: ['one', 'two'].map((id) => ({
    id, title: 'Example ' + id, journal: 'Test Journal', rawStatus: 'Submitted', stage: 'submitted',
    history: [{ date: '2026-06-08', rawStatus: 'Submitted', stage: 'submitted' }],
  })) } };
  renderDashboardTab(stage, ctx);
  assert.equal(stage.innerHTML.match(/class="timeline"/g).length, 2);
  assert.match(stage.innerHTML, /data-toggle-id="one" aria-expanded="true"/);
  button.events.click();
  renderDashboardTab(stage, ctx);
  assert.match(stage.innerHTML, /data-toggle-id="one" aria-expanded="false"/);
  assert.equal(stage.innerHTML.match(/class="timeline"/g).length, 1);
  button.events.click();
  assert.equal(stage.innerHTML.match(/class="timeline"/g).length, 2);
});

it('separates sign-in-only arXiv previews from public PDFs on the dashboard and timeline', () => {
  const stage = element();
  const render = (id, status, lang) => {
    const [entry] = parseAuthorTables('arxiv', [[['Identifier','Title','Status'], [id,'Example',status]]]);
    const state = { preferences: { dashboardGroupBy: 'stage' }, manuscripts: [{ ...entry, id: 'example', history: [entry] }] };
    renderDashboardTab(stage, { i18n: createTranslator(lang), state });
    return stage.innerHTML;
  };
  const held = render('submit/9901001', 'on hold', 'zh-CN');
  assert.equal(held.match(/class="pill stage-on_hold"/g).length, 2);
  assert.match(held, /暂缓公开/);
  assert.match(held, /预览 PDF（需登录）/);
  assert.match(held, /https:\/\/arxiv.org\/submit\/9901001\/view"/);
  assert.match(held, /https:\/\/arxiv.org\/user\/"/);
  assert.doesNotMatch(held, /预印本已公开|查看预印本|公开 PDF|\/abs\/|\/pdf\//);
  const posted = render('arXiv:2401.12345', '', 'en');
  assert.match(posted, /Preprint posted/);
  assert.match(posted, /https:\/\/arxiv.org\/pdf\/2401.12345"/);
  assert.match(posted, /https:\/\/arxiv.org\/abs\/2401.12345"/);
  assert.doesNotMatch(posted, /Preview PDF/);
  assert.doesNotMatch(render('submit/9901002', 'incomplete', 'en'), /Preview PDF|Public PDF/);
});

it('wires both buttons to the worker, supports concurrent clicks and filters enrolled sites', async (t) => {
  let handle;
  let modal;
  const noop = { addListener() {} };
  globalThis.chrome = {
    runtime: {
      onInstalled: noop, onStartup: noop,
      onMessage: { addListener(fn) { handle = fn; } },
      sendMessage(msg, reply) { handle(msg, {}, reply); },
    },
    alarms: { onAlarm: noop }, notifications: { onClicked: noop }, tabs: { query: async () => [] },
  };
  globalThis.document = {
    getElementById: () => null, createElement: () => element(),
    body: { appendChild(el) { modal = el; } },
  };
  t.after(() => {
    delete globalThis.chrome;
    delete globalThis.document;

  });
  await import('../src/runtime/service-hub.js');
  const send = (msg, sender = {}) => new Promise((resolve) => handle(msg, sender, resolve));
  const root = 'https://mc.manuscriptcentral.com/';
  const invalid = { portalId: 'scholarone', siteUrl: root };
  assert.equal((await send({ type: 'AP_SAVE_PORTAL_ACCOUNT', account: invalid })).ok, false);
  assert.equal((await send({ type: 'AP_SAVE_CUSTOM_WATCH', watch: { url: root } })).ok, false);
  const initial = (await send({ type: 'AP_GET_BOOTSTRAP_STATE' })).data;
  assert.deepEqual(initial.accounts, []);
  assert.deepEqual(initial.customWatches, []);
  const ctx = {
    i18n, state: {},
    async reload() { this.state = (await send({ type: 'AP_GET_BOOTSTRAP_STATE' })).data; },
  };
  const stage = element();
  renderDashboardTab(stage, ctx);
  assert.match(stage.innerHTML, /一键添加所有期刊/);
  const add = stage.querySelector('[data-add-all-journals]');
  const click = add.events.click();
  assert.equal(add.disabled, true);
  await Promise.all([click, send({ type: 'AP_ADD_ALL_JOURNALS' })]);
  assert.equal(add.disabled, false);
  assert.equal(ctx.state.accounts.length, JOURNAL_SITES.size);
  assert.equal(ctx.state.manuscripts.length, 0);
  assert.ok(modal.innerHTML.includes('本次新增 ' + JOURNAL_SITES.size + ' 个入口'));

  const rows = ctx.state.accounts.map(() => element());
  stage.querySelectorAll = (key) => key === '.journal-account' ? rows : [];
  stage.querySelector('#acct-portal-select').value = 'scholarone';
  renderPortalsTab(stage, ctx);
  assert.match(stage.innerHTML, /一键添加所有期刊/);
  const loginLink = stage.querySelector('#acct-open-login-link');
  const siteInput = stage.querySelector('#acct-site-url');
  assert.equal(loginLink.href, undefined);
  siteInput.value = root + 'tpami-cs?session=temp';
  siteInput.events.input();
  assert.equal(loginLink.href, root + 'tpami-cs');
  siteInput.value = root;
  siteInput.events.input();
  assert.equal(loginLink.href, undefined);
  await add.events.click();
  assert.match(modal.innerHTML, /本次新增 0 个入口/);
  const search = stage.querySelector('#journal-search');
  search.value = 'NMI';
  search.events.input();
  assert.deepEqual(ctx.state.accounts.filter((_, i) => !rows[i].hidden).map((a) => a.label), ['Nature Machine Intelligence']);
  const select = stage.querySelector('#acct-portal-select');
  select.value = 'nature_mts';
  select.events.change();
  assert.equal(Boolean(stage.querySelector('#acct-auth-mode').disabled), false);
  assert.equal(stage.querySelector('#acct-pass-wrap').style.display, 'none');
  assert.match(stage.innerHTML, /data-mts-login=/);
  const authMode = stage.querySelector('#acct-auth-mode');
  authMode.value = 'credentials';
  authMode.events.change();
  assert.equal(stage.querySelector('#acct-pass-wrap').style.display, 'flex');

  const pageUrl = 'https://mts-ncomms.nature.com/';
  const { manuscripts } = await send({ type: 'AP_PARSE_MTS_TABLES', tables: [
    [['Manuscript ID', 'Title', 'Status'], ['NC-222', 'A second test', 'With Editor']],
  ] }, { url: pageUrl + 'cgi-bin/main.plex?session=private' });
  await send({ type: 'AP_CAPTURE_PAGE_MANUSCRIPTS', portalId: 'nature_mts', manuscripts, pageUrl, autoConnectPortal: true });
  await ctx.reload();
  assert.equal(ctx.state.accounts.length, JOURNAL_SITES.size);
  assert.equal(ctx.state.manuscripts.length, 1);
  assert.deepEqual(ctx.state.accounts.filter((a) => !a.catalogPending).map((a) => a.siteUrl), [pageUrl]);
});
