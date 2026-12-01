'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_signin_prod_secret_key_32_chars';

const requestIdMiddleware = require('../../src/shared/middleware/requestId');
const authRoutes = require('../../src/routes/auth');
const { AuthService, passwordService } = require('../../src/modules/auth');
const User = require('../../src/models/User');
const College = require('../../src/models/College');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');

async function run() {
  console.log('=== RUNNING PRODUCTION SIGN IN TEST SUITE ===');

  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/api/v1/auth/login-password`;

  const origReady = mongoose.connection.readyState;
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

  const orig = {
    UserFindOne: User.findOne,
    UserUpdateOne: User.updateOne,
    CollegeFindById: College.findById,
    SessCreate: UserSession.create,
    SessExists: UserSession.exists,
    AuditCreate: AttendanceAuditLog.create,
  };

  const withLean = (val) => Object.assign(Promise.resolve(val), {
    select: () => withLean(val),
    lean: async () => val,
  });

  let createdSessions = [];
  let lastUserUpdate = null;
  let mockUser = null;
  let mockCollege = null;

  User.findOne = () => withLean(mockUser);
  User.updateOne = async (_q, u) => {
    lastUserUpdate = u;
    if (mockUser && u?.$inc?.failedLoginAttempts) {
      mockUser.failedLoginAttempts = (mockUser.failedLoginAttempts || 0) + u.$inc.failedLoginAttempts;
    }
    if (mockUser && u?.$set) {
      Object.assign(mockUser, u.$set);
    }
    return {};
  };
  College.findById = () => withLean(mockCollege);
  UserSession.create = async (doc) => {
    const rec = { _id: new mongoose.Types.ObjectId(), ...doc };
    createdSessions.push(rec);
    return rec;
  };
  UserSession.exists = async () => true;
  AttendanceAuditLog.create = async () => ({});

  try {
    const scryptHash = await AuthService.hashPassword('ValidPass@2026');
    assert.ok(scryptHash.startsWith('$scrypt$'), 'New password hashes must use scrypt');

    // 1. Valid credentials across all 5 roles + session fixation prevention + no password leakage
    const seenJtis = new Set();
    const seenFamilies = new Set();
    for (const role of ['student', 'teacher', 'admin', 'parent', 'super_admin']) {
      mockCollege = { _id: '507f1f77bcf86cd799439011', is_active: true, lifecycle_status: 'active' };
      mockUser = {
        _id: new mongoose.Types.ObjectId(),
        email: `${role}@smartface.pro`,
        full_name: `Test ${role}`,
        role,
        college_id: role === 'super_admin' ? null : '507f1f77bcf86cd799439011',
        account_status: 'active',
        email_verified: true,
        password: scryptHash,
        failedLoginAttempts: 0,
      };
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `  ${role.toUpperCase()}@SMARTFACE.PRO `, password: 'ValidPass@2026' }),
      });
      const body = await res.json();
      assert.strictEqual(res.status, 200, `Role ${role} login failed: ${JSON.stringify(body)}`);
      assert.strictEqual(body.role, role);
      assert.ok(res.headers.get('x-request-id'), 'X-Request-ID header must be present');
      assert.strictEqual(JSON.stringify(body).includes(scryptHash), false, 'Password hash must never leak');
      const decoded = AuthService.decodeToken(body.access_token);
      assert.ok(decoded && decoded.jti && !seenJtis.has(decoded.jti), 'Each login must issue a unique jti');
      seenJtis.add(decoded.jti);
      const latestSession = createdSessions[createdSessions.length - 1];
      assert.ok(!seenFamilies.has(latestSession.refreshTokenFamily), 'Each login must create a new session family');
      seenFamilies.add(latestSession.refreshTokenFamily);
    }
    console.log('  ✅ 1. All 5 roles, email normalization, X-Request-ID, & session fixation prevention passed');

    // 2. Remember Me vs Standard session expiry & HttpOnly cookie
    {
      mockUser.role = 'student';
      mockUser.email = 'rem@smartface.pro';
      const rStd = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3001' },
        body: JSON.stringify({ email: 'rem@smartface.pro', password: 'ValidPass@2026', remember_me: false }),
      });
      const stdSession = createdSessions[createdSessions.length - 1];
      const stdBody = await rStd.json();
      assert.strictEqual(stdBody.refresh_token, undefined, 'Browser client must not receive refresh_token in JSON');
      assert.ok((rStd.headers.get('set-cookie') || '').includes('HttpOnly'), 'Refresh cookie must be HttpOnly');
      assert.strictEqual(stdSession.remember_me, false);

      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:3001' },
        body: JSON.stringify({ email: 'rem@smartface.pro', password: 'ValidPass@2026', remember_me: true }),
      });
      const remSession = createdSessions[createdSessions.length - 1];
      assert.strictEqual(remSession.remember_me, true);
      assert.ok(remSession.expiry.getTime() - stdSession.expiry.getTime() > 20 * 24 * 60 * 60 * 1000);
      console.log('  ✅ 2. Remember Me 30d vs 7d & HttpOnly browser cookie delivery passed');
    }

    // 3. Invalid email, empty credentials, invalid password & non-existing account parity
    {
      const emptyRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: '', password: '' }),
      });
      assert.strictEqual(emptyRes.status, 400);

      const badEmailRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'not-an-email', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(badEmailRes.status, 400);

      mockUser = null;
      const missingRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'missing@smartface.pro', password: 'ValidPass@2026' }),
      });
      const missingBody = await missingRes.json();

      mockUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'user@smartface.pro',
        role: 'student',
        account_status: 'active',
        password: scryptHash,
        failedLoginAttempts: 0,
      };
      const badPwRes = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'user@smartface.pro', password: 'WrongPassword!1' }),
      });
      const badPwBody = await badPwRes.json();
      assert.strictEqual(missingRes.status, 401);
      assert.strictEqual(badPwRes.status, 401);
      assert.strictEqual(missingBody.detail, badPwBody.detail, 'Enumeration protection: identical 401 detail required');
      console.log('  ✅ 3. Validation (empty/invalid email) & account enumeration protection passed');
    }

    // 4. Suspended, pending, revoked membership, suspended college, & wrong role selection
    {
      mockUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'elig@smartface.pro',
        role: 'student',
        college_id: '507f1f77bcf86cd799439011',
        account_status: 'suspended',
        password: scryptHash,
      };
      let r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'elig@smartface.pro', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(r.status, 403);

      mockUser.account_status = 'pending';
      r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'elig@smartface.pro', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(r.status, 403);

      mockUser.account_status = 'active';
      mockUser.institutions = [{ college_id: '507f1f77bcf86cd799439011', status: 'revoked', role: 'student' }];
      r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'elig@smartface.pro', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(r.status, 403);

      mockUser.institutions = [{ college_id: '507f1f77bcf86cd799439011', status: 'active', role: 'student' }];
      mockCollege = { _id: '507f1f77bcf86cd799439011', is_active: false, lifecycle_status: 'suspended' };
      r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'elig@smartface.pro', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(r.status, 403);

      mockCollege = { _id: '507f1f77bcf86cd799439011', is_active: true, lifecycle_status: 'active' };
      r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'elig@smartface.pro', password: 'ValidPass@2026', role: 'admin' }),
      });
      assert.strictEqual(r.status, 403, 'Requesting unauthorized role must fail with 403');
      console.log('  ✅ 4. Suspended, pending, revoked membership, suspended college, & role restriction passed');
    }

    // 5. Required MFA (must NOT create a session before MFA challenge)
    {
      const beforeCount = createdSessions.length;
      mockUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'mfa@smartface.pro',
        role: 'admin',
        account_status: 'active',
        password: scryptHash,
        mfa: { enabled: true },
      };
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'mfa@smartface.pro', password: 'ValidPass@2026' }),
      });
      const b = await r.json();
      assert.strictEqual(r.status, 200);
      assert.strictEqual(b.mfa_required, true);
      assert.ok(b.mfa_token);
      assert.strictEqual(createdSessions.length, beforeCount, 'Must not create UserSession before MFA passes');
      console.log('  ✅ 5. Required MFA enforcement & pre-MFA session prevention passed');
    }

    // 6. Legacy bcrypt hash transparent upgrade to scrypt
    {
      const legacyHash = await bcrypt.hash('ValidPass@2026', 6);
      assert.strictEqual(passwordService.needsRehash(legacyHash), true);
      mockUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'legacy@smartface.pro',
        role: 'student',
        account_status: 'active',
        password: legacyHash,
      };
      lastUserUpdate = null;
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'legacy@smartface.pro', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(r.status, 200);
      assert.ok(lastUserUpdate?.$set?.password?.startsWith('$scrypt$'), 'Legacy bcrypt must upgrade to scrypt on login');
      console.log('  ✅ 6. Legacy bcrypt verification & scrypt migration passed');
    }

    // 7. Repeated failed auth -> 423 lockout, Rate-limit -> 429, DB down -> 503
    {
      mockUser = {
        _id: new mongoose.Types.ObjectId(),
        email: 'lock@smartface.pro',
        role: 'student',
        account_status: 'active',
        password: scryptHash,
        failedLoginAttempts: 4,
      };
      const r5 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'lock@smartface.pro', password: 'WrongPassword!1' }),
      });
      assert.strictEqual(r5.status, 401);
      const r6 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'lock@smartface.pro', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(r6.status, 423, 'Account must be locked (423) after 5 failed attempts');

      // Rate limit test
      let got429 = false;
      for (let i = 0; i < 6; i++) {
        const rl = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-test-ratelimit': '1' },
          body: JSON.stringify({ email: 'rl@smartface.pro', password: 'WrongPassword!1' }),
        });
        if (rl.status === 429) {
          assert.ok(rl.headers.get('retry-after'), '429 must include Retry-After header');
          got429 = true;
          break;
        }
      }
      assert.strictEqual(got429, true, 'Rate limiter must return 429 after threshold');

      // DB down -> 503 fail-closed
      Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
      const dbDown = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'any@smartface.pro', password: 'ValidPass@2026' }),
      });
      assert.strictEqual(dbDown.status, 503, 'DB disconnection must fail closed with 503');
      console.log('  ✅ 7. Lockout (423), Rate Limit (429), & DB Failure (503) passed');
    }
  } finally {
    User.findOne = orig.UserFindOne;
    User.updateOne = orig.UserUpdateOne;
    College.findById = orig.CollegeFindById;
    UserSession.create = orig.SessCreate;
    UserSession.exists = orig.SessExists;
    AttendanceAuditLog.create = orig.AuditCreate;
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReady, configurable: true });
    server.close();
  }

  console.log('🎉 ALL PRODUCTION SIGN IN TESTS PASSED!');
}

run().catch((e) => {
  console.error('❌ Sign In test failed:', e);
  process.exit(1);
});
