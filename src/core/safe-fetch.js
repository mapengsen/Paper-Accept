/**
 * Paper Accept — Safe HTTP transport with credential-origin allowlist
 * and bot-challenge / login-wall detection.
 */

import { PORTAL_CREDENTIAL_ORIGINS } from './schema.js';
import { scholarOneTarget, SCHOLARONE_SITE_REQUIRED } from './scholarone-url.js';

export class PortalTransportError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'PortalTransportError';
    this.code = code;
    this.details = details;
  }
}

export const ERROR_CODES = Object.freeze({
  DISALLOWED_ORIGIN: 'DISALLOWED_ORIGIN',
  AUTH_EXPIRED: 'AUTH_EXPIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  HUMAN_CHALLENGE: 'HUMAN_CHALLENGE',
  RATE_LIMITED: 'RATE_LIMITED',
  NETWORK_ERROR: 'NETWORK_ERROR',
  PORTAL_REDIRECT: 'PORTAL_REDIRECT',
  TIMEOUT: 'TIMEOUT',
  PARSE_ERROR: 'PARSE_ERROR',
  PERMISSION_REQUIRED: 'PERMISSION_REQUIRED',
});

/**
 * Verifies that a target URL's origin is strictly permitted for credentials
 * belonging to the specified publisher portal.
 */
export function isCredentialOriginAllowed(portalId, targetUrl) {
  const patterns = PORTAL_CREDENTIAL_ORIGINS[portalId];
  if (!patterns || !patterns.length) return false;
  try {
    const origin = new URL(targetUrl).origin;
    return patterns.some((re) => re.test(origin));
  } catch {
    return false;
  }
}

export function assertCredentialOriginAllowed(portalId, targetUrl) {
  if (!isCredentialOriginAllowed(portalId, targetUrl)) {
    throw new PortalTransportError(
      ERROR_CODES.DISALLOWED_ORIGIN,
      `Blocked sending credentials for portal "${portalId}" to untrusted URL: ${targetUrl}`,
      { portalId, targetUrl }
    );
  }
}

/**
 * Inspects an HTTP response + body snippet for Cloudflare/WAF/CAPTCHA gates
 * or expired-session redirects.
 */
export function detectAccessBarrier(status, finalUrl, bodyText = '') {
  const snippet = String(bodyText || '').slice(0, 12000);

  if (status === 429) {
    return { kind: ERROR_CODES.RATE_LIMITED, reason: 'HTTP 429 Too Many Requests' };
  }

  if (
    /just a moment\.\.\./i.test(snippet)
    || /cf-browser-verification|cf_chl_opt|challenge-platform/i.test(snippet)
    || /g-recaptcha|h-captcha|cf-turnstile|captcha/i.test(snippet)
    || /verify you are human|bot detection|incapsula|imperva/i.test(snippet)
  ) {
    return { kind: ERROR_CODES.HUMAN_CHALLENGE, reason: 'Anti-bot or CAPTCHA verification detected' };
  }

  if (status === 401 || status === 403) {
    return { kind: ERROR_CODES.AUTH_EXPIRED, reason: `HTTP ${status} authentication required` };
  }

  if (
    /\/login\b|\/signin\b|\/auth\/|session.*expired|please log in|sign in to continue/i.test(finalUrl || '')
    || (/<input[^>]+type=["']?password["']?/i.test(snippet) && /sign\s*in|log\s*in|password/i.test(snippet))
  ) {
    return { kind: ERROR_CODES.AUTH_EXPIRED, reason: 'Redirected to login page or session expired' };
  }

  return null;
}

/**
 * Wrapper around fetch with AbortController timeout and optional strict
 * credential-origin verification.
 */
export async function safeFetch(url, options = {}) {
  const {
    timeoutMs = 25000,
    portalId = null,
    carriesCredentials = false,
    fetchImpl = globalThis.fetch,
    ...fetchInit
  } = options;

  if (carriesCredentials && portalId) {
    assertCredentialOriginAllowed(portalId, url);
  }

  // Also covers old custom watches and imported accounts. Catching a CORS
  // rejection after fetch would still leave an error in chrome://extensions.
  const scholarOne = scholarOneTarget(url);
  if (scholarOne) {
    if (!scholarOne.siteUrl) {
      throw new PortalTransportError(ERROR_CODES.PARSE_ERROR, SCHOLARONE_SITE_REQUIRED);
    }
    fetchInit.redirect = 'manual';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      ...fetchInit,
      signal: controller.signal,
    });
    if (scholarOne && (response.type === 'opaqueredirect' || [301, 302, 303, 307, 308].includes(response.status))) {
      throw new PortalTransportError(ERROR_CODES.PORTAL_REDIRECT,
        'ScholarOne 返回了跳转，请确认期刊网址并在浏览器中打开该刊的 Author Center。');
    }
    return response;
  } catch (err) {
    if (err instanceof PortalTransportError) throw err;
    if (err?.name === 'AbortError') {
      throw new PortalTransportError(ERROR_CODES.TIMEOUT, `Request timed out after ${timeoutMs}ms`, { url });
    }
    throw new PortalTransportError(ERROR_CODES.NETWORK_ERROR, err?.message || 'Network request failed', { url });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTextSafe(url, options = {}) {
  const res = await safeFetch(url, options);
  const text = await res.text();
  const barrier = detectAccessBarrier(res.status, res.url || url, text);
  return {
    ok: res.ok,
    status: res.status,
    url: res.url || url,
    headers: res.headers,
    text,
    barrier,
  };
}

export async function fetchJsonSafe(url, options = {}) {
  const res = await safeFetch(url, options);
  const raw = await res.text();
  const barrier = detectAccessBarrier(res.status, res.url || url, raw);
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  return {
    ok: res.ok,
    status: res.status,
    url: res.url || url,
    headers: res.headers,
    data,
    raw,
    barrier,
  };
}
