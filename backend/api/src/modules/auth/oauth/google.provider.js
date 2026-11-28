'use strict';

const crypto = require('crypto');
const { timingSafeEqualStr } = require('../policies/authPolicy');

const OAUTH_STATE_COOKIE = 'smartface_oauth_state';

function signOAuthStateCookie(payloadObj) {
  const secret = process.env.JWT_SECRET || process.env.SECRET_KEY;
  const data = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyOAuthStateCookie(cookieVal) {
  if (!cookieVal || !cookieVal.includes('.')) return null;
  const [data, sig] = cookieVal.split('.');
  const secret = process.env.JWT_SECRET || process.env.SECRET_KEY;
  const expected = crypto.createHmac('sha256', secret).update(data).digest('base64url');
  if (!timingSafeEqualStr(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function resolveGoogleRedirectUri(req) {
  if (process.env.GOOGLE_REDIRECT_URI) return process.env.GOOGLE_REDIRECT_URI;
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host');
  return `${proto}://${host}/api/v1/auth/google/callback`;
}

async function verifyGoogleIdToken(idToken, expectedNonce = null) {
  const googleClientId = process.env.GOOGLE_CLIENT_ID;
  if (!googleClientId || googleClientId.includes('YOUR_') || googleClientId.includes('your_')) {
    return { error: 'oauth_unconfigured', status: 503, detail: 'Google OAuth is unconfigured on the server.' };
  }
  const { google } = require('googleapis');
  const client = new google.auth.OAuth2(googleClientId);
  const ticket = await client.verifyIdToken({ idToken, audience: googleClientId });
  const payload = ticket.getPayload();
  const validIssuers = ['accounts.google.com', 'https://accounts.google.com'];

  if (!payload || !payload.email || !payload.email_verified || !validIssuers.includes(payload.iss)) {
    return { error: 'unverified_email', status: 401, detail: 'Google authentication failed: unverified email or invalid issuer.' };
  }
  if (expectedNonce && payload.nonce !== expectedNonce) {
    return { error: 'invalid_nonce', status: 401, detail: 'Google OIDC nonce validation failed.' };
  }
  return {
    email: payload.email.toLowerCase(),
    name: payload.name || 'Google User',
    picture: payload.picture || null,
    providerId: payload.sub ? String(payload.sub) : null,
  };
}

module.exports = {
  OAUTH_STATE_COOKIE,
  signOAuthStateCookie,
  verifyOAuthStateCookie,
  resolveGoogleRedirectUri,
  verifyGoogleIdToken,
};
