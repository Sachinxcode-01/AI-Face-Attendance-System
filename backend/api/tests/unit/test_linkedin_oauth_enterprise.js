'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_linkedin_oauth_secret_32_chars_min';
process.env.LINKEDIN_CLIENT_ID = 'test-li-client-id';
process.env.LINKEDIN_CLIENT_SECRET = 'test-li-client-secret';

const authRoutes = require('../../src/routes/auth');
const User = require('../../src/models/User');
const College = require('../../src/models/College');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');
const AuthService = require('../../src/services/authService');

async function run() {
  console.log('=== RUNNING ENTERPRISE LINKEDIN OAUTH TEST SUITE (MOCKED PROVIDER) ===');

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
    UserFindOne: User.findOne,
    UserUpdateOne: User.updateOne,
    UserSave: User.prototype.save,
    CollegeFindById: College.findById,
    SessCreate: UserSession.create,
    SessFindOne: UserSession.findOne,
    AuditCreate: AttendanceAuditLog.create,
  };

  const withLean = (val) => Object.assign(Promise.resolve(val), {
    select: () => withLean(val),
    lean: async () => val,
  });

  const usersBySub = new Map();
  const usersByEmail = new Map();
  const sessions = new Map();
  const colleges = new Map();

  let mockLiTokenOk = true;
  let mockLiUserInfo = {
    sub: 'li_sub_1001',
    name: 'Ada Lovelace',
    email: 'ada@smartface.pro',
    email_verified: true,
    picture: 'https://media.licdn.com/dms/image/ada.jpg',
  };

  global.fetch = async (targetUrl, opts) => {
    if (String(targetUrl).startsWith(`http://127.0.0.1:${port}`)) {
      return origFetch(targetUrl, opts);
    }
    if (String(targetUrl).includes('linkedin.com/oauth/v2/accessToken')) {
      return mockLiTokenOk
        ? { ok: true, json: async () => ({ access_token: 'li_mock_access' }) }
        : { ok: false, json: async () => ({ error: 'invalid_grant' }) };
    }
    if (String(targetUrl).includes('api.linkedin.com/v2/userinfo')) {
      return { ok: true, json: async () => mockLiUserInfo };
    }
    return origFetch(targetUrl, opts);
  };

  User.findOne = (q) => {
    if (q && q['oauth_providers.provider'] === 'linkedin' && q['oauth_providers.provider_user_id']) {
      return withLean(usersBySub.get(q['oauth_providers.provider_user_id']) || null);
    }
    if (q && q.email) {
      return withLean(usersByEmail.get(q.email) || null);
    }
    return withLean(null);
  };
  User.updateOne = async () => ({});
  User.prototype.save = async function () {
    const sub = this.oauth_providers?.[0]?.provider_user_id;
    if (usersByEmail.has(this.email) || (sub && usersBySub.has(sub))) {
      const err = new Error('E11000 duplicate key');
      err.code = 11000;
      throw err;
    }
    this._id = this._id || new mongoose.Types.ObjectId();
    const stored = { ...(this.toObject ? this.toObject() : this), _id: this._id };
    usersByEmail.set(this.email, stored);
    if (sub) usersBySub.set(sub, stored);
    return this;
  };
  College.findById = (id) => withLean(colleges.get(String(id)) || null);
  UserSession.create = async (doc) => {
    const rec = { _id: new mongoose.Types.ObjectId(), ...doc };
    sessions.set(doc.tokenHash, rec);
    return rec;
  };
  UserSession.findOne = (q) => withLean(q?.tokenHash ? (sessions.get(q.tokenHash) || null) : null);
  AttendanceAuditLog.create = async () => ({});

  try {
    // 1. Initiation: state cookie, minimal OIDC scopes, open-redirect protection
    const initRes = await origFetch(`${baseUrl}/linkedin?redirect_origin=https://evil.example.com`, { redirect: 'manual' });
    assert.strictEqual(initRes.status, 302);
    const authUrl = new URL(initRes.headers.get('location'));
    assert.strictEqual(authUrl.origin, 'https://www.linkedin.com');
    assert.strictEqual(authUrl.pathname, '/oauth/v2/authorization');
    assert.strictEqual(authUrl.searchParams.get('response_type'), 'code');
    assert.strictEqual(authUrl.searchParams.get('scope'), 'openid profile email');
    const state = authUrl.searchParams.get('state');
    const stateCookiePair = (initRes.headers.get('set-cookie') || '').split(';')[0];
    console.log('  ✅ 1. LinkedIn OAuth initiation (state, OIDC scopes, safe redirect) passed');

    // 2. Callback security: cancellation, invalid state, unverified email
    {
      const cancelRes = await origFetch(`${baseUrl}/linkedin/callback?error=user_cancelled_login`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((cancelRes.headers.get('location') || '').includes('error=oauth_cancelled'));

      const badStateRes = await origFetch(`${baseUrl}/linkedin/callback?code=abc&state=wrong`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((badStateRes.headers.get('location') || '').includes('error=invalid_oauth_state'));

      mockLiUserInfo = { sub: 'li_sub_unv', name: 'Unverified', email: 'unverified@smartface.pro', email_verified: false };
      const unverifiedRes = await origFetch(`${baseUrl}/linkedin/callback?code=abc&state=${state}`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((unverifiedRes.headers.get('location') || '').includes('error=unverified_email'));
      console.log('  ✅ 2. Callback cancellation, state, & unverified email guard passed');
    }

    // 3. New LinkedIn user creation + HttpOnly refresh cookie + portal callback redirect
    {
      mockLiUserInfo = {
        sub: 'li_sub_1001',
        name: 'Ada Lovelace',
        email: 'ada@smartface.pro',
        email_verified: true,
        picture: 'https://media.licdn.com/dms/image/ada.jpg',
      };
      const okCb = await origFetch(`${baseUrl}/linkedin/callback?code=valid_li_code&state=${state}`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.strictEqual(okCb.status, 302);
      assert.ok((okCb.headers.get('location') || '').includes('/auth/oauth/callback?provider=linkedin'));
      assert.ok((okCb.headers.get('set-cookie') || '').includes('HttpOnly'));
      assert.strictEqual(usersBySub.get('li_sub_1001').email, 'ada@smartface.pro');
      console.log('  ✅ 3. New LinkedIn user creation & callback redirect passed');
    }

    // 4. API token exchange & 409 no-auto-merge on existing email
    {
      const apiRes = await origFetch(`${baseUrl}/linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(apiRes.status, 200);

      usersByEmail.set('existing.li@smartface.pro', {
        _id: new mongoose.Types.ObjectId(),
        email: 'existing.li@smartface.pro',
        role: 'teacher',
        account_status: 'active',
        oauth_providers: [],
      });
      mockLiUserInfo = {
        sub: 'li_sub_2002',
        name: 'Other',
        email: 'existing.li@smartface.pro',
        email_verified: true,
      };
      const mergeRes = await origFetch(`${baseUrl}/linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(mergeRes.status, 409);
      console.log('  ✅ 4. API login & 409 no-auto-merge passed');
    }

    // 5. Suspended account (403), revoked institution (403), MFA enforced
    {
      const colId = '507f1f77bcf86cd799439044';
      colleges.set(colId, { _id: colId, is_active: true, lifecycle_status: 'active' });
      const linkedUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'linked.li@smartface.pro',
        full_name: 'Linked LI Admin',
        role: 'admin',
        college_id: colId,
        account_status: 'suspended',
        institutions: [{ college_id: colId, status: 'active', role: 'admin' }],
        oauth_providers: [{ provider: 'linkedin', provider_user_id: 'li_sub_3003', email: 'linked.li@smartface.pro' }],
        mfa: { enabled: false },
      };
      usersBySub.set('li_sub_3003', linkedUser);
      usersByEmail.set(linkedUser.email, linkedUser);
      mockLiUserInfo = { sub: 'li_sub_3003', name: 'Linked Admin', email: linkedUser.email, email_verified: true };

      const suspRes = await origFetch(`${baseUrl}/linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(suspRes.status, 403);

      linkedUser.account_status = 'active';
      linkedUser.institutions[0].status = 'revoked';
      const revRes = await origFetch(`${baseUrl}/linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(revRes.status, 403);

      linkedUser.institutions[0].status = 'active';
      linkedUser.mfa = { enabled: true };
      const mfaRes = await origFetch(`${baseUrl}/linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      const mfaBody = await mfaRes.json();
      assert.strictEqual(mfaRes.status, 200);
      assert.strictEqual(mfaBody.mfa_required, true);
      assert.ok(mfaBody.mfa_token);
      console.log('  ✅ 5. Suspended account, revoked institution, & MFA enforcement passed');
    }

    // 6. Provider link/unlink supports linkedin & unconfigured (503)
    {
      const tok = AuthService.createAccessToken({ sub: 'linked.li@smartface.pro', role: 'admin' });
      const tokHash = require('crypto').createHash('sha256').update(tok).digest('hex');
      sessions.set(tokHash, { _id: 's_li_unlink', userId: 'linked.li@smartface.pro', tokenHash: tokHash, expiry: new Date(Date.now() + 60000) });
      const unlinkRes = await origFetch(`${baseUrl}/providers/linkedin`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tok}` },
      });
      assert.strictEqual(unlinkRes.status, 400, 'Cannot unlink final sign-in method without password');

      const prevSecret = process.env.LINKEDIN_CLIENT_SECRET;
      process.env.LINKEDIN_CLIENT_SECRET = '';
      const unconf = await origFetch(`${baseUrl}/linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'c1' }),
      });
      assert.strictEqual(unconf.status, 503);
      process.env.LINKEDIN_CLIENT_SECRET = prevSecret;
      console.log('  ✅ 6. Provider unlink guard & unconfigured (503) passed');
    }
  } finally {
    global.fetch = origFetch;
    User.findOne = orig.UserFindOne;
    User.updateOne = orig.UserUpdateOne;
    User.prototype.save = orig.UserSave;
    College.findById = orig.CollegeFindById;
    UserSession.create = orig.SessCreate;
    UserSession.findOne = orig.SessFindOne;
    AttendanceAuditLog.create = orig.AuditCreate;
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReady, configurable: true });
    server.close();
  }

  console.log('🎉 ALL ENTERPRISE LINKEDIN OAUTH TESTS PASSED!');
}

run().catch((e) => {
  console.error('❌ LinkedIn OAuth test failed:', e);
  process.exit(1);
});
