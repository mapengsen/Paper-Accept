/**
 * Paper Accept — Minimized browser window authentication runner.
 * Used when a publisher's session cookie expires or requires full browser login
 * (WAF/JS challenge/form auth). Respects the strict credential origin allowlist
 * and brings the window forward if a CAPTCHA or 2FA prompt is detected.
 */

import { assertCredentialOriginAllowed, ERROR_CODES, PortalTransportError } from '../core/safe-fetch.js';

const activeAuthTabs = new Map(); // tabId -> { portalId, accountId, resolve }

export function isManagedAuthTab(tabId) {
  return activeAuthTabs.has(tabId);
}

/**
 * Checks whether the user is currently viewing a ScholarOne tab (so we avoid
 * kicking them out of an active shared IEEE ScholarOne session).
 */
export async function isUserActiveOnPortal(hostSuffix) {
  try {
    const tabs = await chrome.tabs.query({ active: true });
    return tabs.some((tab) => {
      if (!tab.url) return false;
      try {
        return new URL(tab.url).hostname.endsWith(hostSuffix);
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/**
 * Opens a minimized window to the portal login page, injects encrypted credentials
 * into the allowlisted origin only, and waits for authentication completion or
 * surfaces the window for human verification if CAPTCHA/2FA appears.
 */
export async function renewPortalSessionInWindow({
  account,
  secret,
  loginUrl,
  timeoutMs = 35000,
  onHumanChallenge = null,
}) {
  assertCredentialOriginAllowed(account.portalId, loginUrl);

  const win = await chrome.windows.create({
    url: loginUrl,
    state: 'minimized',
    focused: false,
  });

  const tabId = win.tabs?.[0]?.id;
  if (!tabId) {
    if (win.id) await chrome.windows.remove(win.id).catch(() => {});
    throw new PortalTransportError(ERROR_CODES.NETWORK_ERROR, 'Could not initialize auth tab.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let fillSent = false;

    const cleanup = async (closeWindow = true) => {
      activeAuthTabs.delete(tabId);
      chrome.tabs.onUpdated.removeListener(onTabUpdated);
      chrome.tabs.onRemoved.removeListener(onTabRemoved);
      clearTimeout(timer);
      if (closeWindow && win.id) {
        await chrome.windows.remove(win.id).catch(() => {});
      }
    };

    const finishOk = async () => {
      if (settled) return;
      settled = true;
      await cleanup(true);
      resolve({ ok: true });
    };

    const finishErr = async (err, keepOpen = false) => {
      if (settled) return;
      settled = true;
      await cleanup(!keepOpen);
      reject(err);
    };

    const timer = setTimeout(() => {
      finishErr(new PortalTransportError(ERROR_CODES.TIMEOUT, 'Background login window timed out.'), false);
    }, timeoutMs);

    const onTabRemoved = (removedId) => {
      if (removedId === tabId && !settled) {
        finishErr(new PortalTransportError(ERROR_CODES.AUTH_EXPIRED, 'Auth window closed before login completed.'), false);
      }
    };

    const onTabUpdated = async (updatedId, changeInfo, tab) => {
      if (updatedId !== tabId || changeInfo.status !== 'complete' || settled) return;
      const currentUrl = tab.url || '';

      // Detect if we landed on an authenticated dashboard URL
      if (fillSent && !/login|signin|auth|idp/i.test(currentUrl)) {
        await finishOk();
        return;
      }

      if (!fillSent && secret?.username && secret?.password) {
        try {
          assertCredentialOriginAllowed(account.portalId, currentUrl);
          fillSent = true;
          const resp = await chrome.tabs.sendMessage(tabId, {
            type: 'AP_AUTOFILL_LOGIN',
            portalId: account.portalId,
            username: secret.username,
            password: secret.password,
          });

          if (resp?.challengeDetected) {
            if (win.id) {
              await chrome.windows.update(win.id, { state: 'normal', focused: true }).catch(() => {});
            }
            if (onHumanChallenge) onHumanChallenge(account, currentUrl);
            await finishErr(
              new PortalTransportError(
                ERROR_CODES.HUMAN_CHALLENGE,
                'CAPTCHA or human verification required; please complete it in the opened window.'
              ),
              true
            );
          } else if (resp?.credentialRejected) {
            await finishErr(
              new PortalTransportError(
                ERROR_CODES.INVALID_CREDENTIALS,
                'Portal rejected saved username or password.'
              ),
              false
            );
          }
        } catch {
          // Content script may still be initializing; wait for next update or timeout
        }
      }
    };

    activeAuthTabs.set(tabId, { portalId: account.portalId, accountId: account.id });
    chrome.tabs.onUpdated.addListener(onTabUpdated);
    chrome.tabs.onRemoved.addListener(onTabRemoved);
  });
}
