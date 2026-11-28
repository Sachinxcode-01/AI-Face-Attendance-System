'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_phase03_auth_secret_key_32chars_min';

const authRoutes = require('../../src/routes/auth');
const { AuthService, totpService, otpService, authPolicy } = require('../../src/modules/auth');
const User = require('../../src/models/User');
const Otp = require('../../src/models/Otp');
const UserSession = require('../../src/models/UserSession');
const Invitation = require('../../src/models/Invitation');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');

async function run() {
  console.log('=== RUNNING PHASE 03 AUTHENTICATION & IDENTITY CONSOLIDATION SUITE ===');

  // 1. Policy & Cryptographic Unit Checks
  {
    assert.strictEqual(authPolicy.validatePasswordPolicy('short', 'a@b.com') !== null, true);
    assert.strictEqual(authPolicy.validatePasswordPolicy('StrongPass!2026', 'a@b.com'), null);
    assert.notStrictEqual(authPolicy.resolveSafePortalRedirect('https://evil.example.com'), 'https://evil.example.com');
    assert.strictEqual(authPolicy.resolveSafePortalRedirect('https://evil.example.com'), authPolicy.getAllowedPortalOrigins()[0]);
    assert.strictEqual(authPolicy.resolveSafePortalRedirect('http://localhost:3001/auth/login'), 'http://localhost:3001');
    assert.strictEqual(otpService.hashOtp('A@B.com', 'login', '123456'), otpService.hashOtp('a@b.com', 'login', '123456'));
    assert.notStrictEqual(otpService.hashOtp('a@b.com', 'login', '123456'), otpService.hashOtp('a@b.com', 'password_reset', '123456'));
    console.log('  ✅ 1. Password policy, open-redirect guard, and purpose-bound OTP hashing passed');
  }

  // Ephemeral Express app for HTTP route tests (mocked Mongoose models)
  const app = express();
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/v1/auth`;

  const origReadyState = mongoose.connection.readyState;
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

  const orig = {
    UserFindOne: User.findOne,
    UserFindById: User.findById,
    UserUpdateOne: User.updateOne,
    UserFindOneAndUpdate: User.findOneAndUpdate,
    UserSave: User.prototype.save,
    OtpFindOne: Otp.findOne,
    OtpFindOneAndDelete: Otp.findOneAndDelete,
    OtpFindOneAndUpdate: Otp.findOneAndUpdate,
    OtpDeleteOne: Otp.deleteOne,
    OtpUpdateOne: Otp.updateOne,
    SessCreate: UserSession.create,
    SessFindOne: UserSession.findOne,
    SessExists: UserSession.exists,
    SessDeleteOne: UserSession.deleteOne,
    SessDeleteMany: UserSession.deleteMany,
    SessFind: UserSession.find,
    InvCreate: Invitation.create,
    InvFindOneAndUpdate: Invitation.findOneAndUpdate,
    AuditCreate: AttendanceAuditLog.create,
  };

  AttendanceAuditLog.create = async () => ({});

  // Helper to stub UserSession for authenticated requests (supports both awaited and .lean())
  const sessions = new Map();
  const withLean = (val) => Object.assign(Promise.resolve(val), { lean: async () => val });
  UserSession.create = async (doc) => {
    const rec = { _id: new mongoose.Types.ObjectId(), ...doc, save: async () => rec };
    sessions.set(doc.tokenHash, rec);
    return rec;
  };
  UserSession.findOne = (q) => {
    if (q.tokenHash) return withLean(sessions.get(q.tokenHash) || null);
    if (q.refreshTokenHash) {
      for (const s of sessions.values()) {
        if (s.refreshTokenHash === q.refreshTokenHash) return withLean(s);
      }
      return withLean(null);
    }
    if (q.revokedRefreshTokenHashes) {
      for (const s of sessions.values()) {
        if ((s.revokedRefreshTokenHashes || []).includes(q.revokedRefreshTokenHashes)) return withLean(s);
      }
      return withLean(null);
    }
    return withLean(null);
  };
  UserSession.find = () => ({ select: () => ({ lean: async () => [] }), sort: () => ({ lean: async () => [] }) });
  UserSession.exists = async () => false;
  UserSession.deleteOne = async (q) => {
    for (const [k, s] of sessions.entries()) {
      if ((q._id && s._id === q._id) || (q.tokenHash && s.tokenHash === q.tokenHash)) sessions.delete(k);
    }
  };
  UserSession.deleteMany = async () => { };

  try {
    // 2. Concurrent registration E11000 handling & enumeration protection
    {
      User.findOne = async () => null;
      User.prototype.save = async () => {
        const err = new Error('E11000 duplicate key');
        err.code = 11000;
        throw err;
      };
      const res = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'race@example.com', full_name: 'Race User', role: 'student', password: 'StrongPassword@2026' })
      });
      assert.strictEqual(res.status, 400, 'Concurrent E11000 must return 400 generic error, not 500');
      console.log('  ✅ 2. Concurrent registration E11000 duplicate prevention passed');
    }

    // 3. Account enumeration parity on /login-password (unknown email vs wrong password)
    {
      User.findOne = async () => null;
      const r1 = await fetch(`${baseUrl}/login-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'missing@example.com', password: 'WrongPassword@1' })
      });
      const b1 = await r1.json();

      const pwHash = await AuthService.hashPassword('CorrectPass@2026');
      User.findOne = async () => ({
        _id: new mongoose.Types.ObjectId(),
        email: 'real@example.com',
        role: 'student',
        account_status: 'active',
        password: pwHash,
        failedLoginAttempts: 0,
        save: async () => { }
      });
      const r2 = await fetch(`${baseUrl}/login-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'real@example.com', password: 'WrongPassword@1' })
      });
      const b2 = await r2.json();
      assert.strictEqual(r1.status, 401);
      assert.strictEqual(r2.status, 401);
      assert.strictEqual(b1.detail, b2.detail, 'Login failure message must be identical to prevent enumeration');
      console.log('  ✅ 3. Login enumeration protection passed');
    }

    // 4. Atomic OTP redemption & concurrent replay prevention
    {
      const email = 'otp-replay@example.com';
      const otpPlain = '654321';
      let otpDoc = {
        _id: 'otp_1',
        email,
        type: 'login',
        role: 'student',
        otp: otpService.hashOtp(email, 'login', otpPlain),
        expiry: new Date(Date.now() + 60000),
        attempts: 0,
        deliveryStatus: 'sent'
      };
      Otp.findOne = async (q) => (otpDoc && otpDoc.email === q.email && otpDoc.type === q.type ? otpDoc : null);
      Otp.findOneAndDelete = async (q) => {
        if (otpDoc && otpDoc._id === q._id && otpDoc.otp === q.otp) {
          const consumed = otpDoc;
          otpDoc = null;
          return consumed;
        }
        return null;
      };
      User.findOne = async () => ({ _id: 'u1', email, role: 'student', account_status: 'active', full_name: 'OTP User' });
      User.updateOne = async () => ({});

      const [resA, resB] = await Promise.all([
        fetch(`${baseUrl}/login-otp/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, otp: otpPlain })
        }),
        fetch(`${baseUrl}/login-otp/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, otp: otpPlain })
        })
      ]);
      const statuses = [resA.status, resB.status].sort();
      assert.deepStrictEqual(statuses, [200, 401], `Concurrent OTP replay must yield [200, 401], got ${statuses}`);
      console.log('  ✅ 4. Atomic OTP redemption & concurrent replay prevention passed');
    }

    // 5. Google & GitHub OAuth state, PKCE, nonce & unconfigured fail-closed checks
    {
      const prevG = process.env.GOOGLE_CLIENT_ID;
      process.env.GOOGLE_CLIENT_ID = 'dummy-google-client-id';
      const gInit = await fetch(`${baseUrl}/google`, { redirect: 'manual' });
      assert.strictEqual(gInit.status, 302);
      const loc = gInit.headers.get('location') || '';
      assert.ok(loc.includes('code_challenge_method=S256'), 'Google OAuth must use PKCE S256');
      assert.ok(loc.includes('nonce='), 'Google OAuth must include OIDC nonce');
      process.env.GOOGLE_CLIENT_ID = prevG;

      const prevGh = process.env.GITHUB_CLIENT_ID;
      process.env.GITHUB_CLIENT_ID = 'dummy-gh-client-id';
      const ghInit = await fetch(`${baseUrl}/github`, { redirect: 'manual' });
      assert.strictEqual(ghInit.status, 302);
      const ghLoc = ghInit.headers.get('location') || '';
      assert.ok(ghLoc.includes('code_challenge_method=S256'), 'GitHub OAuth must use PKCE S256');
      assert.ok(!ghLoc.includes('repo'), 'GitHub OAuth must not request repo scope');
      process.env.GITHUB_CLIENT_ID = prevGh;
      console.log('  ✅ 5. Google (PKCE + nonce) & GitHub (PKCE + minimal scope) OAuth initiation passed');
    }

    // 6. MFA Challenge atomic recovery code consumption & MFA disable requires TOTP
    {
      const secret = totpService.generateTotpSecret();
      const encrypted = totpService.encryptSecret(secret);
      const { plain, hashes } = totpService.generateRecoveryCodes(2);
      let userRec = {
        _id: 'mfa_user_1',
        email: 'mfa@example.com',
        role: 'admin',
        account_status: 'active',
        full_name: 'MFA Admin',
        password: await AuthService.hashPassword('AdminPass@2026'),
        mfa: { enabled: true, totp_secret_encrypted: encrypted, recovery_code_hashes: [...hashes] }
      };
      User.findOne = async () => userRec;
      User.findOneAndUpdate = async (q, update) => {
        const pullHash = update?.$pull?.['mfa.recovery_code_hashes'];
        if (pullHash && userRec.mfa.recovery_code_hashes.includes(pullHash)) {
          userRec.mfa.recovery_code_hashes = userRec.mfa.recovery_code_hashes.filter(h => h !== pullHash);
          return userRec;
        }
        return null;
      };

      const mfaToken = AuthService.createAccessToken({ sub: userRec.email, role: 'admin', mfa_pending: true }, 5);
      const [c1, c2] = await Promise.all([
        fetch(`${baseUrl}/mfa/challenge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mfa_token: mfaToken, code: plain[0] })
        }),
        fetch(`${baseUrl}/mfa/challenge`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mfa_token: mfaToken, code: plain[0] })
        })
      ]);
      assert.deepStrictEqual([c1.status, c2.status].sort(), [200, 401], 'Recovery code must be single-use under concurrency');

      // MFA disable with password alone (no TOTP code) must be rejected
      const adminTok = AuthService.createAccessToken({ sub: userRec.email, role: 'admin' });
      const adminHash = crypto.createHash('sha256').update(adminTok).digest('hex');
      sessions.set(adminHash, { _id: 's_admin', userId: userRec.email, tokenHash: adminHash, expiry: new Date(Date.now() + 60000) });
      User.findOne = (q) => ({
        lean: async () => userRec,
        ...userRec
      });
      const disRes = await fetch(`${baseUrl}/mfa/disable`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminTok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: 'AdminPass@2026' })
      });
      assert.strictEqual(disRes.status, 401, 'Disabling MFA without valid TOTP code must fail');
      console.log('  ✅ 6. MFA atomic recovery code & TOTP-guarded disable passed');
    }

    // 7. Refresh token rotation & theft/reuse revocation
    {
      const tok = AuthService.createAccessToken({ sub: 'sess@example.com', role: 'student' });
      const tokHash = crypto.createHash('sha256').update(tok).digest('hex');
      const refresh1 = 'r1_' + crypto.randomBytes(16).toString('hex');
      const refresh1Hash = crypto.createHash('sha256').update(refresh1).digest('hex');
      sessions.set(tokHash, {
        _id: 'sess_1',
        userId: 'sess@example.com',
        tokenHash: tokHash,
        refreshTokenHash: refresh1Hash,
        revokedRefreshTokenHashes: [],
        remember_me: false,
        expiry: new Date(Date.now() + 60000),
        save: async function () {
          sessions.delete(tokHash);
          sessions.set(this.tokenHash, this);
        }
      });
      User.findOne = async () => ({ _id: 'u_sess', email: 'sess@example.com', role: 'student', account_status: 'active' });

      const refRes = await fetch(`${baseUrl}/token/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh1 })
      });
      assert.strictEqual(refRes.status, 200);
      const refBody = await refRes.json();
      assert.ok(refBody.refresh_token && refBody.refresh_token !== refresh1);

      // Replaying old refresh1 must trigger reuse detection and revoke session
      const replayRes = await fetch(`${baseUrl}/token/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh1 })
      });
      assert.strictEqual(replayRes.status, 401);
      console.log('  ✅ 7. Refresh token rotation & reuse detection passed');
    }

    // 8. Provider unlinking final-method guard & linking reauth guard
    {
      const u = {
        _id: 'u_link',
        email: 'link@example.com',
        role: 'student',
        account_status: 'active',
        password: null,
        oauth_providers: [{ provider: 'google', provider_user_id: 'g123', email: 'link@example.com' }]
      };
      const tok = AuthService.createAccessToken({ sub: u.email, role: 'student' });
      const tokHash = crypto.createHash('sha256').update(tok).digest('hex');
      sessions.set(tokHash, { _id: 's_link', userId: u.email, tokenHash: tokHash, expiry: new Date(Date.now() + 60000) });
      User.findOne = () => ({ lean: async () => u, ...u });

      const unlinkRes = await fetch(`${baseUrl}/providers/google`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${tok}` }
      });
      assert.strictEqual(unlinkRes.status, 400, 'Must not unlink final authentication method');

      const linkRes = await fetch(`${baseUrl}/providers/github/link`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'gh_code' })
      });
      assert.strictEqual(linkRes.status, 401, 'Linking provider without reauthentication must fail with 401');
      console.log('  ✅ 8. Provider linking reauth & final-method unlink protection passed');
    }

    // 9. Institution switch restriction & invitation role guard
    {
      const u = {
        _id: 'u_inst',
        email: 'inst@example.com',
        role: 'student',
        college_id: 'col_A',
        account_status: 'active',
        institutions: [{ college_id: 'col_A', status: 'active', role: 'student' }]
      };
      const tok = AuthService.createAccessToken({ sub: u.email, role: 'student' });
      const tokHash = crypto.createHash('sha256').update(tok).digest('hex');
      sessions.set(tokHash, { _id: 's_inst', userId: u.email, tokenHash: tokHash, expiry: new Date(Date.now() + 60000) });
      User.findOne = () => ({ lean: async () => u, ...u });

      const switchRes = await fetch(`${baseUrl}/switch-institution`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ college_id: 'col_B' })
      });
      assert.strictEqual(switchRes.status, 403, 'Switching to unjoined institution must return 403');
      console.log('  ✅ 9. Institution membership restriction passed');
    }
  } finally {
    User.findOne = orig.UserFindOne;
    User.findById = orig.UserFindById;
    User.updateOne = orig.UserUpdateOne;
    User.findOneAndUpdate = orig.UserFindOneAndUpdate;
    User.prototype.save = orig.UserSave;
    Otp.findOne = orig.OtpFindOne;
    Otp.findOneAndDelete = orig.OtpFindOneAndDelete;
    Otp.findOneAndUpdate = orig.OtpFindOneAndUpdate;
    Otp.deleteOne = orig.OtpDeleteOne;
    Otp.updateOne = orig.OtpUpdateOne;
    UserSession.create = orig.SessCreate;
    UserSession.findOne = orig.SessFindOne;
    UserSession.exists = orig.SessExists;
    UserSession.deleteOne = orig.SessDeleteOne;
    UserSession.deleteMany = orig.SessDeleteMany;
    UserSession.find = orig.SessFind;
    Invitation.create = orig.InvCreate;
    Invitation.findOneAndUpdate = orig.InvFindOneAndUpdate;
    AttendanceAuditLog.create = orig.AuditCreate;
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReadyState, configurable: true });
    server.close();
  }

  console.log('🎉 ALL PHASE 03 AUTHENTICATION & IDENTITY CONSOLIDATION TESTS PASSED!');
}

run().catch((err) => {
  console.error('❌ Phase 03 test failed:', err);
  process.exit(1);
});
