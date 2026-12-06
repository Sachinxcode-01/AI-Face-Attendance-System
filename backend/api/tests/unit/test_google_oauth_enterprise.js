'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_google_oauth_secret_32_chars_min';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-google-client-secret';

const { OAuth2Client } = require('google-auth-library');
const authRoutes = require('../../src/routes/auth');
const { AuthService, googleProvider } = require('../../src/modules/auth');
const User = require('../../src/models/User');
const College = require('../../src/models/College');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');

async function run() {
  console.log('=== RUNNING ENTERPRISE GOOGLE OAUTH TEST SUITE (MOCKED PROVIDER) ===');

  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/auth`;

  const origReady = mongoose.connection.readyState;
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

  const orig = {
    VerifyIdToken: OAuth2Client.prototype.verifyIdToken,
    GetToken: OAuth2Client.prototype.getToken,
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
  let mockPayload = null;

  OAuth2Client.prototype.verifyIdToken = async () => ({
    getPayload: () => mockPayload,
  });
  OAuth2Client.prototype.getToken = async () => ({
    tokens: { id_token: 'mock.google.id_token' },
  });

  User.findOne = (q) => {
    if (q && q['oauth_providers.provider'] === 'google' && q['oauth_providers.provider_user_id']) {
      return withLean(usersBySub.get(q['oauth_providers.provider_user_id']) || null);
    }
    if (q && q.email) {
      return withLean(usersByEmail.get(q.email) || null);
    }
    return withLean(null);
  };
  User.updateOne = async (filter, update) => {
    const email = filter?.email;
    const rec = email ? usersByEmail.get(email) : null;
    if (rec && update?.$set) Object.assign(rec, update.$set);
    return {};
  };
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
    // 1. Initiation: PKCE S256, state, nonce, minimal scopes, no offline access, open-redirect protection
    const initRes = await fetch(`${baseUrl}/google?redirect_origin=https://evil.example.com`, { redirect: 'manual' });
    assert.strictEqual(initRes.status, 302);
    const authUrl = new URL(initRes.headers.get('location'));
    assert.strictEqual(authUrl.origin, 'https://accounts.google.com');
    assert.strictEqual(authUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.strictEqual(authUrl.searchParams.get('scope'), 'openid email profile');
    assert.strictEqual(authUrl.searchParams.get('access_type'), null, 'Must not request offline refresh token');
    assert.ok(authUrl.searchParams.get('nonce'), 'Must include OIDC nonce');
    const state = authUrl.searchParams.get('state');
    const nonce = authUrl.searchParams.get('nonce');
    const rawCookie = initRes.headers.get('set-cookie') || '';
    const stateCookiePair = rawCookie.split(';')[0];
    console.log('  ✅ 1. Google OAuth initiation (PKCE, nonce, minimal scopes, no offline) passed');

    // 2. Callback security: cancellation, missing/invalid state, nonce mismatch, unverified email
    {
      const cancelRes = await fetch(`${baseUrl}/google/callback?error=access_denied`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((cancelRes.headers.get('location') || '').includes('error=oauth_cancelled'));

      const badStateRes = await fetch(`${baseUrl}/google/callback?code=abc&state=wrong_state`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((badStateRes.headers.get('location') || '').includes('error=invalid_oauth_state'));

      mockPayload = {
        sub: 'sub_nonce_test',
        email: 'nonce@smartface.pro',
        email_verified: true,
        iss: 'https://accounts.google.com',
        nonce: 'wrong_nonce',
      };
      const badNonceRes = await fetch(`${baseUrl}/google/callback?code=abc&state=${state}`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((badNonceRes.headers.get('location') || '').includes('error=invalid_nonce'));
      console.log('  ✅ 2. Callback cancellation, state validation, & nonce validation passed');
    }

    // 3. New Google user creation via web callback & HttpOnly refresh cookie
    {
      mockPayload = {
        sub: 'sub_new_student',
        email: 'new.google@smartface.pro',
        email_verified: true,
        name: 'New Google Student',
        picture: 'https://lh3.googleusercontent.com/a/avatar',
        iss: 'https://accounts.google.com',
        nonce,
      };
      const okCb = await fetch(`${baseUrl}/google/callback?code=valid_code&state=${state}`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.strictEqual(okCb.status, 302);
      assert.ok((okCb.headers.get('location') || '').includes('/auth/oauth/callback?provider=google'));
      assert.ok((okCb.headers.get('set-cookie') || '').includes('HttpOnly'));
      const createdGoogleUser = usersBySub.get('sub_new_student');
      assert.strictEqual(createdGoogleUser.role, 'student');
      assert.strictEqual(createdGoogleUser.profilePhotoUrl, 'https://lh3.googleusercontent.com/a/avatar');
      assert.strictEqual(createdGoogleUser.avatar_url, 'https://lh3.googleusercontent.com/a/avatar');
      console.log('  ✅ 3. New Google account registration, photo persistence, & HttpOnly cookie passed');

      // 3b. Existing Google user without custom upload syncs Google profile photo on login response
      createdGoogleUser.avatar_url = null;
      createdGoogleUser.profilePhotoUrl = null;
      const syncLoginRes = await fetch(`${baseUrl}/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'valid.id.token' }),
      });
      const syncBody = await syncLoginRes.json();
      assert.strictEqual(syncLoginRes.status, 200);
      assert.strictEqual(syncBody.profilePhotoUrl, 'https://lh3.googleusercontent.com/a/avatar');
      assert.strictEqual(syncBody.avatar_url, 'https://lh3.googleusercontent.com/a/avatar');
      assert.strictEqual(syncBody.data?.user?.profilePhotoUrl, 'https://lh3.googleusercontent.com/a/avatar');
      assert.strictEqual(syncBody.data?.user?.avatar_url, 'https://lh3.googleusercontent.com/a/avatar');
      console.log('  ✅ 3b. Existing Google user profile photo sync in auth response passed');
    }

    // 4. No auto-merge on email match (409 ACCOUNT_LINK_REQUIRED)
    {
      usersByEmail.set('existing@smartface.pro', {
        _id: new mongoose.Types.ObjectId(),
        email: 'existing@smartface.pro',
        role: 'admin',
        account_status: 'active',
        oauth_providers: [],
      });
      mockPayload = {
        sub: 'sub_attacker_or_unlinked',
        email: 'existing@smartface.pro',
        email_verified: true,
        iss: 'https://accounts.google.com',
      };
      const mergeRes = await fetch(`${baseUrl}/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'valid.id.token' }),
      });
      assert.strictEqual(mergeRes.status, 409);
      console.log('  ✅ 4. Unlinked email collision blocked (409 ACCOUNT_LINK_REQUIRED) passed');
    }

    // 5. Linked Google user: suspended account (403), revoked institution (403), MFA enforced
    {
      const colId = '507f1f77bcf86cd799439022';
      colleges.set(colId, { _id: colId, is_active: true, lifecycle_status: 'active' });
      const linkedUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'linked.admin@smartface.pro',
        full_name: 'Linked Admin',
        role: 'admin',
        college_id: colId,
        account_status: 'suspended',
        institutions: [{ college_id: colId, status: 'active', role: 'admin' }],
        oauth_providers: [{ provider: 'google', provider_user_id: 'sub_linked_admin', email: 'linked.admin@smartface.pro' }],
        mfa: { enabled: false },
      };
      usersBySub.set('sub_linked_admin', linkedUser);
      usersByEmail.set(linkedUser.email, linkedUser);
      mockPayload = {
        sub: 'sub_linked_admin',
        email: linkedUser.email,
        email_verified: true,
        iss: 'https://accounts.google.com',
      };

      const suspRes = await fetch(`${baseUrl}/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'valid.id.token' }),
      });
      assert.strictEqual(suspRes.status, 403);

      linkedUser.account_status = 'active';
      linkedUser.institutions[0].status = 'revoked';
      const revRes = await fetch(`${baseUrl}/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'valid.id.token' }),
      });
      assert.strictEqual(revRes.status, 403, 'Revoked institution membership must be blocked on Google login');

      linkedUser.institutions[0].status = 'active';
      linkedUser.mfa = { enabled: true };
      const mfaRes = await fetch(`${baseUrl}/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: 'valid.id.token' }),
      });
      const mfaBody = await mfaRes.json();
      assert.strictEqual(mfaRes.status, 200);
      assert.strictEqual(mfaBody.mfa_required, true);
      assert.ok(mfaBody.mfa_token);
      console.log('  ✅ 5. Suspended account, revoked institution, & MFA enforcement passed');
    }

    // 6. Concurrent new Google registration & DB down (503) & unconfigured (503)
    {
      mockPayload = {
        sub: 'sub_concurrent',
        email: 'concurrent.g@smartface.pro',
        email_verified: true,
        iss: 'https://accounts.google.com',
      };
      // Simulate pre-check race by temporarily returning null for findOne
      const realFindOne = User.findOne;
      User.findOne = () => withLean(null);
      const [c1, c2] = await Promise.all([
        fetch(`${baseUrl}/google`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: 't1' }) }),
        fetch(`${baseUrl}/google`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: 't2' }) }),
      ]);
      User.findOne = realFindOne;
      assert.deepStrictEqual([c1.status, c2.status].sort(), [200, 409]);

      Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
      const dbDown = await fetch(`${baseUrl}/google`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: 't1' }) });
      assert.strictEqual(dbDown.status, 503);
      Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

      const prevId = process.env.GOOGLE_CLIENT_ID;
      process.env.GOOGLE_CLIENT_ID = '';
      const unconf = await fetch(`${baseUrl}/google`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken: 't1' }) });
      assert.strictEqual(unconf.status, 503);
      process.env.GOOGLE_CLIENT_ID = prevId;
      console.log('  ✅ 6. Concurrency conflict, DB down (503), & unconfigured (503) passed');
    }
  } finally {
    OAuth2Client.prototype.verifyIdToken = orig.VerifyIdToken;
    OAuth2Client.prototype.getToken = orig.GetToken;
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

  console.log('🎉 ALL ENTERPRISE GOOGLE OAUTH TESTS PASSED!');
}

run().catch((e) => {
  console.error('❌ Google OAuth test failed:', e);
  process.exit(1);
});
