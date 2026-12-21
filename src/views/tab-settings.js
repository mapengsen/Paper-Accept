/**
 * Accept paper — Tab 5: LLM API Settings, General Preferences, Encrypted Backup, and Logs.
 */

import { LLM_PROVIDER_PRESETS } from '../core/schema.js';
import {
  downloadTextFile,
  ensureOriginPermission,
  escapeHtml,
  sendHubMessage,
  showToast,
} from './ui-kit.js';

export function renderSettingsTab(stage, ctx) {
  const { t, lang } = ctx.i18n;
  const isZh = lang.startsWith('zh');
  const prefs = ctx.state.preferences || {};
  const llmState = ctx.state.llmProfiles || { activeId: null, profiles: [] };
  const logs = ctx.state.syncLogs || [];

  stage.innerHTML = `
    <div class="page-header">
      <div>
        <h1 class="page-title">⚙️ ${escapeHtml(t('settingsTitle'))}</h1>
      </div>
    </div>

    <!-- Section 1: LLM API Configuration -->
    <section class="card">
      <h2 style="font-size:16.5px;margin-bottom:6px;">🤖 ${escapeHtml(t('llmSectionTitle'))}</h2>
      <p style="font-size:12.5px;color:var(--text-secondary);margin:0 0 14px;">
        ${isZh
          ? 'API Key 使用本机 WebCrypto AES-GCM 加密存储，仅直接发往您填写的大模型接口地址，不经过任何第三方中转服务器。'
          : 'Your API key is encrypted locally via WebCrypto AES-GCM and sent directly from your browser to the provider endpoint you configure.'}
      </p>

      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;" id="llm-preset-strip">
        ${LLM_PROVIDER_PRESETS.map((p) => `
          <span class="chip chip-clickable" data-preset="${escapeHtml(p.id)}">${escapeHtml(p.label)}</span>
        `).join('')}
      </div>

      <form id="llm-profile-form" class="form-grid" style="padding:14px;background:var(--surface-muted);border-radius:var(--radius-sm);">
        <input type="hidden" name="id" id="llm-id">
        <input type="hidden" name="provider" id="llm-provider" value="deepseek">

        <div class="field">
          <label>${isZh ? '配置名称' : 'Profile Name'}</label>
          <input class="input" name="name" id="llm-name" required value="DeepSeek" placeholder="My DeepSeek / OpenAI">
        </div>

        <div class="field">
          <label>${isZh ? '接口协议' : 'API Protocol'}</label>
          <select class="select" name="protocol" id="llm-protocol">
            <option value="openai">OpenAI Compatible (/v1/chat/completions)</option>
            <option value="anthropic">Anthropic Claude (/v1/messages)</option>
            <option value="gemini">Google Gemini (generateContent)</option>
          </select>
        </div>

        <div class="field span-2">
          <label>API Base URL *</label>
          <input class="input mono" type="url" name="baseUrl" id="llm-base-url" required value="https://api.deepseek.com/v1" placeholder="https://api.openai.com/v1">
        </div>

        <div class="field">
          <label>Model Name *</label>
          <input class="input mono" name="model" id="llm-model" required value="deepseek-chat" placeholder="gpt-4o-mini / deepseek-chat / claude-sonnet-4-20250514">
          <div id="llm-model-chips" style="display:flex;gap:5px;flex-wrap:wrap;margin-top:4px;"></div>
        </div>

        <div class="field">
          <label>API Key * ${isZh ? '（本地 Ollama 可留空）' : '(leave blank for local Ollama)'}</label>
          <input class="input mono" type="password" name="apiKey" id="llm-api-key" autocomplete="new-password" placeholder="sk-...">
        </div>

        <div class="span-2 actions-row" style="justify-content:space-between;">
          <span id="llm-test-result" style="font-size:12.5px;color:var(--text-secondary);"></span>
          <div class="actions-row">
            <button type="button" class="btn btn-sm" id="llm-test-btn">🔌 ${escapeHtml(t('llmTestBtn'))}</button>
            <button type="submit" class="btn btn-ai btn-sm">💾 ${escapeHtml(t('llmSaveBtn'))}</button>
          </div>
        </div>
      </form>

      ${llmState.profiles.length ? `
        <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px;">
          ${llmState.profiles.map((p) => {
            const isActive = p.id === llmState.activeId;
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 14px;border:1px solid ${isActive ? 'var(--ai)' : 'var(--border)'};background:${isActive ? 'var(--ai-soft)' : 'transparent'};border-radius:var(--radius-sm);">
                <div>
                  <strong>${escapeHtml(p.name)}</strong>
                  ${isActive ? `<span class="pill stage-accepted" style="margin-left:6px;">${isZh ? '当前启用' : 'Active'}</span>` : ''}
                  <span class="chip mono" style="margin-left:6px;">${escapeHtml(p.model)}</span>
                  <div class="mono" style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">
                    ${escapeHtml(p.protocol)} · ${escapeHtml(p.baseUrl)} · ${p.hasApiKey ? '🔐 API Key saved' : 'No key'}
                  </div>
                </div>
                <div class="actions-row">
                  ${!isActive ? `<button type="button" class="btn btn-sm btn-ai-soft" data-use-llm="${escapeHtml(p.id)}">${isZh ? '设为默认' : 'Set Active'}</button>` : ''}
                  <button type="button" class="btn btn-sm" data-edit-llm="${escapeHtml(p.id)}">${isZh ? '编辑' : 'Edit'}</button>
                  <button type="button" class="btn btn-sm btn-danger" data-del-llm="${escapeHtml(p.id)}">${escapeHtml(t('deleteBtn'))}</button>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      ` : ''}
    </section>

    <!-- Section 2: General & Background Polling -->
    <section class="card" style="margin-top:16px;">
      <h2 style="font-size:16px;margin-bottom:12px;">🛠 ${escapeHtml(t('generalSectionTitle'))}</h2>
      <div class="form-grid-3">
        <div class="field">
          <label>${isZh ? '界面语言' : 'Language'}</label>
          <select class="select" id="pref-language">
            <option value="auto" ${prefs.language === 'auto' ? 'selected' : ''}>${isZh ? '跟随浏览器' : 'Follow Browser'}</option>
            <option value="zh-CN" ${prefs.language === 'zh-CN' ? 'selected' : ''}>简体中文</option>
            <option value="en" ${prefs.language === 'en' ? 'selected' : ''}>English</option>
          </select>
        </div>

        <div class="field">
          <label>${isZh ? '外观主题' : 'Theme'}</label>
          <select class="select" id="pref-theme">
            <option value="system" ${prefs.theme === 'system' ? 'selected' : ''}>${isZh ? '跟随系统' : 'System'}</option>
            <option value="light" ${prefs.theme === 'light' ? 'selected' : ''}>${isZh ? '浅色' : 'Light'}</option>
            <option value="dark" ${prefs.theme === 'dark' ? 'selected' : ''}>${isZh ? '深色' : 'Dark'}</option>
          </select>
        </div>

        <div class="field">
          <label>${isZh ? '后台自动查询频率' : 'Background Polling Interval'}</label>
          <select class="select" id="pref-poll">
            <option value="1" ${Number(prefs.pollIntervalHours) === 1 ? 'selected' : ''}>${isZh ? '每 1 小时' : 'Every 1 hour'}</option>
            <option value="4" ${Number(prefs.pollIntervalHours) === 4 ? 'selected' : ''}>${isZh ? '每 4 小时（推荐）' : 'Every 4 hours (recommended)'}</option>
            <option value="12" ${Number(prefs.pollIntervalHours) === 12 ? 'selected' : ''}>${isZh ? '每 12 小时' : 'Every 12 hours'}</option>
            <option value="24" ${Number(prefs.pollIntervalHours) === 24 ? 'selected' : ''}>${isZh ? '每 24 小时' : 'Every 24 hours'}</option>
            <option value="0" ${Number(prefs.pollIntervalHours) === 0 ? 'selected' : ''}>${isZh ? '仅手动刷新' : 'Manual only'}</option>
          </select>
        </div>
      </div>

      <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:14px;">
        <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" id="pref-notif" ${prefs.notificationsEnabled ? 'checked' : ''}>
          <span>${isZh ? '稿件状态变化时发送桌面通知' : 'Send desktop notification on status change'}</span>
        </label>
        <label style="display:inline-flex;align-items:center;gap:8px;cursor:pointer;">
          <input type="checkbox" id="pref-capture-login" ${prefs.captureLoginsEnabled ? 'checked' : ''}>
          <span>${isZh ? '在支持的投稿网站登录时自动记住加密账号' : 'Auto-capture encrypted credentials when signing into supported portals'}</span>
        </label>
      </div>
    </section>

    <!-- Section 3: Encrypted Backup & Wipe -->
    <section class="card" style="margin-top:16px;">
      <h2 style="font-size:16px;margin-bottom:8px;">📦 ${escapeHtml(t('backupSectionTitle'))}</h2>
      <p style="font-size:12.5px;color:var(--text-secondary);margin:0 0 12px;">
        ${isZh
          ? '备份文件采用 PBKDF2-SHA256 + AES-GCM-256 加密，包含全部稿件时间线、目标选刊收藏、AI 推荐记录、投稿账号及大模型 API Key。请牢记备份密码（无法找回）。'
          : 'Backups are encrypted with PBKDF2-SHA256 + AES-GCM-256 and include manuscripts, timelines, wishlist, AI history, portal credentials, and LLM API keys.'}
      </p>

      <div class="actions-row">
        <button type="button" class="btn btn-primary btn-sm" id="btn-export-backup">🔒 ${escapeHtml(t('exportBackupBtn'))}</button>
        <label class="btn btn-sm" style="cursor:pointer;">
          📂 ${escapeHtml(t('importBackupBtn'))}
          <input type="file" id="input-import-backup" accept=".json,.acceptpaper" style="display:none;">
        </label>
        <button type="button" class="btn btn-sm btn-danger" id="btn-wipe-all" style="margin-left:auto;">🗑 ${escapeHtml(t('wipeAllBtn'))}</button>
      </div>
    </section>

    <!-- Section 4: Sync Logs -->
    <section class="card" style="margin-top:16px;">
      <details>
        <summary style="cursor:pointer;font-weight:650;">📜 ${escapeHtml(t('logsSectionTitle'))} (${logs.length})</summary>
        <div style="margin-top:10px;max-height:260px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;">
          ${logs.length ? logs.map((l) => `
            <div class="mono" style="font-size:11.5px;color:${l.level === 'error' ? 'var(--danger)' : l.level === 'warn' ? 'var(--warn)' : 'var(--text-secondary)'};">
              [${new Date(l.at).toLocaleTimeString()}] [${escapeHtml(l.scope)}] ${escapeHtml(l.message)}
            </div>
          `).join('') : `<div style="color:var(--text-muted);font-size:12px;">${isZh ? '暂无日志。' : 'No logs yet.'}</div>`}
        </div>
      </details>
    </section>
  `;

  // Populate suggested model chips helper
  const renderModelChips = (presetId) => {
    const preset = LLM_PROVIDER_PRESETS.find((p) => p.id === presetId);
    const wrap = stage.querySelector('#llm-model-chips');
    if (!wrap) return;
    wrap.innerHTML = (preset?.suggestedModels || [])
      .map((m) => `<span class="chip chip-clickable mono" data-pick-model="${escapeHtml(m)}">${escapeHtml(m)}</span>`)
      .join('');
    wrap.querySelectorAll('[data-pick-model]').forEach((chip) => {
      chip.addEventListener('click', () => {
        stage.querySelector('#llm-model').value = chip.dataset.pickModel;
      });
    });
  };
  renderModelChips('deepseek');

  // Provider preset clicks
  stage.querySelectorAll('[data-preset]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const preset = LLM_PROVIDER_PRESETS.find((p) => p.id === chip.dataset.preset);
      if (!preset) return;
      stage.querySelector('#llm-id').value = '';
      stage.querySelector('#llm-provider').value = preset.id;
      stage.querySelector('#llm-name').value = preset.label;
      stage.querySelector('#llm-protocol').value = preset.protocol;
      stage.querySelector('#llm-base-url').value = preset.baseUrl;
      stage.querySelector('#llm-model').value = preset.defaultModel;
      renderModelChips(preset.id);
    });
  });

  // Edit existing profile
  stage.querySelectorAll('[data-edit-llm]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = llmState.profiles.find((item) => item.id === btn.dataset.editLlm);
      if (!p) return;
      stage.querySelector('#llm-id').value = p.id;
      stage.querySelector('#llm-provider').value = p.provider || 'custom';
      stage.querySelector('#llm-name').value = p.name;
      stage.querySelector('#llm-protocol').value = p.protocol || 'openai';
      stage.querySelector('#llm-base-url').value = p.baseUrl;
      stage.querySelector('#llm-model').value = p.model;
      stage.querySelector('#llm-api-key').value = '';
      stage.querySelector('#llm-api-key').placeholder = p.hasApiKey
        ? (isZh ? '留空保持已保存的 API Key，或粘贴新 Key 替换' : 'Leave blank to keep existing key')
        : 'sk-...';
      renderModelChips(p.provider || 'custom');
    });
  });

  // Test LLM connection
  stage.querySelector('#llm-test-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const resultEl = stage.querySelector('#llm-test-result');
    const profile = {
      id: stage.querySelector('#llm-id').value || undefined,
      name: stage.querySelector('#llm-name').value.trim(),
      provider: stage.querySelector('#llm-provider').value,
      protocol: stage.querySelector('#llm-protocol').value,
      baseUrl: stage.querySelector('#llm-base-url').value.trim(),
      model: stage.querySelector('#llm-model').value.trim(),
    };
    const apiKey = stage.querySelector('#llm-api-key').value.trim();

    await ensureOriginPermission(profile.baseUrl);
    btn.disabled = true;
    resultEl.textContent = isZh ? '正在测试连接...' : 'Testing connection...';
    try {
      const resp = await sendHubMessage({ type: 'AP_TEST_LLM', profile, apiKey });
      if (!resp?.ok) throw new Error(resp?.error || 'Connection failed');
      resultEl.style.color = 'var(--ok)';
      resultEl.textContent = `✓ ${isZh ? '连接成功' : 'Connected'} (${resp.latencyMs}ms) · ${resp.replyPreview}`;
    } catch (err) {
      resultEl.style.color = 'var(--danger)';
      resultEl.textContent = `✕ ${err.message}`;
    } finally {
      btn.disabled = false;
    }
  });

  // Save LLM profile
  stage.querySelector('#llm-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const data = Object.fromEntries(fd.entries());
    await ensureOriginPermission(data.baseUrl);

    const existing = llmState.profiles.find((p) => p.id === data.id);
    const resp = await sendHubMessage({
      type: 'AP_SAVE_LLM_PROFILE',
      profile: {
        id: data.id || undefined,
        name: data.name,
        provider: data.provider,
        protocol: data.protocol,
        baseUrl: data.baseUrl,
        model: data.model,
        hasApiKey: Boolean(data.apiKey) || Boolean(existing?.hasApiKey),
      },
      apiKey: data.apiKey,
      makeActive: true,
    });
    if (resp?.ok) {
      showToast(isZh ? '大模型 API 配置已加密保存并启用！' : 'LLM profile encrypted & saved!');
      await ctx.reload();
    } else {
      showToast(resp?.error || 'Failed to save LLM profile', 'error');
    }
  });

  stage.querySelectorAll('[data-use-llm]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sendHubMessage({ type: 'AP_SET_ACTIVE_LLM', profileId: btn.dataset.useLlm });
      await ctx.reload();
    });
  });

  stage.querySelectorAll('[data-del-llm]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await sendHubMessage({ type: 'AP_DELETE_LLM_PROFILE', profileId: btn.dataset.delLlm });
      await ctx.reload();
    });
  });

  // General preferences
  const bindPref = (sel, key, transform = (v) => v) => {
    stage.querySelector(sel)?.addEventListener('change', async (e) => {
      const raw = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      await sendHubMessage({ type: 'AP_SAVE_PREFERENCES', patch: { [key]: transform(raw) } });
      await ctx.reload();
    });
  };
  bindPref('#pref-language', 'language');
  bindPref('#pref-theme', 'theme');
  bindPref('#pref-poll', 'pollIntervalHours', Number);
  bindPref('#pref-notif', 'notificationsEnabled');
  bindPref('#pref-capture-login', 'captureLoginsEnabled');

  // Encrypted backup export
  stage.querySelector('#btn-export-backup')?.addEventListener('click', async () => {
    const passphrase = prompt(isZh ? '请设定备份加密密码（至少 6 位，请牢记）：' : 'Set backup encryption passphrase (min 6 chars):');
    if (!passphrase) return;
    if (passphrase.length < 6) {
      showToast(isZh ? '密码长度不能少于 6 位' : 'Passphrase must be at least 6 characters', 'error');
      return;
    }
    const resp = await sendHubMessage({ type: 'AP_EXPORT_ENCRYPTED_BACKUP', passphrase });
    if (resp?.ok) {
      downloadTextFile(`accept-paper-backup-${new Date().toISOString().slice(0, 10)}.json`, resp.archiveText, 'application/json');
      showToast(isZh ? '已导出加密备份文件' : 'Encrypted backup downloaded');
    } else {
      showToast(resp?.error || 'Export failed', 'error');
    }
  });

  // Encrypted backup import
  stage.querySelector('#input-import-backup')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const passphrase = prompt(isZh ? '请输入该备份文件的解密密码：' : 'Enter passphrase to decrypt backup:');
    if (!passphrase) return;
    const archiveText = await file.text();
    const resp = await sendHubMessage({ type: 'AP_IMPORT_ENCRYPTED_BACKUP', archiveText, passphrase });
    if (resp?.ok) {
      showToast(isZh ? '已从加密备份成功恢复全部数据！' : 'Backup restored successfully!');
      await ctx.reload();
    } else {
      showToast(resp?.error || 'Restore failed', 'error');
    }
  });

  // Wipe all data
  stage.querySelector('#btn-wipe-all')?.addEventListener('click', async () => {
    const confirmed = confirm(
      isZh
        ? '警告：此操作将永久删除本机所有稿件记录、加密账号、大模型 API Key 和收藏清单。确定继续吗？'
        : 'Warning: This permanently wipes all tracked manuscripts, encrypted credentials, LLM API keys, and saved venues. Continue?'
    );
    if (!confirmed) return;
    await sendHubMessage({ type: 'AP_WIPE_ALL_DATA' });
    showToast(isZh ? '已清除全部本地数据' : 'All local data wiped');
    await ctx.reload();
  });
}
