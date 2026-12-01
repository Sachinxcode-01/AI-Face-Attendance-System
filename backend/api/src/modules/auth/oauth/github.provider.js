'use strict';

const crypto = require('crypto');

const GITHUB_TIMEOUT_MS = 8000;

function isGithubConfigured() {
  const clientId = process.env.GITHUB_CLIENT_ID;
  return Boolean(clientId && clientId !== 'your_github_client_id' && !clientId.includes('YOUR_'));
}

function isGithubWebConfigured() {
  const secret = process.env.GITHUB_CLIENT_SECRET;
  return isGithubConfigured() && Boolean(secret && secret !== 'your_github_client_secret' && !secret.includes('YOUR_'));
}

function resolveGithubRedirectUri(req) {
  if (process.env.GITHUB_REDIRECT_URI) return process.env.GITHUB_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}/api/v1/auth/github/callback`;
}

function sanitizeHttpsAvatar(url) {
  if (!url || typeof url !== 'string') return null;
  return /^https:\/\//i.test(url.trim()) ? url.trim().slice(0, 1024) : null;
}

function selectVerifiedGithubEmail(emailsData) {
  if (!Array.isArray(emailsData)) return null;
  const verified = emailsData.filter((e) => e && e.verified && typeof e.email === 'string');
  if (verified.length === 0) return null;
  const isNoReply = (email) => /@users\.noreply\.github\.com$/i.test(email.trim());

  const chosen =
    verified.find((e) => e.primary && !isNoReply(e.email)) ||
    verified.find((e) => !isNoReply(e.email)) ||
    verified.find((e) => e.primary) ||
    verified[0];

  return chosen ? String(chosen.email).trim().toLowerCase() : null;
}

function buildGithubAuthSession(req, portalOrigin) {
  const clientId = process.env.GITHUB_CLIENT_ID;
  const state = crypto.randomBytes(24).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const redirectUri = resolveGithubRedirectUri(req);

  const cookiePayload = {
    state,
    codeVerifier,
    portalOrigin,
    redirectUri,
    provider: 'github',
    exp: Date.now() + 10 * 60 * 1000,
  };

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'read:user user:email',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });

  return {
    authUrl: `https://github.com/login/oauth/authorize?${params.toString()}`,
    cookiePayload,
  };
}

async function exchangeGithubCodeForUser(code, client_id, client_secret, options = {}) {
  const tokenBody = { client_id, client_secret, code };
  if (options.redirectUri) tokenBody.redirect_uri = options.redirectUri;
  if (options.codeVerifier) tokenBody.code_verifier = options.codeVerifier;

  const tokenResponse = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(tokenBody),
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
  });
  const tokenData = await tokenResponse.json();
  if (!tokenResponse.ok || tokenData.error || !tokenData.access_token) {
    return { error: 'GitHub authentication failed.', errorCode: 'oauth_failed' };
  }

  const accessToken = tokenData.access_token;
  const headers = { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'smartface-attendance-api' };

  const [userResponse, emailsResponse] = await Promise.all([
    fetch('https://api.github.com/user', { headers, signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS) }),
    fetch('https://api.github.com/user/emails', { headers, signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS) }),
  ]);

  if (!userResponse.ok) {
    return { error: 'Failed to retrieve GitHub user profile.', errorCode: 'oauth_failed' };
  }
  const userData = await userResponse.json();
  if (!userData || !userData.id) {
    return { error: 'GitHub account identifier is missing.', errorCode: 'oauth_failed' };
  }

  const emailsData = emailsResponse.ok ? await emailsResponse.json() : [];
  const verifiedEmail = selectVerifiedGithubEmail(emailsData);
  if (!verifiedEmail) {
    return { error: 'Could not retrieve a verified email address from GitHub.', errorCode: 'unverified_email' };
  }

  return {
    providerId: String(userData.id),
    email: verifiedEmail,
    name: userData.name ? String(userData.name).trim().slice(0, 120) : (userData.login || 'GitHub User'),
    avatarUrl: sanitizeHttpsAvatar(userData.avatar_url),
  };
}

module.exports = {
  isGithubConfigured,
  isGithubWebConfigured,
  resolveGithubRedirectUri,
  selectVerifiedGithubEmail,
  buildGithubAuthSession,
  exchangeGithubCodeForUser,
};
