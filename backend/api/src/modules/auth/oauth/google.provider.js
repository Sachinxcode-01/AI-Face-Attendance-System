'use strict';

const crypto = require('crypto');
const oauthState = require('./oauth-state.service');

let cachedOAuth2Client = null;
function getOAuth2ClientClass() {
  if (cachedOAuth2Client) return cachedOAuth2Client;
  try {
    cachedOAuth2Client = require('google-auth-library').OAuth2Client;
  } catch {
    cachedOAuth2Client = require('googleapis').google.auth.OAuth2;
  }
  return cachedOAuth2Client;
}

function isGoogleConfigured() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  return Boolean(clientId && !clientId.includes('YOUR_') && !clientId.includes('your_'));
}

function isGoogleWebConfigured() {
  return isGoogleConfigured() && Boolean(process.env.GOOGLE_CLIENT_SECRET);
}

function resolveGoogleRedirectUri(req) {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}/api/v1/auth/google/callback`;
}

function sanitizeHttpsPicture(url) {
  if (!url || typeof url !== 'string') return null;
  return /^https:\/\//i.test(url.trim()) ? url.trim().slice(0, 1024) : null;
}

function buildGoogleAuthSession(req, portalOrigin) {
  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
  const redirectUri = resolveGoogleRedirectUri(req);

  const cookiePayload = {
    state,
    nonce,
    codeVerifier,
    portalOrigin,
    redirectUri,
    provider: 'google',
    exp: Date.now() + 10 * 60 * 1000,
  };

  // Authentication-only scopes; no offline refresh token requested
  const params = new URLSearchParams({
    client_id: googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    nonce,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });

  return {
    authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    cookiePayload,
  };
}

function validateVerifiedPayload(payload, expectedNonce = null) {
  const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];
  if (!payload || !payload.sub || !payload.email || !payload.email_verified || !validIssuers.includes(payload.iss)) {
    return { error: 'unverified_email', status: 401, detail: 'Google authentication failed: unverified email or invalid issuer.' };
  }
  if (expectedNonce && payload.nonce !== expectedNonce) {
    return { error: 'invalid_nonce', status: 401, detail: 'Google OIDC nonce validation failed.' };
  }
  return {
    email: String(payload.email).trim().toLowerCase(),
    name: payload.name ? String(payload.name).trim().slice(0, 120) : 'Google User',
    picture: sanitizeHttpsPicture(payload.picture),
    providerId: String(payload.sub),
  };
}

async function verifyGoogleIdToken(idToken, expectedNonce = null) {
  if (!isGoogleConfigured()) {
    return { error: 'oauth_unconfigured', status: 503, detail: 'Google OAuth is unconfigured on the server.' };
  }
  const OAuth2Client = getOAuth2ClientClass();
  const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
  const ticket = await client.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID });
  return validateVerifiedPayload(ticket.getPayload(), expectedNonce);
}

async function exchangeGoogleCodeForIdentity(code, stateCookie) {
  if (!isGoogleWebConfigured()) {
    return { error: 'oauth_unconfigured', status: 503, detail: 'Google OAuth is unconfigured on the server.' };
  }
  const OAuth2Client = getOAuth2ClientClass();
  const oauth2Client = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    stateCookie.redirectUri
  );
  const { tokens } = await oauth2Client.getToken({
    code: String(code),
    codeVerifier: stateCookie.codeVerifier,
  });
  if (!tokens || !tokens.id_token) {
    return { error: 'missing_id_token', status: 401, detail: 'Missing Google ID token.' };
  }
  const ticket = await oauth2Client.verifyIdToken({
    idToken: tokens.id_token,
    audience: process.env.GOOGLE_CLIENT_ID,
  });
  const verified = validateVerifiedPayload(ticket.getPayload(), stateCookie.nonce || null);
  if (!verified.error && !verified.picture && tokens.access_token) {
    try {
      const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
        signal: AbortSignal.timeout(4000),
      });
      if (userInfoRes.ok) {
        const userInfo = await userInfoRes.json().catch(() => null);
        const fallbackPic = sanitizeHttpsPicture(userInfo?.picture);
        if (fallbackPic) verified.picture = fallbackPic;
      }
    } catch {
      // Non-fatal: proceed without picture if userinfo lookup fails
    }
  }
  return verified;
}

module.exports = {
  OAUTH_STATE_COOKIE: oauthState.OAUTH_STATE_COOKIE,
  signOAuthStateCookie: oauthState.signOAuthStateCookie,
  verifyOAuthStateCookie: oauthState.verifyOAuthStateCookie,
  isGoogleConfigured,
  isGoogleWebConfigured,
  resolveGoogleRedirectUri,
  buildGoogleAuthSession,
  verifyGoogleIdToken,
  exchangeGoogleCodeForIdentity,
};
