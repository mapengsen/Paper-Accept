/**
 * Accept paper — Live Chrome Tab / Minimized-Window SPA Reader.
 *
 * Modern publisher portals (Springer Nature researcher.nature.com / SNAPP,
 * Wiley Author Services, IEEE Research Exchange, Elsevier Track) are JS-rendered
 * SPAs with SSO redirects that plain Service Worker fetch() cannot hydrate.
 *
 * This module:
 *  1) First inspects any already-open tab matching the target portal (instant, zero flicker).
 *  2) Otherwise opens a temporary minimized browser window to the portal's dashboard URL,
 *     waits for SSO redirects & SPA DOM hydration, runs the page inspector inside that tab,
 *     and cleanly closes the window once manuscripts (or a login wall) are detected.
 */

import { ERROR_CODES, PortalTransportError } from '../core/safe-fetch.js';

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runInspectorOnTab(tabId) {
  try {
    const resp = await chrome.tabs.sendMessage(tabId, { type: 'AP_INSPECT_CURRENT_PAGE' });
    if (resp?.ok) return resp;
  } catch {
    // Content script not injected on this tab yet; inject dynamically
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['src/injected/page-inspector.js'],
    });
    const resp = await chrome.tabs.sendMessage(tabId, { type: 'AP_INSPECT_CURRENT_PAGE' });
    if (resp?.ok) return resp;
  } catch {
    return null;
  }
  return null;
}

/**
 * Checks whether the user already has an open tab for the portal host/path.
 */
async function findOpenPortalTab(targetUrls) {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return null;
  const hostSet = new Set();
  for (const u of targetUrls) {
    try {
      hostSet.add(new URL(u).hostname.toLowerCase());
    } catch {
      // Ignore invalid URL
    }
  }
  if (!hostSet.size) return null;

  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || !tab.url) continue;
      try {
        const parsed = new URL(tab.url);
        if (hostSet.has(parsed.hostname.toLowerCase())) {
          return tab;
        }
      } catch {
        // Ignore non-http tabs
      }
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Inspects a live rendered portal page (either an already-open tab or a
 * temporary minimized browser window) and returns extracted manuscripts or
 * raises AUTH_EXPIRED / HUMAN_CHALLENGE with actionable guidance.
 */
export async function inspectPortalInLiveTab({
  portalId,
  urls,
  timeoutMs = 22000,
}) {
  if (typeof chrome === 'undefined' || !chrome.windows?.create) {
    return { manuscripts: [], loginRequired: false, usedLiveTab: false };
  }

  const candidateUrls = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
  if (!candidateUrls.length) {
    return { manuscripts: [], loginRequired: false, usedLiveTab: false };
  }

  // Step 1: Try an already-open matching browser tab first (zero window flicker!)
  const existingTab = await findOpenPortalTab(candidateUrls);
  if (existingTab?.id) {
    const existingResult = await runInspectorOnTab(existingTab.id);
    if (existingResult?.manuscripts?.length > 0) {
      return {
        manuscripts: existingResult.manuscripts.map((m) => ({ ...m, portalId: portalId || m.portalId })),
        loginRequired: false,
        usedLiveTab: true,
        sourceUrl: existingResult.url || existingTab.url,
      };
    }
  }

  // Step 2: Open a temporary minimized window to hydrate SSO + SPA DOM
  const primaryUrl = candidateUrls[0];
  let win = null;
  try {
    win = await chrome.windows.create({
      url: primaryUrl,
      state: 'minimized',
      focused: false,
    });
    const tabId = win.tabs?.[0]?.id;
    if (!tabId) {
      return { manuscripts: [], loginRequired: false, usedLiveTab: true };
    }

    const deadline = Date.now() + timeoutMs;
    let lastResult = null;
    let settledCompleteAt = 0;

    while (Date.now() < deadline) {
      await waitMs(900);
      let tabInfo;
      try {
        tabInfo = await chrome.tabs.get(tabId);
      } catch {
        // Tab was closed externally
        break;
      }

      const currentUrl = tabInfo.url || '';
      if (tabInfo.status === 'complete') {
        if (!settledCompleteAt) settledCompleteAt = Date.now();
        const inspected = await runInspectorOnTab(tabId);
        if (inspected) {
          lastResult = inspected;

          if (inspected.manuscripts?.length > 0) {
            return {
              manuscripts: inspected.manuscripts.map((m) => ({ ...m, portalId: portalId || m.portalId })),
              loginRequired: false,
              usedLiveTab: true,
              sourceUrl: inspected.url || currentUrl,
            };
          }

          if (inspected.challengeDetected) {
            throw new PortalTransportError(
              ERROR_CODES.HUMAN_CHALLENGE,
              '该网站触发了人机验证/验证码，请先在浏览器中正常打开并登录一次。',
              { url: currentUrl }
            );
          }

          // Give SSO redirects ~2.5s after page load before concluding login wall
          if (inspected.loginRequired && Date.now() - settledCompleteAt >= 2200) {
            throw new PortalTransportError(
              ERROR_CODES.AUTH_EXPIRED,
              '未检测到已登录会话：请先点击右侧 ↗ 打开官网完成登录，再点击「立即查询」。',
              { url: currentUrl }
            );
          }

          // If page explicitly reports zero submissions ("No submissions yet") after full hydration
          if (inspected.explicitEmpty && Date.now() - settledCompleteAt >= 2800) {
            return {
              manuscripts: [],
              loginRequired: false,
              explicitEmpty: true,
              usedLiveTab: true,
              sourceUrl: inspected.url || currentUrl,
            };
          }

          // After 7.5s on a fully loaded non-login page with still 0 records, stop waiting
          if (Date.now() - settledCompleteAt >= 7500) {
            break;
          }
        }
      }
    }

    if (lastResult?.loginRequired) {
      throw new PortalTransportError(
        ERROR_CODES.AUTH_EXPIRED,
        '未检测到已登录会话：请先点击右侧 ↗ 打开官网完成登录，再点击「立即查询」。',
        { url: lastResult.url || primaryUrl }
      );
    }

    return {
      manuscripts: [],
      loginRequired: false,
      usedLiveTab: true,
      sourceUrl: lastResult?.url || primaryUrl,
    };
  } finally {
    if (win?.id) {
      await chrome.windows.remove(win.id).catch(() => {});
    }
  }
}
