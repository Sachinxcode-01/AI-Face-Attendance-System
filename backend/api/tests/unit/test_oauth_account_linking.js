'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_oauth_linking_secret_32_chars_min';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';
process.env.GITHUB_CLIENT_ID = 'test-gh-client-id';
process.env.GITHUB_CLIENT_SECRET = 'test-gh-client-secret';

const { OAuth2Client } = require('google-auth-library');
const authRoutes = require('../../src/routes/auth');
const { AuthService, totpService, otpService } = require('../../src/modules/auth');
const User = require('../../src/models/User');
const Otp = require('../../src/models/Otp');
const College = require('../../src/models/College');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');

async function run() {
  console.log('=== RUNNING OAUTH ACCOUNT LINKING & HANDOFF TEST SUITE ===');

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1/auth`;

  const origReady = mongoose.connection.readyState;
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
  const origFetch = global.fetch;

  const orig = {
    VerifyIdToken: OAuth2Client.prototype.verifyIdToken,
    GetToken: OAuth2Client.prototype.getToken,
    UserFindOne: User.findOne,
    UserUpdateOne: User.updateOne,
    UserFindOneAndUpdate: User.findOneAndUpdate,
    OtpFindOne: Otp.findOne,
    OtpFindOneAndDelete: Otp.findOneAndDelete,
    CollegeFindById: College.findById,
    SessCreate: UserSession.create,
    SessFindOne: UserSession.findOne,
    SessFindOneAndUpdate: UserSession.findOneAndUpdate,
    AuditCreate: AttendanceAuditLog.create,
  };

  const withLean = (val) => Object.assign(Promise.resolve(val), {
    select: () => withLean(val),
    lean: async () => val,
  });

  const users = new Map(); // email -> user doc
  const sessions = new Map(); // tokenHash -> session doc
  const otps = new Map();
  let mockGooglePayload = null;
  let mockGhUser = { id: 9001, login: 'ghuser', name: 'GH User', avatar_url: 'https://avatars.githubusercontent.com/u/9001' };
  let mockGhEmails = [{ email: 'existing.pw@smartface.pro', primary: true, verified: true }];

  OAuth2Client.prototype.verifyIdToken = async () => ({ getPayload: () => mockGooglePayload });
  OAuth2Client.prototype.getToken = async () => ({ tokens: { id_token: 'mock.google.id_token' } });

  global.fetch = async (targetUrl, opts) => {
    if (String(targetUrl).startsWith(`http://127.0.0.1:${port}`)) {
      return origFetch(targetUrl, opts);
    }
    if (String(targetUrl).includes('github.com/login/oauth/access_token')) {
      return { ok: true, json: async () => ({ access_token: 'gho_mock' }) };
    }
    if (String(targetUrl).includes('api.github.com/user/emails')) {
      return { ok: true, json: async () => mockGhEmails };
    }
    if (String(targetUrl).includes('api.github.com/user')) {
      return { ok: true, json: async () => mockGhUser };
    }
    return origFetch(targetUrl, opts);
  };

  function matchUser(q) {
    if (!q) return null;
    if (q['oauth_providers.provider'] && q['oauth_providers.provider_user_id']) {
      for (const u of users.values()) {
        if (q._id?.$ne && String(u._id) === String(q._id.$ne)) continue;
        const found = (u.oauth_providers || []).some(
          (p) => p.provider === q['oauth_providers.provider'] && p.provider_user_id === q['oauth_providers.provider_user_id']
        );
        if (found) return u;
      }
      return null;
    }
    if (q.email) {
      return users.get(String(q.email).toLowerCase()) || null;
    }
    return null;
  }

  User.findOne = (q) => withLean(matchUser(q));
  User.updateOne = async (filter, update) => {
    let target = null;
    for (const u of users.values()) {
      if ((filter._id && String(u._id) === String(filter._id)) || (filter.email && u.email === filter.email)) {
        target = u;
        break;
      }
    }
    if (!target) return {};
    if (update?.$set) Object.assign(target, update.$set);
    if (update?.$push?.oauth_providers) {
      target.oauth_providers = target.oauth_providers || [];
      target.oauth_providers.push(update.$push.oauth_providers);
    }
    return {};
  };
  User.findOneAndUpdate = async () => null;
  Otp.findOne = async (q) => otps.get(`${q.email}:${q.type}`) || null;
  Otp.findOneAndDelete = async (q) => {
    for (const [k, v] of otps.entries()) {
      if (v._id === q._id && v.otp === q.otp) {
        otps.delete(k);
        return v;
      }
    }
    return null;
  };
  College.findById = () => withLean(null);
  UserSession.create = async (doc) => {
    const rec = {
      _id: new mongoose.Types.ObjectId(),
      handoff_used: false,
      ...doc,
      save: async function () {
        for (const [k, s] of sessions.entries()) {
          if (s === rec) sessions.delete(k);
        }
        sessions.set(this.tokenHash, this);
        return this;
      },
    };
    sessions.set(doc.tokenHash, rec);
    return rec;
  };
  UserSession.findOne = (q) => withLean(q?.tokenHash ? (sessions.get(q.tokenHash) || null) : null);
  UserSession.findOneAndUpdate = async (q, update) => {
    const rec = q?.tokenHash ? sessions.get(q.tokenHash) : null;
    if (!rec) return null;
    if (q.userId && rec.userId !== q.userId) return null;
    if (q.handoff_used?.$ne === true && rec.handoff_used === true) return null;
    if (update?.$set) Object.assign(rec, update.$set);
    return rec;
  };
  AttendanceAuditLog.create = async () => ({});

  try {
    const pwHash = await AuthService.hashPassword('StrongPass!2026');
    const pwUser = {
      _id: new mongoose.Types.ObjectId(),
      email: 'existing.pw@smartface.pro',
      full_name: 'Existing Password User',
      role: 'student',
      account_status: 'active',
      password: pwHash,
      oauth_providers: [],
      mfa: { enabled: false },
    };
    users.set(pwUser.email, pwUser);

    // 1. Web Google OAuth collision redirects to /auth/link-account#token=...
    const gInit = await origFetch(`${baseUrl}/google?redirect_origin=http://localhost:3001`, { redirect: 'manual' });
    const gUrl = new URL(gInit.headers.get('location'));
    const gState = gUrl.searchParams.get('state');
    const gNonce = gUrl.searchParams.get('nonce');
    const gCookie = (gInit.headers.get('set-cookie') || '').split(';')[0];

    mockGooglePayload = {
      sub: 'google_sub_existing',
      email: pwUser.email,
      email_verified: true,
      name: 'Existing User',
      picture: 'https://lh3.googleusercontent.com/a/pic',
      iss: 'https://accounts.google.com',
      nonce: gNonce,
    };
    const gCb = await origFetch(`${baseUrl}/google/callback?code=g_code&state=${gState}`, {
      headers: { Cookie: gCookie },
      redirect: 'manual',
    });
    assert.strictEqual(gCb.status, 302);
    const gLoc = new URL(gCb.headers.get('location'));
    assert.strictEqual(gLoc.pathname, '/auth/link-account');
    const linkToken = new URLSearchParams(gLoc.hash.slice(1)).get('token');
    assert.ok(linkToken, 'Expected signed link token in URL hash');
    console.log('  ✅ 1. Google web callback email collision redirects to /auth/link-account#token=...');

    // 2. Complete link rejects wrong password, succeeds with right password & signs in
    const badPw = await origFetch(`${baseUrl}/providers/complete-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ link_token: linkToken, current_password: 'WrongPassword!1' }),
    });
    assert.strictEqual(badPw.status, 401);

    const okLink = await origFetch(`${baseUrl}/providers/complete-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ link_token: linkToken, current_password: 'StrongPass!2026' }),
    });
    assert.strictEqual(okLink.status, 200);
    const okLinkBody = await okLink.json();
    assert.ok(okLinkBody.access_token);
    assert.strictEqual(pwUser.oauth_providers.length, 1);
    assert.strictEqual(pwUser.oauth_providers[0].provider, 'google');
    assert.strictEqual(pwUser.oauth_providers[0].provider_user_id, 'google_sub_existing');
    console.log('  ✅ 2. complete-link verifies password, links Google, and returns live session');

    // 3. Subsequent Google web sign-in redirects with single-use #handoff= and exchanges cleanly once
    const gInit2 = await origFetch(`${baseUrl}/google?redirect_origin=http://localhost:3001`, { redirect: 'manual' });
    const gUrl2 = new URL(gInit2.headers.get('location'));
    const gCookie2 = (gInit2.headers.get('set-cookie') || '').split(';')[0];
    mockGooglePayload.nonce = gUrl2.searchParams.get('nonce');
    const gCb2 = await origFetch(`${baseUrl}/google/callback?code=g_code_2&state=${gUrl2.searchParams.get('state')}`, {
      headers: { Cookie: gCookie2 },
      redirect: 'manual',
    });
    assert.strictEqual(gCb2.status, 302);
    const cbLoc2 = new URL(gCb2.headers.get('location'));
    assert.strictEqual(cbLoc2.pathname, '/auth/oauth/callback');
    const handoffToken = new URLSearchParams(cbLoc2.hash.slice(1)).get('handoff');
    assert.ok(handoffToken, 'Expected single-use #handoff token');

    const ex1 = await origFetch(`${baseUrl}/oauth/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handoff_token: handoffToken }),
    });
    assert.strictEqual(ex1.status, 200);
    const ex1Body = await ex1.json();
    assert.ok(ex1Body.access_token);

    const ex2 = await origFetch(`${baseUrl}/oauth/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handoff_token: handoffToken }),
    });
    assert.strictEqual(ex2.status, 401, 'Replayed handoff token must fail');
    console.log('  ✅ 3. Single-use OAuth #handoff exchange works and blocks replay');

    // 4. Passwordless SSO user links GitHub via email OTP on /providers/complete-link (with MFA enforced)
    const totpSecret = totpService.generateTotpSecret();
    const ssoOnlyUser = {
      _id: new mongoose.Types.ObjectId(),
      email: 'sso.only@smartface.pro',
      full_name: 'SSO Only User',
      role: 'teacher',
      account_status: 'active',
      password: null,
      oauth_providers: [{ provider: 'google', provider_user_id: 'g_sso_only', email: 'sso.only@smartface.pro' }],
      mfa: { enabled: true, totp_secret_encrypted: totpService.encryptSecret(totpSecret), recovery_code_hashes: [] },
    };
    users.set(ssoOnlyUser.email, ssoOnlyUser);

    mockGhEmails = [{ email: ssoOnlyUser.email, primary: true, verified: true }];
    mockGhUser = { id: 7777, login: 'sso_gh', name: 'SSO GH', avatar_url: 'https://avatars.githubusercontent.com/u/7777' };

    const ghInit = await origFetch(`${baseUrl}/github?redirect_origin=http://localhost:3001`, { redirect: 'manual' });
    const ghUrl = new URL(ghInit.headers.get('location'));
    const ghCookie = (ghInit.headers.get('set-cookie') || '').split(';')[0];
    const ghCb = await origFetch(`${baseUrl}/github/callback?code=gh_c&state=${ghUrl.searchParams.get('state')}`, {
      headers: { Cookie: ghCookie },
      redirect: 'manual',
    });
    assert.strictEqual(ghCb.status, 302);
    const ghLoc = new URL(ghCb.headers.get('location'));
    assert.strictEqual(ghLoc.pathname, '/auth/link-account');
    const ghLinkToken = new URLSearchParams(ghLoc.hash.slice(1)).get('token');
    assert.ok(ghLinkToken);

    otps.set(`${ssoOnlyUser.email}:login`, {
      _id: 'otp_link_1',
      email: ssoOnlyUser.email,
      type: 'login',
      role: 'teacher',
      otp: otpService.hashOtp(ssoOnlyUser.email, 'login', '482910'),
      expiry: new Date(Date.now() + 60000),
      attempts: 0,
    });

    const missingMfa = await origFetch(`${baseUrl}/providers/complete-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ link_token: ghLinkToken, otp_code: '482910' }),
    });
    assert.strictEqual(missingMfa.status, 401, 'Must enforce MFA before linking');

    otps.set(`${ssoOnlyUser.email}:login`, {
      _id: 'otp_link_2',
      email: ssoOnlyUser.email,
      type: 'login',
      role: 'teacher',
      otp: otpService.hashOtp(ssoOnlyUser.email, 'login', '482910'),
      expiry: new Date(Date.now() + 60000),
      attempts: 0,
    });
    const validTotp = totpService.generateHotp(totpSecret, Math.floor(Date.now() / 1000 / 30));
    const okOtpLink = await origFetch(`${baseUrl}/providers/complete-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ link_token: ghLinkToken, otp_code: '482910', mfa_code: validTotp }),
    });
    assert.strictEqual(okOtpLink.status, 200);
    assert.strictEqual(ssoOnlyUser.oauth_providers.length, 2);
    console.log('  ✅ 4. Passwordless OTP + MFA linking via complete-link passed');

    // 5. Account Settings web link flow: POST /providers/github/link/init -> GET /github -> GET /github/callback
    const pwSessionToken = okLinkBody.access_token;
    const badInit = await origFetch(`${baseUrl}/providers/github/link/init`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pwSessionToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ current_password: 'wrong', return_to: '/student/security' }),
    });
    assert.strictEqual(badInit.status, 401);

    const goodInit = await origFetch(`${baseUrl}/providers/github/link/init`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${pwSessionToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        current_password: 'StrongPass!2026',
        return_to: '/student/security',
        redirect_origin: 'http://localhost:3001',
      }),
    });
    assert.strictEqual(goodInit.status, 200);
    const { link_intent } = await goodInit.json();
    assert.ok(link_intent);

    const linkStart = await origFetch(
      `${baseUrl}/github?link_intent=${encodeURIComponent(link_intent)}&redirect_origin=http://localhost:3001`,
      { redirect: 'manual' }
    );
    assert.strictEqual(linkStart.status, 302);
    const linkStartUrl = new URL(linkStart.headers.get('location'));
    const linkCookie = (linkStart.headers.get('set-cookie') || '').split(';')[0];

    mockGhUser = { id: 8888, login: 'pw_gh', name: 'PW GH', avatar_url: 'https://avatars.githubusercontent.com/u/8888' };
    mockGhEmails = [{ email: pwUser.email, primary: true, verified: true }];
    const linkDone = await origFetch(`${baseUrl}/github/callback?code=gh_link_c&state=${linkStartUrl.searchParams.get('state')}`, {
      headers: { Cookie: linkCookie },
      redirect: 'manual',
    });
    assert.strictEqual(linkDone.status, 302);
    assert.strictEqual(linkDone.headers.get('location'), 'http://localhost:3001/student/security?linked=github');
    assert.strictEqual(pwUser.oauth_providers.some((p) => p.provider === 'github' && p.provider_user_id === '8888'), true);
    console.log('  ✅ 5. Account Settings authenticated web linking flow passed');
  } finally {
    global.fetch = origFetch;
    OAuth2Client.prototype.verifyIdToken = orig.VerifyIdToken;
    OAuth2Client.prototype.getToken = orig.GetToken;
    User.findOne = orig.UserFindOne;
    User.updateOne = orig.UserUpdateOne;
    User.findOneAndUpdate = orig.UserFindOneAndUpdate;
    Otp.findOne = orig.OtpFindOne;
    Otp.findOneAndDelete = orig.OtpFindOneAndDelete;
    College.findById = orig.CollegeFindById;
    UserSession.create = orig.SessCreate;
    UserSession.findOne = orig.SessFindOne;
    UserSession.findOneAndUpdate = orig.SessFindOneAndUpdate;
    AttendanceAuditLog.create = orig.AuditCreate;
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReady, configurable: true });
    server.close();
  }

  console.log('🎉 ALL OAUTH ACCOUNT LINKING & HANDOFF TESTS PASSED!');
}

run().catch((e) => {
  console.error('❌ OAuth account linking test failed:', e);
  process.exit(1);
});
