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

function setOAuthStateCookie(res, payloadObj) {
  const secure = process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
  res.cookie(OAUTH_STATE_COOKIE, signOAuthStateCookie(payloadObj), {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    maxAge: 10 * 60 * 1000,
    path: '/',
  });
}

function clearOAuthStateCookie(res) {
  res.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
}

module.exports = {
  OAUTH_STATE_COOKIE,
  signOAuthStateCookie,
  verifyOAuthStateCookie,
  setOAuthStateCookie,
  clearOAuthStateCookie,
};
