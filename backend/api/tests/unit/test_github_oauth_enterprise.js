'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_github_oauth_secret_32_chars_min';
process.env.GITHUB_CLIENT_ID = 'test-gh-client-id';
process.env.GITHUB_CLIENT_SECRET = 'test-gh-client-secret';

const authRoutes = require('../../src/routes/auth');
const User = require('../../src/models/User');
const College = require('../../src/models/College');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');

async function run() {
  console.log('=== RUNNING ENTERPRISE GITHUB OAUTH TEST SUITE (MOCKED PROVIDER) ===');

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

  let mockGhTokenOk = true;
  let mockGhUser = { id: 1001, login: 'octocat', name: 'Octo Cat', avatar_url: 'https://avatars.githubusercontent.com/u/1001' };
  let mockGhEmails = [{ email: 'octocat@smartface.pro', primary: true, verified: true }];

  global.fetch = async (targetUrl, opts) => {
    if (String(targetUrl).startsWith(`http://127.0.0.1:${port}`)) {
      return origFetch(targetUrl, opts);
    }
    if (String(targetUrl).includes('github.com/login/oauth/access_token')) {
      return mockGhTokenOk
        ? { ok: true, json: async () => ({ access_token: 'gho_mock_access' }) }
        : { ok: false, json: async () => ({ error: 'bad_verification_code' }) };
    }
    if (String(targetUrl).includes('api.github.com/user/emails')) {
      return { ok: true, json: async () => mockGhEmails };
    }
    if (String(targetUrl).includes('api.github.com/user')) {
      return { ok: true, json: async () => mockGhUser };
    }
    return origFetch(targetUrl, opts);
  };

  User.findOne = (q) => {
    if (q && q['oauth_providers.provider'] === 'github' && q['oauth_providers.provider_user_id']) {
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
    // 1. Initiation: PKCE S256, state, minimal scopes (no repo), open-redirect protection
    const initRes = await origFetch(`${baseUrl}/github?redirect_origin=https://evil.example.com`, { redirect: 'manual' });
    assert.strictEqual(initRes.status, 302);
    const authUrl = new URL(initRes.headers.get('location'));
    assert.strictEqual(authUrl.origin, 'https://github.com');
    assert.strictEqual(authUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.strictEqual(authUrl.searchParams.get('scope'), 'read:user user:email');
    const state = authUrl.searchParams.get('state');
    const stateCookiePair = (initRes.headers.get('set-cookie') || '').split(';')[0];
    console.log('  ✅ 1. GitHub OAuth initiation (PKCE, state, minimal scopes) passed');

    // 2. Callback security: cancellation, invalid state, missing verified email, XSS mobile fallback
    {
      const cancelRes = await origFetch(`${baseUrl}/github/callback?error=access_denied`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((cancelRes.headers.get('location') || '').includes('error=oauth_cancelled'));

      const badStateRes = await origFetch(`${baseUrl}/github/callback?code=abc&state=wrong`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((badStateRes.headers.get('location') || '').includes('error=invalid_oauth_state'));

      mockGhEmails = [{ email: 'unverified@smartface.pro', primary: true, verified: false }];
      const unverifiedRes = await origFetch(`${baseUrl}/github/callback?code=abc&state=${state}`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.ok((unverifiedRes.headers.get('location') || '').includes('error=unverified_email'));

      const xssRes = await origFetch(`${baseUrl}/github/callback?code=%3Cscript%3Ealert(1)%3C%2Fscript%3E`);
      assert.strictEqual(xssRes.status, 400);
      console.log('  ✅ 2. Callback cancellation, state, unverified email, & XSS guard passed');
    }

    // 3. Private email resolution (prefers verified non-noreply email) & new user creation
    {
      mockGhEmails = [
        { email: '1001+octo@users.noreply.github.com', primary: true, verified: true },
        { email: 'private.verified@smartface.pro', primary: false, verified: true },
      ];
      const okCb = await origFetch(`${baseUrl}/github/callback?code=valid_gh_code&state=${state}`, {
        headers: { Cookie: stateCookiePair },
        redirect: 'manual',
      });
      assert.strictEqual(okCb.status, 302);
      assert.ok((okCb.headers.get('location') || '').includes('/auth/oauth/callback?provider=github'));
      assert.ok((okCb.headers.get('set-cookie') || '').includes('HttpOnly'));
      assert.strictEqual(usersBySub.get('1001').email, 'private.verified@smartface.pro');
      console.log('  ✅ 3. Private email resolution & new GitHub user creation passed');
    }

    // 4. Username change resilience (lookup by numeric ID) & no auto-merge on email match
    {
      mockGhUser = { id: 1001, login: 'renamed_octo', name: 'Renamed', avatar_url: 'https://avatars.githubusercontent.com/u/1001' };
      const renamedRes = await origFetch(`${baseUrl}/github`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(renamedRes.status, 200);

      usersByEmail.set('existing.gh@smartface.pro', {
        _id: new mongoose.Types.ObjectId(),
        email: 'existing.gh@smartface.pro',
        role: 'teacher',
        account_status: 'active',
        oauth_providers: [],
      });
      mockGhUser = { id: 2002, login: 'other', name: 'Other', avatar_url: 'https://avatars.githubusercontent.com/u/2002' };
      mockGhEmails = [{ email: 'existing.gh@smartface.pro', primary: true, verified: true }];
      const mergeRes = await origFetch(`${baseUrl}/github`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(mergeRes.status, 409);
      console.log('  ✅ 4. Numeric ID stability across username changes & 409 no-auto-merge passed');
    }

    // 5. Suspended account (403), revoked institution (403), MFA enforced
    {
      const colId = '507f1f77bcf86cd799439033';
      colleges.set(colId, { _id: colId, is_active: true, lifecycle_status: 'active' });
      const linkedUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'linked.gh@smartface.pro',
        full_name: 'Linked GH Admin',
        role: 'admin',
        college_id: colId,
        account_status: 'suspended',
        institutions: [{ college_id: colId, status: 'active', role: 'admin' }],
        oauth_providers: [{ provider: 'github', provider_user_id: '3003', email: 'linked.gh@smartface.pro' }],
        mfa: { enabled: false },
      };
      usersBySub.set('3003', linkedUser);
      usersByEmail.set(linkedUser.email, linkedUser);
      mockGhUser = { id: 3003, login: 'linked_admin', name: 'Linked Admin' };
      mockGhEmails = [{ email: linkedUser.email, primary: true, verified: true }];

      const suspRes = await origFetch(`${baseUrl}/github`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(suspRes.status, 403);

      linkedUser.account_status = 'active';
      linkedUser.institutions[0].status = 'revoked';
      const revRes = await origFetch(`${baseUrl}/github`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'valid_code' }),
      });
      assert.strictEqual(revRes.status, 403);

      linkedUser.institutions[0].status = 'active';
      linkedUser.mfa = { enabled: true };
      const mfaRes = await origFetch(`${baseUrl}/github`, {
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

    // 6. Concurrency conflict, DB down (503), & unconfigured (503)
    {
      mockGhUser = { id: 4004, login: 'conc', name: 'Conc' };
      mockGhEmails = [{ email: 'conc.gh@smartface.pro', primary: true, verified: true }];
      const realFindOne = User.findOne;
      User.findOne = () => withLean(null);
      const [c1, c2] = await Promise.all([
        origFetch(`${baseUrl}/github`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'c1' }) }),
        origFetch(`${baseUrl}/github`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'c2' }) }),
      ]);
      User.findOne = realFindOne;
      assert.deepStrictEqual([c1.status, c2.status].sort(), [200, 409]);

      Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
      const dbDown = await origFetch(`${baseUrl}/github`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'c1' }) });
      assert.strictEqual(dbDown.status, 503);
      Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

      const prevSecret = process.env.GITHUB_CLIENT_SECRET;
      process.env.GITHUB_CLIENT_SECRET = '';
      const unconf = await origFetch(`${baseUrl}/github`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'c1' }) });
      assert.strictEqual(unconf.status, 503);
      process.env.GITHUB_CLIENT_SECRET = prevSecret;
      console.log('  ✅ 6. Concurrency conflict, DB down (503), & unconfigured (503) passed');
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

  console.log('🎉 ALL ENTERPRISE GITHUB OAUTH TESTS PASSED!');
}

run().catch((e) => {
  console.error('❌ GitHub OAuth test failed:', e);
  process.exit(1);
});
