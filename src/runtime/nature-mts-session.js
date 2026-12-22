import { natureMtsLoginSite } from '../connectors/nature-mts.js';
import { ERROR_CODES, PortalTransportError } from '../core/safe-fetch.js';
import { runInspectorOnTab } from './live-tab-reader.js';

// Runs in Chrome's isolated world in the main frame of our own background
// tab. The first call identifies the exact document without any secrets.
// Only the second call, pinned to that documentId, can submit the login form.
export function inspectMtsLogin(siteUrl, credentials, canOpenFolder = true) {
  const endpoint = siteUrl + 'cgi-bin/main.plex';
  if (window.top !== window || location.origin + location.pathname !== endpoint) return 'manual';
  const text = (document.body?.innerText || '').replace(/\s+/g, ' ');
  if (document.querySelector('iframe[src*="captcha"], .g-recaptcha, .h-captcha, [name="cf-turnstile-response"], input[autocomplete="one-time-code"]')
      || /verify you are human|verification code|two[- ]factor|security code|one[- ]time (?:code|password)|captcha|too many (?:failed )?attempts/i.test(text)) {
    return 'manual';
  }
  const form = document.querySelector('form#login_page[name="login_page"]');
  if (form) {
    if (/invalid (?:user|login|password)|incorrect (?:user|login|password)|login failed|authentication failed|password (?:is incorrect|has expired)|account (?:is )?locked/i.test(text)) {
      return 'rejected';
    }
    const name = form.querySelector('input#login[name="login"]');
    const password = form.querySelector('input#password[type="password"][name="password"]');
    const submit = form.querySelector('input#submit_login[type="submit"][name="submit_login"]');
    if (form.action !== endpoint || form.method.toLowerCase() !== 'post'
        || (form.target && form.target !== '_self')
        || !name || !password || !submit || form.querySelectorAll('input[type="password"]').length !== 1
        || [name, password, submit].some((el) => el.form !== form || el.disabled || !el.getClientRects().length)
        || ['formaction', 'formmethod', 'formtarget'].some((attr) => submit.hasAttribute(attr))) return 'manual';
    if (!credentials) return 'login';
    name.value = credentials.username;
    password.value = credentials.password;
    form.requestSubmit(submit);
    return 'submitted';
  }
  if (credentials || document.querySelector('input[type="password"]')) return 'manual';
  if (/\b(?:live manuscripts\s*\(\s*0\s*\)|no (?:live |active )?manuscripts (?:found|to display)|you have no (?:live |active )?manuscripts)/i.test(text)) {
    return 'empty';
  }
  if (canOpenFolder && /\bAuthor Tasks\b/i.test(text)) {
    const folder = Array.from(document.querySelectorAll('a[href]')).find((a) =>
      /^(?:live|active|submitted) manuscripts(?:\s*\(\s*\d+\s*\))?$/i.test(a.textContent.trim().replace(/\s+/g, ' ')));
    if (folder) {
      const url = new URL(folder.href);
      if (url.origin + url.pathname !== endpoint || (folder.target && folder.target !== '_self')) return 'manual';
      location.assign(url.href);
      return 'opening';
    }
  }
  return 'inspect';
}

const manualNotice = '请切换到期刊标签页完成登录或验证，随后再查询。';
const pauseNotice = '自动登录未成功，已停止重试。请核对该刊的登录名和密码，或在官网完成密码重置。';

export async function readMtsWithLogin(account, cipher, onChallenge) {
  const site = natureMtsLoginSite(account.siteUrl);
  if (!site || account.portalId !== 'nature_mts' || !account.hasSecret || account.authMode !== 'credentials') {
    throw new PortalTransportError(ERROR_CODES.DISALLOWED_ORIGIN, '此入口未授权自动登录。');
  }
  const endpoint = site.endpoint;
  let tabId;
  let keepTab = false;
  let submitted = false;
  let openedFolder = false;
  let pendingDocument = '';
  const deadline = Date.now() + 30000;

  async function handOff() {
    keepTab = true;
    await onChallenge?.(account);
    throw new PortalTransportError(ERROR_CODES.HUMAN_CHALLENGE, manualNotice);
  }

  try {
    const created = await chrome.tabs.create({ url: endpoint, active: false });
    tabId = created.id;
    if (!tabId) throw new PortalTransportError(ERROR_CODES.NETWORK_ERROR, '未能打开期刊登录页。');
    while (Date.now() < deadline) {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status !== 'complete' || !tab.url || tab.url === 'about:blank') {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      const url = new URL(tab.url);
      if (url.origin + '/' !== site.siteUrl) {
        throw new PortalTransportError(ERROR_CODES.DISALLOWED_ORIGIN, '期刊跳转到了其他站点，已停止自动登录。请从官网手动登录。');
      }
      if (url.origin + url.pathname !== endpoint) return await handOff();
      const [page] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] }, func: inspectMtsLogin, args: [site.siteUrl, null, !openedFolder],
      });
      if (!page?.documentId) return await handOff();
      if (pendingDocument === page.documentId) {
        await new Promise((resolve) => setTimeout(resolve, 400));
        continue;
      }
      if (page.result === 'manual') return await handOff();
      if (page.result === 'rejected' || (submitted && page.result === 'login')) {
        throw new PortalTransportError(ERROR_CODES.INVALID_CREDENTIALS, pauseNotice);
      }
      if (page.result === 'login') {
        const secret = await cipher.getSecret('acct:' + account.id);
        if (!secret?.username || !secret.password || secret.siteUrl !== site.siteUrl) {
          throw new PortalTransportError(ERROR_CODES.INVALID_CREDENTIALS, '请为该期刊重新设置自动登录。');
        }
        pendingDocument = page.documentId;
        submitted = true;
        const [attempt] = await chrome.scripting.executeScript({
          target: { tabId, documentIds: [page.documentId] }, func: inspectMtsLogin,
          args: [site.siteUrl, { username: secret.username, password: secret.password }],
        });
        if (attempt?.result !== 'submitted') return await handOff();
      } else if (page.result === 'opening') {
        if (openedFolder) return await handOff();
        openedFolder = true;
        pendingDocument = page.documentId;
      } else if (page.result === 'empty') {
        return { records: [], submitted };
      } else {
        const result = await runInspectorOnTab(tabId);
        if (result?.portalId === 'nature_mts' && result.url === site.siteUrl && result.manuscripts?.length) {
          return { records: result.manuscripts, submitted };
        }
        if (result?.challengeDetected || result?.loginRequired) return await handOff();
        throw new PortalTransportError(ERROR_CODES.PARSE_ERROR,
          '未识别到期刊页面中的稿件。请在官网确认 Live Manuscripts 或 Researcher Home 中的记录。');
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    throw new PortalTransportError(ERROR_CODES.TIMEOUT, submitted
      ? '登录已提交，但等待官网响应超时。请打开官网确认登录状态。'
      : '期刊页面加载超时，未提交密码。请打开官网检查网络连接。');
  } catch (err) {
    if (err instanceof PortalTransportError) throw err;
    // Never copy a browser error containing session URLs into the sync log.
    throw new PortalTransportError(ERROR_CODES.NETWORK_ERROR, submitted
      ? '登录标签页已关闭或页面已变更，请在官网确认登录状态。'
      : '未能读取期刊登录页，未提交密码。请打开官网检查网络连接和扩展的网站访问权限。');
  } finally {
    if (!keepTab && tabId) await chrome.tabs.remove(tabId).catch(() => {});
  }
}
