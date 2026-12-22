import { natureMtsLoginSite } from '../connectors/nature-mts.js';
import { closeModal, escapeHtml, openModal, sendHubMessage, showToast } from './ui-kit.js';

export function showMtsResult(result, isZh) {
  if (!result?.ok) {
    showToast(result?.error || (isZh ? '已保存，请在官网确认登录状态。' : 'Saved. Check the journal website.'), 'error');
    return;
  }
  const login = result.loginSubmitted
    ? (isZh ? '已自动登录' : 'Signed in automatically')
    : (isZh ? '已复用当前登录，密码将在下次登录时使用' : 'Using the existing session. The saved login will be used when needed.');
  const count = isZh ? `查到 ${result.count} 篇稿件` : `Found ${result.count} manuscripts.`;
  showToast(isZh ? login + '，' + count : login + ' ' + count);
}

export function openNatureLogin(account, ctx) {
  const site = natureMtsLoginSite(account?.siteUrl);
  if (!site || account.portalId !== 'nature_mts') return;
  const isZh = ctx.i18n.lang.startsWith('zh');
  openModal({
    title: site.journal + (isZh ? ' · 自动登录' : ' · Automatic sign-in'),
    bodyHtml: `
      <form id="mts-login-form" class="form-grid" autocomplete="off">
        <div class="span-2">
          <strong class="mono">${escapeHtml(site.siteUrl)}</strong>
          <p style="font-size:13px;color:var(--text-secondary);margin:8px 0 0;">
            ${isZh
              ? '账号和密码在本机加密保存，仅用于该期刊。插件会优先复用当前登录，过期后自动登录并查询稿件。验证码、双重验证或密码重置需要你在官网完成。'
              : 'Your login is encrypted locally for this journal only. The extension reuses your session and signs in again when needed. Complete verification or password resets on the journal website.'}
          </p>
        </div>
        <div class="field span-2">
          <label for="mts-login-name">${isZh ? '期刊登录名（Login Name）' : 'Journal login name'}</label>
          <input class="input" id="mts-login-name" name="username" required autocomplete="off" spellcheck="false" maxlength="100">
        </div>
        <div class="field span-2">
          <label for="mts-login-password">${isZh ? '密码' : 'Password'}</label>
          <input class="input" id="mts-login-password" name="password" type="password" required autocomplete="new-password" maxlength="100">
        </div>
        <div class="span-2 actions-row" style="justify-content:flex-end;">
          ${account.hasSecret ? `<button type="button" class="btn btn-danger" data-forget-login>${isZh ? '忘记密码并停用' : 'Forget login'}</button>` : ''}
          <button type="submit" class="btn btn-primary">${isZh ? '保存并查稿' : 'Save and check'}</button>
        </div>
      </form>`,
    onMount(body) {
      const form = body.querySelector('#mts-login-form');
      const { username, password } = form.elements;
      const submit = form.querySelector('button[type="submit"]');
      const forget = form.querySelector('[data-forget-login]');
      username.focus();
      const update = async (forgetLogin) => {
        if (submit.disabled) return;
        const label = submit.textContent;
        submit.disabled = true;
        if (forget) forget.disabled = true;
        submit.textContent = isZh ? '处理中…' : 'Working…';
        const request = {
          type: 'AP_SAVE_PORTAL_ACCOUNT', forgetLogin, verifyNow: !forgetLogin,
          account: {
            id: account.id, portalId: 'nature_mts', siteUrl: site.siteUrl,
            authMode: forgetLogin ? 'session' : 'credentials', username: forgetLogin ? '' : username.value.trim(),
          },
          password: forgetLogin ? '' : password.value,
        };
        password.value = '';
        try {
          const response = await sendHubMessage(request);
          if (!response?.ok) throw new Error(response?.error || 'Save failed');
          if (body.isConnected) closeModal();
          if (forgetLogin) showToast(isZh ? '已删除该刊保存的登录信息，恢复会话模式。' : 'Login removed. Session mode restored.');
          else showMtsResult(response.syncResult, isZh);
          await ctx.reload();
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          submit.disabled = false;
          submit.textContent = label;
          if (forget) forget.disabled = false;
        }
      };
      form.addEventListener('submit', (event) => { event.preventDefault(); return update(false); });
      forget?.addEventListener('click', () => update(true));
    },
  });
}
