/**
 * Paper Accept — Live Chrome Tab / Minimized-Window SPA Reader.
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
import { accountSiteKey } from '../connectors/journal-sites.js';
import { authorPortal, PREPRINT_SITES } from '../connectors/preprints.js';
import { mergeMtsPages } from '../connectors/nature-mts.js';

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runInspectorOnTab(tabId) {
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
async function findOpenPortalTabs(portalId, targetUrls) {
  if (typeof chrome === 'undefined' || !chrome.tabs?.query) return [];
  const hostSet = new Set();
  for (const u of targetUrls) {
    try {
      hostSet.add(new URL(u).hostname.toLowerCase());
    } catch {
      // Ignore invalid URL
    }
  }
  if (!hostSet.size) return [];

  try {
    const tabs = await chrome.tabs.query({});
    return tabs.filter((tab) => {
      if (!tab.id || !tab.url) return false;
      try {
        const parsed = new URL(tab.url);
        if (PREPRINT_SITES[portalId]) return authorPortal(parsed) === portalId;
        return hostSet.has(parsed.hostname.toLowerCase())
          && targetUrls.some((url) => accountSiteKey(portalId, url) === accountSiteKey(portalId, tab.url));
      } catch {
        return false;
      }
    });
  } catch {
    return [];
  }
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
  const authorPage = PREPRINT_SITES[portalId];
  if (typeof chrome === 'undefined' || (!authorPage && portalId !== 'nature_mts' && !chrome.windows?.create)) {
    return { manuscripts: [], loginRequired: false, usedLiveTab: false };
  }

  const candidateUrls = (Array.isArray(urls) ? urls : [urls]).filter(Boolean);
  if (!candidateUrls.length) {
    return { manuscripts: [], loginRequired: false, usedLiveTab: false };
  }

  // Step 1: Try an already-open matching browser tab first (zero window flicker!)
  const existingTabs = await findOpenPortalTabs(portalId, candidateUrls);
  const mtsRows = [];
  if (portalId === 'nature_mts') existingTabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  for (const existingTab of existingTabs) {
    const existingResult = await runInspectorOnTab(existingTab.id);
    if (authorPage && existingResult?.portalId !== portalId) continue;
    if (portalId === 'nature_mts') {
      if (existingResult?.portalId === portalId &&
          accountSiteKey(portalId, existingResult.url) === accountSiteKey(portalId, existingTab.url)) {
        mtsRows.push(...(existingResult.manuscripts || []));
      }
      continue;
    }
    if (existingResult?.manuscripts?.length > 0) {
      return {
        manuscripts: existingResult.manuscripts.map((m) => ({ ...m, portalId: portalId || m.portalId })),
        loginRequired: false,
        usedLiveTab: true,
        sourceUrl: existingResult.url || existingTab.url,
      };
    }
  }

  if (authorPage) return { manuscripts: [], loginRequired: false, usedLiveTab: existingTabs.length > 0 };
  // Step 2: Open a temporary minimized window to hydrate SSO + SPA DOM
  if (portalId === 'nature_mts') {
    // MTS requires a journal-specific author session, not the SNAPP SSO flow.
    return { manuscripts: mergeMtsPages(mtsRows), loginRequired: false, usedLiveTab: existingTabs.length > 0 };
  }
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
