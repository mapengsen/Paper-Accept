/**
 * Accept paper — Tab 4: Submission Portals, Accounts, Direct Trackers, and Custom Watches.
 */

import { PORTAL_CATALOG, getLiveSyncUrlsForAccount, getPortalMeta } from '../connectors/registry.js';
import { formatRelativeTime } from '../core/locale-engine.js';
import { escapeHtml, sendHubMessage, showToast } from './ui-kit.js';

export function renderPortalsTab(stage, ctx) {
  const { t, lang } = ctx.i18n;
  const isZh = lang.startsWith('zh');
  const accounts = ctx.state.accounts || [];
  const directTrackers = ctx.state.directTrackers || [];
  const customWatches = ctx.state.customWatches || [];
  const accountPortals = PORTAL_CATALOG.filter((p) => p.category === 'account');

  stage.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">🔗 ${escapeHtml(t('portalsTitle'))}</h1>
        <p class="page-subtitle">${escapeHtml(t('portalsSubtitle'))}</p>
      </div>
    </div>

    <div class="banner banner-info">
      <span>🔒 ${isZh
        ? '只读访问保障：扩展仅拉取稿件状态页面，绝不提交、修改或撤回稿件；账号密码经本机不可导出 AES-GCM 密钥加密，仅允许发送至所属平台域名白名单。'
        : 'Read-only guarantee: Accept paper only reads manuscript status pages, encrypts credentials locally with a non-extractable AES-GCM key, and enforces strict per-publisher login origin allowlists.'}</span>
    </div>

    <!-- Section 1: No-Login Direct Trackers -->
    <section class="card">
      <h2 style="font-size:16px;margin-bottom:12px;">⚡ ${escapeHtml(t('directTrackTitle'))}</h2>

      <div class="form-grid-3" style="margin-bottom:14px;">
        <form id="form-direct-elsevier" class="card" style="padding:14px;">
          <div style="font-weight:650;margin-bottom:6px;">Elsevier Track Your Submission</div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">
            ${isZh ? '粘贴确认邮件中的 Track 链接或 UUID，无需登录。' : 'Paste the Track link or UUID from your confirmation email.'}
          </div>
          <div class="field" style="margin-bottom:8px;">
            <input class="input" name="token" required placeholder="https://track.authorhub.elsevier.com/?uuid=...">
          </div>
          <div class="field" style="margin-bottom:10px;">
            <input class="input" name="label" placeholder="${isZh ? '备注标题（可选）' : 'Label (optional)'}">
          </div>
          <button type="submit" class="btn btn-primary btn-sm">${isZh ? '添加 Elsevier 追踪' : 'Add Elsevier Tracker'}</button>
        </form>

        <form id="form-direct-aps" class="card" style="padding:14px;">
          <div style="font-weight:650;margin-bottom:6px;">APS Physical Review</div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">
            ${isZh ? 'PRL / PRX / PRA–PRE：填稿件号和前三位作者之一的姓。' : 'PRL, PRX, PRA–PRE: Accession Code + Author Last Name.'}
          </div>
          <div class="field" style="margin-bottom:8px;">
            <input class="input" name="token" required placeholder="${isZh ? '稿件号 (如 LX12345)' : 'Accession Code (e.g. LX12345)'}">
          </div>
          <div class="field" style="margin-bottom:10px;">
            <input class="input" name="authorLastName" required placeholder="${isZh ? '作者姓 (Last Name)' : 'Author Last Name'}">
          </div>
          <button type="submit" class="btn btn-primary btn-sm">${isZh ? '添加 APS 追踪' : 'Add APS Tracker'}</button>
        </form>

        <form id="form-direct-iop" class="card" style="padding:14px;">
          <div style="font-weight:650;margin-bottom:6px;">IOP Publishing</div>
          <div style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">
            ${isZh ? 'JPCM / Nanotechnology 等：输入稿件号。' : 'JPCM, Nanotechnology, etc.: Manuscript ID.'}
          </div>
          <div class="field" style="margin-bottom:8px;">
            <input class="input" name="token" required placeholder="${isZh ? 'IOP 稿件号' : 'IOP Manuscript ID'}">
          </div>
          <div class="field" style="margin-bottom:10px;">
            <input class="input" name="label" placeholder="${isZh ? '备注标题（可选）' : 'Label (optional)'}">
          </div>
          <button type="submit" class="btn btn-primary btn-sm">${isZh ? '添加 IOP 追踪' : 'Add IOP Tracker'}</button>
        </form>
      </div>

      ${directTrackers.length ? `
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${directTrackers.map((tr) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);">
              <div>
                <strong>${escapeHtml(tr.kind.toUpperCase())}</strong>
                <span class="chip mono" style="margin-left:6px;">${escapeHtml(tr.token)}</span>
                ${tr.authorLastName ? `<span class="chip">${escapeHtml(tr.authorLastName)}</span>` : ''}
                ${tr.label ? `<span style="margin-left:6px;color:var(--text-secondary);">${escapeHtml(tr.label)}</span>` : ''}
                <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
                  ${isZh ? '上次同步' : 'Last checked'}: ${escapeHtml(formatRelativeTime(tr.lastCheckedAt, lang))}
                  ${tr.lastError ? `<span style="color:var(--danger);margin-left:8px;">⚠ ${escapeHtml(tr.lastError)}</span>` : ''}
                </div>
              </div>
              <div class="actions-row">
                <button type="button" class="btn btn-sm" data-sync-direct="${escapeHtml(tr.id)}">↻ ${escapeHtml(t('syncNow'))}</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-direct="${escapeHtml(tr.id)}">${escapeHtml(t('deleteBtn'))}</button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section>

    <!-- Section 2: Account & Session Portals -->
    <section class="card" style="margin-top:16px;">
      <h2 style="font-size:16px;margin-bottom:12px;">🏛 ${escapeHtml(t('accountPortalsTitle'))}</h2>

      <form id="form-add-account" class="form-grid" style="margin-bottom:16px;padding:14px;background:var(--surface-muted);border-radius:var(--radius-sm);">
        <div class="field">
          <label>${isZh ? '投稿平台 *' : 'Submission Platform *'}</label>
          <select class="select" name="portalId" id="acct-portal-select">
            ${accountPortals.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('')}
          </select>
        </div>

        <div class="field">
          <label>${isZh ? '站点网址（ScholarOne / EM / PaperCept / AIP / SIAM 填写具体期刊地址）' : 'Portal / Journal Site URL'}</label>
          <input class="input" type="url" name="siteUrl" id="acct-site-url" placeholder="https://mc.manuscriptcentral.com/tpami-cs">
        </div>

        <div class="field">
          <label>${isZh ? '显示名称（可选）' : 'Display Label (optional)'}</label>
          <input class="input" name="label" placeholder="${isZh ? '如：IEEE TPAMI 账号' : 'e.g. IEEE TPAMI'}">
        </div>

        <div class="field">
          <label>${isZh ? '连接方式' : 'Auth Mode'}</label>
          <select class="select" name="authMode" id="acct-auth-mode">
            <option value="credentials">${isZh ? '自动登录（加密保存账号密码）' : 'Auto-login (encrypted credentials)'}</option>
            <option value="session">${isZh ? '复用浏览器已登录会话（不存密码）' : 'Reuse browser login session (no password)'}</option>
          </select>
        </div>

        <div class="field" id="acct-user-wrap">
          <label>${isZh ? '账号 / 邮箱 / PIN' : 'Username / Email / PIN'}</label>
          <input class="input" name="username" autocomplete="off">
        </div>

        <div class="field" id="acct-pass-wrap">
          <label>${isZh ? '密码（仅本机 AES-GCM 加密存储）' : 'Password (encrypted locally with AES-GCM)'}</label>
          <input class="input" type="password" name="password" autocomplete="new-password">
        </div>

        <div class="span-2 actions-row" style="justify-content:space-between;">
          <span id="acct-portal-hint" style="font-size:12px;color:var(--text-muted);"></span>
          <div class="actions-row">
            <a class="btn btn-sm" id="acct-open-login-link" href="https://mc.manuscriptcentral.com/" target="_blank" rel="noopener noreferrer">
              ${isZh ? '打开官网登录 ↗' : 'Open Portal Login ↗'}
            </a>
            <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(t('saveAndVerify'))}</button>
          </div>
        </div>
      </form>

      ${accounts.length ? `
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${accounts.map((a) => {
            const meta = getPortalMeta(a.portalId);
            const openUrl = getLiveSyncUrlsForAccount(a)[0] || a.siteUrl || meta?.defaultLoginUrl || '';
            const countBadge = Number.isFinite(a.lastSyncedCount)
              ? `<span class="chip ${a.lastSyncedCount > 0 ? 'chip-verified' : ''}">${isZh ? `已获取 ${a.lastSyncedCount} 篇` : `${a.lastSyncedCount} paper(s)`}</span>`
              : '';
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border:1px solid var(--border);border-radius:var(--radius-sm);">
                <div style="min-width:0;">
                  <div style="font-weight:650;">${escapeHtml(a.label || meta?.name || a.portalId)}</div>
                  <div style="font-size:12px;color:var(--text-secondary);display:flex;gap:8px;flex-wrap:wrap;margin-top:3px;">
                    <span class="chip">${escapeHtml(meta?.name || a.portalId)}</span>
                    ${a.username ? `<span class="chip">${escapeHtml(a.username)}</span>` : ''}
                    <span class="chip">${a.hasSecret ? (isZh ? '🔐 已加密存储凭据' : '🔐 Encrypted credentials') : (isZh ? '🍪 会话模式' : '🍪 Session mode')}</span>
                    ${countBadge}
                  </div>
                  ${openUrl ? `<div class="mono" style="color:var(--text-muted);margin-top:3px;">${escapeHtml(openUrl)}</div>` : ''}
                  <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
                    ${isZh ? '上次同步' : 'Last checked'}: ${escapeHtml(formatRelativeTime(a.lastCheckedAt, lang))}
                    ${a.credentialRejected ? `<div style="color:var(--danger);margin-top:3px;">⛔ ${escapeHtml(t('credentialRejectedTip'))}</div>` : ''}
                    ${!a.credentialRejected && a.lastError ? `<div style="color:var(--warn);margin-top:3px;">⚠ ${escapeHtml(a.lastError)}</div>` : ''}
                  </div>
                </div>
                <div class="actions-row" style="flex-shrink:0;">
                  ${openUrl ? `<a class="btn btn-sm" href="${escapeHtml(openUrl)}" target="_blank" rel="noopener noreferrer">${isZh ? '打开官网' : 'Open'} ↗</a>` : ''}
                  <button type="button" class="btn btn-sm btn-soft" data-sync-acct="${escapeHtml(a.id)}">↻ ${escapeHtml(t('syncNow'))}</button>
                  <button type="button" class="btn btn-sm btn-danger" data-del-acct="${escapeHtml(a.id)}">${escapeHtml(t('deleteBtn'))}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : `
        <p style="color:var(--text-muted);margin:0;">${isZh ? '尚未连接任何账号平台。可在上方添加，或直接登录 MDPI / Wiley / Springer Nature / ScholarOne 网站后自动识别。' : 'No portals connected yet. Add one above or sign in on a supported publisher site to auto-capture.'}</p>
      `}
    </section>

    <!-- Section 3: Universal Detector Custom Watches -->
    <section class="card" style="margin-top:16px;">
      <h2 style="font-size:16px;margin-bottom:8px;">🌐 ${escapeHtml(t('customSitesTitle'))}</h2>
      <p style="font-size:12.5px;color:var(--text-secondary);margin:0 0 12px;">
        ${isZh ? '打开任意投稿网站的稿件列表页（如 Editorial Manager、OJS、eJournalPress、学会投稿系统），点击浏览器工具栏上的 Accept paper 图标即可一键识别并追踪。' : 'Open any submission portal manuscript list (Editorial Manager, OJS, eJournalPress, etc.) and click the Accept paper toolbar icon to track automatically.'}
      </p>
      ${customWatches.length ? `
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${customWatches.map((w) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);">
              <div>
                <strong>${escapeHtml(w.title)}</strong>
                <span class="chip" style="margin-left:6px;">${w.hasHostPermission ? (isZh ? '后台自动同步' : 'Background sync') : (isZh ? '打开页面时更新' : 'Updates on visit')}</span>
                <div class="mono" style="color:var(--text-muted);margin-top:2px;">${escapeHtml(w.url)}</div>
              </div>
              <div class="actions-row">
                <a class="btn btn-sm" href="${escapeHtml(w.url)}" target="_blank" rel="noopener noreferrer">↗</a>
                <button type="button" class="btn btn-sm" data-sync-watch="${escapeHtml(w.id)}">↻</button>
                <button type="button" class="btn btn-sm btn-danger" data-del-watch="${escapeHtml(w.id)}">${escapeHtml(t('deleteBtn'))}</button>
              </div>
            </div>
          `).join('')}
        </div>
      ` : `<p style="color:var(--text-muted);margin:0;">${isZh ? '暂无自定义捕获网站。' : 'No custom watched websites yet.'}</p>`}
    </section>
  `;

  // Dynamic form hint updates
  const portalSelect = stage.querySelector('#acct-portal-select');
  const siteUrlInput = stage.querySelector('#acct-site-url');
  const hintSpan = stage.querySelector('#acct-portal-hint');
  const openLoginLink = stage.querySelector('#acct-open-login-link');
  const authModeSelect = stage.querySelector('#acct-auth-mode');

  const syncPortalFormHints = () => {
    const meta = getPortalMeta(portalSelect.value);
    if (!meta) return;
    siteUrlInput.placeholder = meta.siteUrlPlaceholder || meta.defaultLoginUrl;
    siteUrlInput.required = Boolean(meta.needsSiteUrl);
    if (meta.needsSiteUrl) {
      // Never pre-fill bare root domains like mc.manuscriptcentral.com/ which redirect externally
      if (siteUrlInput.value === meta.defaultLoginUrl) {
        siteUrlInput.value = '';
      }
      hintSpan.textContent = isZh
        ? `请填写具体期刊投稿网址（例如 ${meta.siteUrlPlaceholder}），或打开该期刊作者中心后点工具栏图标一键接入。`
        : `Enter your journal-specific URL (e.g. ${meta.siteUrlPlaceholder}), or click the toolbar icon on its Author Center.`;
    } else {
      if (!siteUrlInput.value) siteUrlInput.value = meta.defaultLoginUrl;
      hintSpan.textContent = `${isZh ? '代表期刊/会议' : 'Examples'}: ${meta.examples}`;
    }
    openLoginLink.href = meta.defaultLoginUrl;
  };
  portalSelect?.addEventListener('change', () => {
    const meta = getPortalMeta(portalSelect.value);
    if (meta) {
      siteUrlInput.value = meta.needsSiteUrl ? '' : meta.defaultLoginUrl;
    }
    syncPortalFormHints();
  });
  syncPortalFormHints();

  const toggleCredFields = () => {
    const show = authModeSelect.value === 'credentials';
    stage.querySelector('#acct-user-wrap').style.display = show ? 'flex' : 'none';
    stage.querySelector('#acct-pass-wrap').style.display = show ? 'flex' : 'none';
  };
  authModeSelect?.addEventListener('change', toggleCredFields);
  toggleCredFields();

  // Direct tracker forms
  for (const kind of ['elsevier', 'aps', 'iop']) {
    stage.querySelector(`#form-direct-${kind}`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      const resp = await sendHubMessage({
        type: 'AP_SAVE_DIRECT_TRACKER',
        tracker: { kind, ...data },
        syncNow: true,
      });
      if (resp?.ok) {
        showToast(isZh ? `已添加 ${kind.toUpperCase()} 追踪` : `Added ${kind.toUpperCase()} tracker`);
        await ctx.reload();
      } else {
        showToast(resp?.error || 'Failed', 'error');
      }
    });
  }

  // Account form
  stage.querySelector('#form-add-account')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = Object.fromEntries(fd.entries());
    const meta = getPortalMeta(data.portalId);
    const rawUrl = String(data.siteUrl || '').trim();
    if (meta?.needsSiteUrl) {
      try {
        const u = new URL(rawUrl);
        const seg = u.pathname.split('/').filter(Boolean)[0];
        if ((u.hostname.endsWith('manuscriptcentral.com') || u.hostname.endsWith('editorialmanager.com')) && !seg) {
          showToast(
            isZh
              ? `请填写具体期刊投稿网址（例如 ${meta.siteUrlPlaceholder}），不要只填根域名。`
              : `Please enter the journal-specific URL (e.g. ${meta.siteUrlPlaceholder}), not just the root domain.`,
            'error'
          );
          return;
        }
      } catch {
        showToast(isZh ? '请填写有效的具体期刊投稿网址。' : 'Please enter a valid journal portal URL.', 'error');
        return;
      }
    }
    const resp = await sendHubMessage({
      type: 'AP_SAVE_PORTAL_ACCOUNT',
      account: {
        portalId: data.portalId,
        label: data.label || meta?.name || data.portalId,
        siteUrl: data.siteUrl || meta?.defaultLoginUrl || '',
        username: data.username || '',
        authMode: data.authMode,
      },
      password: data.authMode === 'credentials' ? (data.password || '') : '',
      verifyNow: true,
    });
    if (resp?.ok) {
      showToast(
        resp.syncResult?.ok
          ? (isZh ? `连接成功，已同步 ${resp.syncResult.count} 篇稿件` : `Connected (${resp.syncResult.count} manuscript(s))`)
          : (isZh ? `账号已加密保存（${resp.syncResult?.error || '请在官网登录后重试'}）` : `Saved (${resp.syncResult?.error || 'sign in on portal once'})`)
      );
      await ctx.reload();
    } else {
      showToast(resp?.error || 'Save failed', 'error');
    }
  });

  // Action buttons
  stage.querySelectorAll('[data-sync-direct]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const resp = await sendHubMessage({ type: 'AP_SYNC_DIRECT_TRACKER', trackerId: btn.dataset.syncDirect });
      showToast(resp?.ok ? (isZh ? '已更新' : 'Updated') : (resp?.error || 'Error'), resp?.ok ? 'info' : 'error');
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-del-direct]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sendHubMessage({ type: 'AP_DELETE_DIRECT_TRACKER', trackerId: btn.dataset.delDirect });
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-sync-acct]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = isZh ? '同步中...' : 'Syncing...';
      try {
        const resp = await sendHubMessage({ type: 'AP_SYNC_ACCOUNT', accountId: btn.dataset.syncAcct });
        if (resp?.ok) {
          if (resp.count > 0) {
            showToast(isZh ? `同步成功：已获取 ${resp.count} 篇稿件！` : `Synced ${resp.count} manuscript(s)!`);
          } else {
            showToast(resp.notice || (isZh ? '未识别到稿件，请先点击「打开官网」确认已登录。' : 'No manuscripts found; verify you are signed in on the portal.'), 'error');
          }
        } else {
          showToast(resp?.error || 'Sync failed', 'error');
        }
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        await ctx.reload();
      }
    });
  });

  stage.querySelectorAll('[data-del-acct]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sendHubMessage({ type: 'AP_DELETE_PORTAL_ACCOUNT', accountId: btn.dataset.delAcct });
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-sync-watch]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const resp = await sendHubMessage({ type: 'AP_SYNC_CUSTOM_WATCH', watchId: btn.dataset.syncWatch });
      showToast(resp?.ok ? (isZh ? `已更新（${resp.count} 篇）` : `Synced ${resp.count} paper(s)`) : (resp?.error || 'Error'), resp?.ok ? 'info' : 'error');
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-del-watch]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sendHubMessage({ type: 'AP_DELETE_CUSTOM_WATCH', watchId: btn.dataset.delWatch });
      await ctx.reload();
    });
  });
}
