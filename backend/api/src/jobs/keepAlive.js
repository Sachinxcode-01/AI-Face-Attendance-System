'use strict';

const DEFAULT_INTERVAL_MS = 4 * 60 * 1000;
const MIN_INTERVAL_MS = 60 * 1000;
const MAX_INTERVAL_MS = 2_147_483_647; // Node.js 32-bit signed timer cap
const PING_TIMEOUT_MS = 10 * 1000;

/**
 * Resolves the target health URL for keep-alive pings from KEEP_ALIVE_URL or
 * Render's auto-injected RENDER_EXTERNAL_URL.
 */
function resolveKeepAliveUrl(env = process.env) {
  const raw = (env.KEEP_ALIVE_URL || env.RENDER_EXTERNAL_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.pathname || parsed.pathname === '/') {
      parsed.pathname = '/health/live';
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Parses and clamps the keep-alive interval between MIN_INTERVAL_MS and Node's max timer delay.
 */
function resolveKeepAliveIntervalMs(env = process.env) {
  const parsed = Number(env.KEEP_ALIVE_INTERVAL_MS);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_INTERVAL_MS;
  }
  return Math.min(MAX_INTERVAL_MS, Math.max(MIN_INTERVAL_MS, Math.floor(parsed)));
}

/**
 * Performs a single bounded GET request against the health endpoint.
 */
async function pingHealth(targetUrl, fetchImpl = globalThis.fetch) {
  if (!targetUrl || typeof fetchImpl !== 'function') return { ok: false, status: 0 };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PING_TIMEOUT_MS);
  if (timeout.unref) timeout.unref();

  try {
    const res = await fetchImpl(targetUrl, {
      method: 'GET',
      headers: { 'User-Agent': 'SmartFace-KeepAlive/1.0' },
      signal: controller.signal,
    });
    if (res.body && typeof res.body.cancel === 'function') {
      await res.body.cancel().catch(() => {});
    }
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return { ok: false, status: 0, error: err?.message || 'ping_failed' };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Starts a periodic self-ping timer when enabled and configured with a public URL.
 */
function startKeepAlive({ env = process.env, fetchImpl = globalThis.fetch, logger = console } = {}) {
  const enabled = String(env.KEEP_ALIVE_ENABLED || 'true').toLowerCase() !== 'false';
  if (!enabled || env.NODE_ENV === 'test') {
    return { active: false, stop: () => {} };
  }

  const targetUrl = resolveKeepAliveUrl(env);
  if (!targetUrl) {
    return { active: false, stop: () => {} };
  }

  const intervalMs = resolveKeepAliveIntervalMs(env);
  let stopped = false;

  const runPing = async () => {
    if (stopped) return;
    const result = await pingHealth(targetUrl, fetchImpl);
    if (!result.ok) {
      logger.warn(`[KeepAlive] Health ping failed (${result.status || result.error}) for ${targetUrl}`);
    }
  };

  const timer = setInterval(runPing, intervalMs);
  if (timer.unref) timer.unref();

  logger.log(`[KeepAlive] Monitoring ${targetUrl} every ${Math.round(intervalMs / 1000)}s`);

  return {
    active: true,
    targetUrl,
    intervalMs,
    pingNow: runPing,
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}

module.exports = {
  DEFAULT_INTERVAL_MS,
  MIN_INTERVAL_MS,
  MAX_INTERVAL_MS,
  resolveKeepAliveUrl,
  resolveKeepAliveIntervalMs,
  pingHealth,
  startKeepAlive,
};
