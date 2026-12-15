'use strict';

const crypto = require('crypto');

const LINKEDIN_TIMEOUT_MS = 8000;

function isLinkedinConfigured() {
  const clientId = process.env.LINKEDIN_CLIENT_ID;
  return Boolean(clientId && clientId !== 'your_linkedin_client_id' && !clientId.includes('YOUR_') && !clientId.includes('your_'));
}

function isLinkedinWebConfigured() {
  const secret = process.env.LINKEDIN_CLIENT_SECRET;
  return isLinkedinConfigured() && Boolean(secret && secret !== 'your_linkedin_client_secret' && !secret.includes('YOUR_') && !secret.includes('your_'));
}

function resolveLinkedinRedirectUri(req) {
  if (process.env.LINKEDIN_REDIRECT_URI) return process.env.LINKEDIN_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}/api/v1/auth/linkedin/callback`;
}

function sanitizeHttpsAvatar(url) {
  if (!url || typeof url !== 'string') return null;
  return /^https:\/\//i.test(url.trim()) ? url.trim().slice(0, 1024) : null;
}

function buildLinkedinAuthSession(req, portalOrigin) {
  const clientId = process.env.LINKEDIN_CLIENT_ID;
  const state = crypto.randomBytes(24).toString('hex');
  const redirectUri = resolveLinkedinRedirectUri(req);

  const cookiePayload = {
    state,
    portalOrigin,
    redirectUri,
    provider: 'linkedin',
    exp: Date.now() + 10 * 60 * 1000,
  };

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    scope: 'openid profile email',
  });

  return {
    authUrl: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`,
    cookiePayload,
  };
}

async function exchangeLinkedinCodeForUser(code, client_id, client_secret, options = {}) {
  const tokenBody = new URLSearchParams({
    grant_type: 'authorization_code',
    code: String(code),
    client_id,
    client_secret,
  });
  if (options.redirectUri) {
    tokenBody.set('redirect_uri', options.redirectUri);
  }

  const tokenResponse = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: tokenBody.toString(),
    signal: AbortSignal.timeout(LINKEDIN_TIMEOUT_MS),
  });

  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || tokenData.error || !tokenData.access_token) {
    return { error: 'LinkedIn authentication failed.', errorCode: 'oauth_failed' };
  }

  const userResponse = await fetch('https://api.linkedin.com/v2/userinfo', {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(LINKEDIN_TIMEOUT_MS),
  });

  if (!userResponse.ok) {
    return { error: 'Failed to retrieve LinkedIn user profile.', errorCode: 'oauth_failed' };
  }

  const userData = await userResponse.json().catch(() => null);
  if (!userData || !userData.sub) {
    return { error: 'LinkedIn account identifier is missing.', errorCode: 'oauth_failed' };
  }

  const email = typeof userData.email === 'string' ? userData.email.trim().toLowerCase() : '';
  if (!email || userData.email_verified !== true) {
    return { error: 'Could not retrieve a verified email address from LinkedIn.', errorCode: 'unverified_email' };
  }

  const displayName =
    (typeof userData.name === 'string' && userData.name.trim()) ||
    [userData.given_name, userData.family_name].filter(Boolean).join(' ').trim() ||
    'LinkedIn User';

  return {
    providerId: String(userData.sub),
    email,
    name: displayName.slice(0, 120),
    avatarUrl: sanitizeHttpsAvatar(userData.picture),
  };
}

module.exports = {
  isLinkedinConfigured,
  isLinkedinWebConfigured,
  resolveLinkedinRedirectUri,
  buildLinkedinAuthSession,
  exchangeLinkedinCodeForUser,
};
