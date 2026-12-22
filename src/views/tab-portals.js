/**
 * Paper Accept — Tab 4: Submission Portals, Accounts, Direct Trackers, and Custom Watches.
 */

import { PORTAL_CATALOG, getLiveSyncUrlsForAccount, getPortalMeta } from '../connectors/registry.js';
import { PREPRINT_SITES } from '../connectors/preprints.js';
import { accountMatchesSearch, accountSiteKey, JOURNAL_SITES } from '../connectors/journal-sites.js';
import { MTS_JOURNALS, natureMtsSite, natureMtsLoginSite } from '../connectors/nature-mts.js';
import { openNatureLogin, showMtsResult } from './nature-login.js';
import { formatRelativeTime } from '../core/locale-engine.js';
import { needsScholarOneJournal, scholarOneTarget, SCHOLARONE_SITE_REQUIRED } from '../core/scholarone-url.js';
import { ensureOriginPermission, escapeHtml, sendHubMessage, showToast } from './ui-kit.js';
import { addJournalsButton, bindAddJournals } from './journal-enrollment.js';

let journalQuery = '';

export function renderPortalsTab(stage, ctx) {
  const { t, lang } = ctx.i18n;
  const isZh = lang.startsWith('zh');
  const accounts = ctx.state.accounts || [];
  const directTrackers = ctx.state.directTrackers || [];
  const customWatches = ctx.state.customWatches || [];
  const accountPortals = PORTAL_CATALOG.filter((p) => p.category === 'account');
  const missingJournal = isZh ? '已暂停同步，请在上方添加具体期刊网址。' : 'Sync paused. Add the journal-specific URL above.';

  stage.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">🔗 ${escapeHtml(t('portalsTitle'))}</h1>
        <p class="page-subtitle">${escapeHtml(t('portalsSubtitle'))}</p>
      </div>
      ${addJournalsButton(isZh)}
    </div>

    <div class="banner banner-info">
      <span>🔒 ${isZh
        ? '只读访问保障：扩展仅拉取稿件状态页面，绝不提交、修改或撤回稿件；账号密码经本机不可导出 AES-GCM 密钥加密，仅允许发送至所属平台域名白名单。'
        : 'Read-only guarantee: Paper Accept only reads manuscript status pages, encrypts credentials locally with a non-extractable AES-GCM key, and enforces strict per-publisher login origin allowlists.'}</span>
    </div>

    <section class="card" style="margin-bottom:16px;">
      <h2 style="font-size:16px;margin:0 0 10px;">${isZh ? '预印本追踪' : 'Preprint tracking'} · arXiv / bioRxiv</h2>
      <form id="form-direct-preprint" class="actions-row">
        <input class="input" name="token" required style="flex:1;min-width:240px;"
          aria-label="arXiv ID / bioRxiv DOI / URL"
          placeholder="${isZh ? '粘贴公开链接、arXiv 编号或 bioRxiv DOI' : 'Paste a public URL, arXiv ID or bioRxiv DOI'}">
        <button type="submit" class="btn btn-primary">${isZh ? '追踪最新版本' : 'Track latest version'}</button>
      </form>
      <div class="actions-row" style="margin-top:12px;">
        <span style="font-size:13px;color:var(--text-secondary);">${isZh
          ? '我的投稿 · 登录后打开投稿列表，插件会读取当前状态。'
          : 'My submissions · Sign in and open your submission list to read its status.'}</span>
        ${Object.values(PREPRINT_SITES).map((s) => `
          <a class="btn btn-sm" href="${s.dashboard}" target="_blank" rel="noopener noreferrer">${s.name} · ${s.section} ↗</a>
        `).join('')}
      </div>
    </section>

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
                <strong>${escapeHtml(PREPRINT_SITES[tr.kind]?.name || tr.kind.toUpperCase())}</strong>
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
          <label>${isZh ? '投稿站点或具体期刊网址' : 'Portal / Journal Site URL'}</label>
          <input class="input" type="url" name="siteUrl" id="acct-site-url" placeholder="https://mc.manuscriptcentral.com/tpami-cs">
          <datalist id="nature-journals">
            ${Object.entries(MTS_JOURNALS).map(([slug, name]) => `<option value="https://mts-${slug}.nature.com/">${escapeHtml(name)}</option>`).join('')}
          </datalist>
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
            <a class="btn btn-sm" id="acct-open-login-link" target="_blank" rel="noopener noreferrer">
              ${isZh ? '打开官网登录 ↗' : 'Open Portal Login ↗'}
            </a>
            <button type="submit" class="btn btn-primary btn-sm">${escapeHtml(t('saveAndVerify'))}</button>
          </div>
        </div>
      </form>

      ${accounts.length ? `
        <div class="actions-row">
          <input id="journal-search" type="search" class="input" style="flex:1;min-width:240px;" value="${escapeHtml(journalQuery)}"
            aria-label="${isZh ? '搜索投稿入口' : 'Search submission sites'}"
            placeholder="${isZh ? '搜索期刊、简称或平台（NM、NC、NMI…）' : 'Journal, abbreviation or platform (NM, NC, NMI…)'}">
          <span id="journal-count" class="chip" aria-live="polite"></span>
        </div>
        <p style="font-size:12.5px;color:var(--text-secondary);margin:10px 0;">
          ${isZh ? 'Nature 期刊可逐刊「设置自动登录」并查稿。也可以手动登录官网，打开 Author Tasks → Live Manuscripts 或稿件详情。'
            : 'Set up automatic sign-in per Nature journal, or sign in manually and open Author Tasks → Live Manuscripts or a manuscript detail page.'}
        </p>
        <div class="journal-list">
          ${accounts.map((a) => {
            const meta = getPortalMeta(a.portalId);
            const site = JOURNAL_SITES.get(accountSiteKey(a.portalId, a.siteUrl));
            const paused = needsScholarOneJournal(a.siteUrl, a.portalId);
            const mtsLogin = a.portalId === 'nature_mts' && natureMtsLoginSite(a.siteUrl);
            const openUrl = paused ? '' : getLiveSyncUrlsForAccount(a)[0];
            const lastError = mtsLogin && a.lastError === 'Failed to fetch'
              ? (isZh ? '上次未能连接投稿页。请核对登录信息后重新查询。' : 'The previous check could not reach the journal. Review your login and try again.')
              : a.lastError;
            const loginLabel = mtsLogin && a.hasSecret
              ? (a.credentialRejected || a.catalogPending ? (isZh ? '自动登录暂停' : 'Auto sign-in paused') : (isZh ? '🔐 自动登录' : '🔐 Auto sign-in'))
              : a.hasSecret ? (isZh ? '🔐 已加密存储凭据' : '🔐 Encrypted credentials') : (isZh ? '🍪 会话模式' : '🍪 Session mode');
            const countBadge = a.catalogPending && !a.hasSecret
              ? `<span class="chip">${isZh ? '待连接' : 'Pending'}</span>`
              : Number.isFinite(a.lastSyncedCount)
              ? `<span class="chip ${a.lastSyncedCount > 0 ? 'chip-verified' : ''}">${isZh ? `已获取 ${a.lastSyncedCount} 篇` : `${a.lastSyncedCount} paper(s)`}</span>`
              : '';
            return `
              <div class="journal-account">
                <div style="min-width:0;">
                  <div style="font-weight:650;">${escapeHtml(a.label || meta?.name || a.portalId)}</div>
                  ${site?.journals.length && site.journals.join(' / ') !== a.label
                    ? `<div style="font-size:12px;color:var(--text-secondary)">${escapeHtml(site.journals.join(' / '))}</div>` : ''}
                  <div style="font-size:12px;color:var(--text-secondary);display:flex;gap:8px;flex-wrap:wrap;margin-top:3px;">
                    <span class="chip">${escapeHtml(meta?.name || a.portalId)}</span>
                    ${a.username ? `<span class="chip">${escapeHtml(a.username)}</span>` : ''}
                    <span class="chip">${loginLabel}</span>
                    ${countBadge}
                  </div>
                  ${openUrl ? `<div class="mono" style="color:var(--text-muted);margin-top:3px;">${escapeHtml(openUrl)}</div>` : ''}
                  <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
                    ${isZh ? '上次同步' : 'Last checked'}: ${escapeHtml(formatRelativeTime(a.lastCheckedAt, lang))}
                    ${a.credentialRejected ? `<div style="color:var(--danger);margin-top:3px;">⛔ ${escapeHtml((mtsLogin && a.lastError) || t('credentialRejectedTip'))}</div>` : ''}
                    ${paused ? `<div style="color:var(--warn);">${missingJournal}</div>`
                      : !a.credentialRejected && lastError ? `<div style="color:var(--warn);margin-top:3px;">⚠ ${escapeHtml(lastError)}</div>` : ''}
                  </div>
                </div>
                <div class="actions-row journal-actions">
                  ${mtsLogin ? `<button type="button" class="btn btn-sm ${a.hasSecret ? '' : 'btn-primary'}" data-mts-login="${escapeHtml(a.id)}">${a.hasSecret
                    ? (isZh ? '管理登录' : 'Manage login') : (isZh ? '设置自动登录' : 'Set up auto sign-in')}</button>` : ''}
                  ${openUrl ? `<a class="btn btn-sm" href="${escapeHtml(openUrl)}" target="_blank" rel="noopener noreferrer">${a.catalogPending ? (isZh ? '打开官网登录' : 'Sign in') : (isZh ? '打开官网' : 'Open')} ↗</a>` : ''}
                  ${paused ? '' : `<button type="button" class="btn btn-sm btn-soft" data-sync-acct="${escapeHtml(a.id)}">↻ ${escapeHtml(t('syncNow'))}</button>`}
                  <button type="button" class="btn btn-sm btn-danger" data-del-acct="${escapeHtml(a.id)}">${escapeHtml(t('deleteBtn'))}</button>
                </div>
              </div>
            `;
          }).join('')}
          <p id="journal-empty" hidden>${isZh ? '未找到匹配入口，可在上方添加期刊网址。' : 'No matching site. Add a journal URL above.'}</p>
        </div>
      ` : `
        <p style="color:var(--text-muted);margin:0;">${isZh ? '尚未连接任何账号平台。可在上方添加，或直接登录 MDPI / Wiley / Springer Nature / ScholarOne 网站后自动识别。' : 'No portals connected yet. Add one above or sign in on a supported publisher site to auto-capture.'}</p>
      `}
    </section>

    <!-- Section 3: Universal Detector Custom Watches -->
    <section class="card" style="margin-top:16px;">
      <h2 style="font-size:16px;margin-bottom:8px;">🌐 ${escapeHtml(t('customSitesTitle'))}</h2>
      <p style="font-size:12.5px;color:var(--text-secondary);margin:0 0 12px;">
        ${isZh ? '打开任意投稿网站的稿件列表页（如 Editorial Manager、OJS、eJournalPress、学会投稿系统），点击浏览器工具栏上的 Paper Accept 图标即可一键识别并追踪。' : 'Open any submission portal manuscript list (Editorial Manager, OJS, eJournalPress, etc.) and click the Paper Accept toolbar icon to track automatically.'}
      </p>
      ${customWatches.length ? `
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${customWatches.map((w) => {
            const paused = needsScholarOneJournal(w.url);
            return `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);">
              <div>
                <strong>${escapeHtml(w.title)}</strong>
                <span class="chip" style="margin-left:6px;">${paused ? missingJournal : w.hasHostPermission ? (isZh ? '后台自动同步' : 'Background sync') : (isZh ? '打开页面时更新' : 'Updates on visit')}</span>
                <div class="mono" style="color:var(--text-muted);margin-top:2px;">${escapeHtml(w.url)}</div>
              </div>
              <div class="actions-row">
                ${paused ? '' : `
                  <a class="btn btn-sm" href="${escapeHtml(w.url)}" target="_blank" rel="noopener noreferrer">↗</a>
                  <button type="button" class="btn btn-sm" data-sync-watch="${escapeHtml(w.id)}">↻</button>`}
                <button type="button" class="btn btn-sm btn-danger" data-del-watch="${escapeHtml(w.id)}">${escapeHtml(t('deleteBtn'))}</button>
              </div>
            </div>
          `;
          }).join('')}
        </div>
      ` : `<p style="color:var(--text-muted);margin:0;">${isZh ? '暂无自定义捕获网站。' : 'No custom watched websites yet.'}</p>`}
    </section>
  `;

  // Dynamic form hint updates
  bindAddJournals(stage, ctx);
  const search = stage.querySelector('#journal-search');
  if (search) {
    const rows = stage.querySelectorAll('.journal-account');
    const filterAccounts = () => {
      journalQuery = search.value;
      let visible = 0;
      rows.forEach((row, i) => {
        row.hidden = !accountMatchesSearch(accounts[i], journalQuery);
        if (!row.hidden) visible++;
      });
      stage.querySelector('#journal-empty').hidden = visible > 0;
      stage.querySelector('#journal-count').textContent = isZh
        ? `${visible} / ${accounts.length} 个入口` : `${visible} / ${accounts.length} sites`;
    };
    search.addEventListener('input', filterAccounts);
    filterAccounts();
  }

  const portalSelect = stage.querySelector('#acct-portal-select');
  const siteUrlInput = stage.querySelector('#acct-site-url');
  const hintSpan = stage.querySelector('#acct-portal-hint');
  const openLoginLink = stage.querySelector('#acct-open-login-link');
  const authModeSelect = stage.querySelector('#acct-auth-mode');

  const updateLoginLink = () => {
    const portal = getPortalMeta(portalSelect.value);
    if (portal.id === 'scholarone') {
      const url = scholarOneTarget(siteUrlInput.value)?.siteUrl;
      openLoginLink.style.display = url ? '' : 'none';
      if (url) openLoginLink.href = url;
      else openLoginLink.removeAttribute('href');
      return;
    }
    openLoginLink.style.display = '';
    openLoginLink.href = portal.id === 'nature_mts'
      ? natureMtsSite(siteUrlInput.value)?.endpoint || portal.defaultLoginUrl
      : portal.defaultLoginUrl;
  };
  siteUrlInput.addEventListener('input', updateLoginLink);

  const syncPortalFormHints = () => {
    const meta = getPortalMeta(portalSelect.value);
    if (!meta) return;
    siteUrlInput.placeholder = meta.siteUrlPlaceholder || meta.defaultLoginUrl;
    siteUrlInput.required = Boolean(meta.needsSiteUrl);
    authModeSelect.value = meta.authMode;
    authModeSelect.disabled = Boolean(PREPRINT_SITES[meta.id]);
    siteUrlInput.readOnly = authModeSelect.disabled;
    siteUrlInput.removeAttribute('list');
    if (PREPRINT_SITES[meta.id]) {
      siteUrlInput.value = meta.defaultLoginUrl;
      hintSpan.textContent = isZh ? '请在官网打开 ' + meta.examples + '，然后保存并验证。' : 'Open ' + meta.examples + ' before saving.';
    } else if (meta.id === 'nature_mts') {
      siteUrlInput.setAttribute('list', 'nature-journals');
      hintSpan.textContent = isZh
        ? '从网址下拉列表选择期刊。选择「自动登录」可为该刊加密保存登录名和密码。'
        : 'Pick a journal URL. Choose auto-login to save the login for that journal only.';
    } else if (meta.needsSiteUrl) {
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
    updateLoginLink();
  };
  portalSelect?.addEventListener('change', () => {
    const meta = getPortalMeta(portalSelect.value);
    if (meta) {
      siteUrlInput.value = meta.needsSiteUrl ? '' : meta.defaultLoginUrl;
    }
    syncPortalFormHints();
    toggleCredFields();
  });
  syncPortalFormHints();

  const toggleCredFields = () => {
    const show = authModeSelect.value === 'credentials';
    stage.querySelector('#acct-user-wrap').style.display = show ? 'flex' : 'none';
    stage.querySelector('#acct-pass-wrap').style.display = show ? 'flex' : 'none';
  };
  authModeSelect?.addEventListener('change', toggleCredFields);
  toggleCredFields();

  // AGU's journal-specific domain is covered by optional host access.
  const canReadSite = async (url) => {
    if (!url?.startsWith('https://aguadvances-submit.agu.org/')) return true;
    if (await ensureOriginPermission(url)) return true;
    showToast(isZh ? '需要该投稿站点的读取权限才能同步。' : 'Allow access to this submission site to sync.', 'error');
    return false;
  };

  // Direct tracker forms
  for (const kind of ['preprint', 'elsevier', 'aps', 'iop']) {
    stage.querySelector(`#form-direct-${kind}`)?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const data = Object.fromEntries(fd.entries());
      const submit = e.target.querySelector('button[type=submit]');
      submit.disabled = true;
      const resp = await sendHubMessage({
        type: 'AP_SAVE_DIRECT_TRACKER',
        tracker: { kind, ...data },
        syncNow: true,
      }).finally(() => { submit.disabled = false; });
      if (resp?.ok) {
        const name = PREPRINT_SITES[resp.tracker?.kind]?.name || kind.toUpperCase();
        if (resp.syncResult?.ok === false) {
          showToast((isZh ? '已保存，查询失败 · ' : 'Saved, check failed · ') + resp.syncResult.error, 'error');
        } else {
          showToast(isZh ? `已添加 ${name} 追踪` : `Added ${name} tracker`);
        }
        await ctx.reload();
      } else if (resp?.code === 'INVALID_PREPRINT' && isZh) {
        showToast('请填写 arXiv 或 bioRxiv 的公开链接、arXiv 编号或 bioRxiv DOI。', 'error');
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
    if (needsScholarOneJournal(rawUrl, data.portalId)) {
      showToast(isZh ? SCHOLARONE_SITE_REQUIRED : 'Enter the full ScholarOne journal URL, including the journal code.', 'error');
      return;
    }
    const mts = meta?.id === 'nature_mts' ? natureMtsSite(rawUrl) : null;
    if (meta?.id === 'nature_mts' && !mts) {
      showToast(isZh ? '请选择有效的 Nature 投稿网址。' : 'Pick a valid Nature MTS URL.', 'error');
      return;
    }
    const autoMts = mts && data.authMode === 'credentials';
    if (autoMts && (!natureMtsLoginSite(rawUrl) || !data.username?.trim() || !data.password)) {
      showToast(isZh ? '请从列表选择期刊并填写登录名和密码。' : 'Choose a listed journal and enter its login name and password.', 'error');
      return;
    }
    if (meta?.needsSiteUrl) {
      try {
        const u = new URL(rawUrl);
        const seg = u.pathname.split('/').filter(Boolean)[0];
        if (u.hostname.endsWith('editorialmanager.com') && !seg) {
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
    if (!await canReadSite(rawUrl)) return;
    if (autoMts) e.target.elements.password.value = '';
    const resp = await sendHubMessage({
      type: 'AP_SAVE_PORTAL_ACCOUNT',
      account: {
        portalId: data.portalId,
        label: data.label || mts?.journal || meta?.name || data.portalId,
        siteUrl: mts?.siteUrl || data.siteUrl || meta?.defaultLoginUrl || '',
        username: data.authMode === 'credentials' ? (data.username || '') : '',
        authMode: data.authMode || meta.authMode,
      },
      password: data.authMode === 'credentials' ? (data.password || '') : '',
      verifyNow: true,
    });
    if (resp?.ok && autoMts) {
      showMtsResult(resp.syncResult, isZh);
      await ctx.reload();
    } else if (resp?.ok) {
      showToast(
        resp.syncResult?.ok
          ? (isZh ? `连接成功，已同步 ${resp.syncResult.count} 篇稿件` : `Connected (${resp.syncResult.count} manuscript(s))`)
          : (isZh ? `已保存入口（${resp.syncResult?.error || '请在官网登录后重试'}）` : `Saved (${resp.syncResult?.error || 'sign in on portal once'})`)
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

  stage.querySelectorAll('[data-mts-login]').forEach((btn) => {
    btn.addEventListener('click', () => openNatureLogin(accounts.find((a) => a.id === btn.dataset.mtsLogin), ctx));
  });

  stage.querySelectorAll('[data-sync-acct]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const account = accounts.find((a) => a.id === btn.dataset.syncAcct);
      if (!await canReadSite(account?.siteUrl)) return;
      btn.disabled = true;
      btn.textContent = isZh ? '同步中...' : 'Syncing...';
      try {
        const resp = await sendHubMessage({ type: 'AP_SYNC_ACCOUNT', accountId: btn.dataset.syncAcct });
        if (resp?.ok) {
          if (resp.confirmedEmpty) {
            showToast(resp.notice);
          } else if (resp.count > 0) {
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
      const result = await sendHubMessage({ type: 'AP_DELETE_PORTAL_ACCOUNT', accountId: btn.dataset.delAcct });
      if (!result?.ok) showToast(result?.error || 'Delete failed', 'error');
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
