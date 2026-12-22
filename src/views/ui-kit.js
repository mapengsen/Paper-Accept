/**
 * Paper Accept — Shared UI utilities, messaging bridge, theme manager,
 * HTML escaping, file download, modal, and toast helpers.
 */

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sendHubMessage(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (response) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

export function applyTheme(themePref = 'system') {
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const resolved = themePref === 'dark' || (themePref === 'system' && prefersDark)
    ? 'dark'
    : 'light';
  document.documentElement.dataset.theme = resolved;
}

export function showToast(message, type = 'info') {
  let stack = document.getElementById('ap-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'ap-toast-stack';
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const toast = document.createElement('div');
  toast.className = `toast ${type === 'error' ? 'error' : ''}`;
  toast.textContent = message;
  stack.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3600);
}

export function openModal({ title, bodyHtml, onMount }) {
  closeModal();
  const backdrop = document.createElement('div');
  backdrop.id = 'ap-modal-backdrop';
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true">
      <div class="modal-head">
        <h3>${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-sm" id="ap-modal-close">✕</button>
      </div>
      <div id="ap-modal-body">${bodyHtml}</div>
    </div>
  `;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  document.body.appendChild(backdrop);
  backdrop.querySelector('#ap-modal-close')?.addEventListener('click', closeModal);
  if (onMount) onMount(backdrop.querySelector('#ap-modal-body'));
}

export function closeModal() {
  document.getElementById('ap-modal-backdrop')?.remove();
}

export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function ensureOriginPermission(urlStr) {
  try {
    const url = new URL(urlStr);
    // Chrome host match patterns apply across ports, including local Ollama.
    const origin = `${url.protocol}//${url.hostname}/*`;
    const already = await chrome.permissions.contains({ origins: [origin] });
    if (already) return true;
    return await chrome.permissions.request({ origins: [origin] });
  } catch {
    return false;
  }
}

export function renderStagePill(stage, t) {
  const safe = stage || 'unknown';
  return `<span class="pill stage-${escapeHtml(safe)}">${escapeHtml(t(`stage_${safe}`))}</span>`;
}

export function renderTierPill(fitTier, t) {
  const safe = ['reach', 'target', 'safe'].includes(fitTier) ? fitTier : 'target';
  return `<span class="pill tier-${safe}">${escapeHtml(t(`tier_${safe}`))}</span>`;
}
