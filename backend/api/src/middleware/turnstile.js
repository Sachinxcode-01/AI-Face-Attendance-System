'use strict';

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const SITEVERIFY_TIMEOUT_MS = 10_000;
let warnedMissingConfig = false;

function parseAllowedHostnames(raw = process.env.TURNSTILE_HOSTNAMES) {
  return new Set(
    String(raw || '')
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
  );
}

function getClientIp(req) {
  const cfIp = req.headers?.['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) return cfIp.trim();
  if (typeof req.ip === 'string' && req.ip.trim()) return req.ip.trim();
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return '';
}

function denyTurnstile(res) {
  return res.status(403).json({
    success: false,
    detail: 'Security verification failed. Please complete the verification check and try again.',
  });
}

/**
 * Express middleware enforcing Cloudflare Turnstile siteverify on protected routes.
 * Fails closed on missing config, invalid/replayed tokens, action/hostname mismatch, or network errors.
 */
function verifyTurnstile(expectedAction = 'login') {
  return async (req, res, next) => {
    // Allow existing unit/integration tests that mock auth without Turnstile unless explicitly forced.
    if (process.env.NODE_ENV === 'test' && process.env.TURNSTILE_FORCE_IN_TEST !== 'true') {
      return next();
    }

    const secret = String(process.env.TURNSTILE_SECRET || '').trim();
    const expectedHostnames = parseAllowedHostnames();
    const token = req.body?.['cf-turnstile-response'];

    if (!secret || expectedHostnames.size === 0) {
      if (!warnedMissingConfig) {
        warnedMissingConfig = true;
        console.error('[Turnstile] Misconfigured: TURNSTILE_SECRET or TURNSTILE_HOSTNAMES is empty; rejecting protected auth requests.');
      }
      return denyTurnstile(res);
    }

    if (
      typeof token !== 'string' ||
      token.length === 0 ||
      token.length > 2048
    ) {
      return denyTurnstile(res);
    }

    const params = new URLSearchParams({
      secret,
      response: token,
    });
    const clientIp = getClientIp(req);
    if (clientIp) {
      params.set('remoteip', clientIp);
    }

    let result;
    try {
      const response = await fetch(SITEVERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
        body: params,
      });
      if (!response.ok) {
        throw new Error(`siteverify HTTP ${response.status}`);
      }
      result = await response.json();
    } catch (err) {
      console.warn('[Turnstile] Siteverify request failed:', err?.message || 'unknown_error');
      return denyTurnstile(res);
    }

    const hostname = typeof result?.hostname === 'string' ? result.hostname.trim().toLowerCase() : '';
    if (
      result?.success !== true ||
      result?.action !== expectedAction ||
      !expectedHostnames.has(hostname)
    ) {
      return denyTurnstile(res);
    }

    return next();
  };
}

module.exports = {
  verifyTurnstile,
  parseAllowedHostnames,
  SITEVERIFY_URL,
};
