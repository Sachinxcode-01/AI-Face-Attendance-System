'use strict';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_signup_prod_secret_key_32_chars';

const requestIdMiddleware = require('../../src/shared/middleware/requestId');
const authRoutes = require('../../src/routes/auth');
const { AuthService, otpService } = require('../../src/modules/auth');
const User = require('../../src/models/User');
const College = require('../../src/models/College');
const Otp = require('../../src/models/Otp');
const Invitation = require('../../src/models/Invitation');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');
const EmailService = require('../../src/services/emailService');

async function run() {
  console.log('=== RUNNING PRODUCTION SIGN UP TEST SUITE ===');

  const app = express();
  app.use(requestIdMiddleware);
  app.use(express.json());
  app.use('/api/v1/auth', authRoutes);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/v1/auth`;

  const origReady = mongoose.connection.readyState;
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });

  const orig = {
    UserFindOne: User.findOne,
    UserFindById: User.findById,
    UserCreate: User.create,
    UserUpdateOne: User.updateOne,
    UserFindOneAndUpdate: User.findOneAndUpdate,
    UserSave: User.prototype.save,
    CollegeFindById: College.findById,
    OtpUpdateOne: Otp.updateOne,
    OtpFindOne: Otp.findOne,
    OtpFindOneAndDelete: Otp.findOneAndDelete,
    InvFindOneAndUpdate: Invitation.findOneAndUpdate,
    InvUpdateOne: Invitation.updateOne,
    SessCreate: UserSession.create,
    SessFindOne: UserSession.findOne,
    AuditCreate: AttendanceAuditLog.create,
    SendOtp: EmailService.sendOtp,
  };

  const withLean = (val) => Object.assign(Promise.resolve(val), {
    select: () => withLean(val),
    lean: async () => val,
  });

  const usersByEmail = new Map();
  const otpsByKey = new Map();
  const sessions = new Map();
  let mockColleges = new Map();
  let mockInvites = new Map();

  User.findOne = (q) => withLean(q?.email ? (usersByEmail.get(q.email) || null) : null);
  User.findById = (id) => {
    for (const u of usersByEmail.values()) {
      if (u._id.toString() === String(id)) return withLean(u);
    }
    return withLean(null);
  };
  User.prototype.save = async function () {
    if (usersByEmail.has(this.email)) {
      const err = new Error('E11000 duplicate key');
      err.code = 11000;
      throw err;
    }
    this._id = this._id || new mongoose.Types.ObjectId();
    const stored = { ...(this.toObject ? this.toObject() : this), _id: this._id };
    usersByEmail.set(this.email, stored);
    return this;
  };
  User.create = async (doc) => {
    const _id = new mongoose.Types.ObjectId();
    const rec = { _id, ...doc };
    usersByEmail.set(doc.email, rec);
    return rec;
  };
  User.updateOne = async () => ({});
  User.findOneAndUpdate = async (q, update) => {
    const u = usersByEmail.get(q.email);
    if (!u) return null;
    if (q.account_status?.$in && !q.account_status.$in.includes(u.account_status)) return null;
    Object.assign(u, update.$set || {});
    return u;
  };
  College.findById = (id) => withLean(mockColleges.get(String(id)) || null);
  Otp.updateOne = async (filter, update) => {
    otpsByKey.set(`${filter.email}:${filter.type}`, {
      _id: `${filter.email}:${filter.type}`,
      ...update.$set,
    });
    return {};
  };
  Otp.findOne = async (q) => otpsByKey.get(`${q.email}:${q.type}`) || null;
  Otp.findOneAndDelete = async (q) => {
    for (const [k, v] of otpsByKey.entries()) {
      if (v._id === q._id && v.otp === q.otp) {
        otpsByKey.delete(k);
        return v;
      }
    }
    return null;
  };
  UserSession.create = async (doc) => {
    const rec = { _id: new mongoose.Types.ObjectId(), ...doc };
    sessions.set(doc.tokenHash, rec);
    return rec;
  };
  UserSession.findOne = (q) => withLean(q?.tokenHash ? (sessions.get(q.tokenHash) || null) : null);
  AttendanceAuditLog.create = async () => ({});

  try {
    // 1. Functional: Student & Parent public registration -> pending status, scrypt hash, 64+ char passphrase, terms consent
    {
      const longPassphrase = 'correct-horse-battery-staple-enterprise-campus-passphrase-2026-extra-long';
      assert.ok(longPassphrase.length >= 64);

      const sRes = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: '  Student.One@SmartFace.Pro ',
          full_name: 'Student One',
          role: 'student',
          password: longPassphrase,
          confirm_password: longPassphrase,
          terms_accepted: true,
          privacy_acknowledged: true,
        }),
      });
      const sBody = await sRes.json();
      assert.strictEqual(sRes.status, 201, `Student reg failed: ${JSON.stringify(sBody)}`);
      assert.strictEqual(sBody.account_status, 'pending', 'New self-registered user must be pending until email verified');
      assert.strictEqual(sBody.email_verified, false);
      assert.strictEqual(sBody.data.accessToken, null, 'Must not issue access token before verification');
      assert.ok(sRes.headers.get('x-request-id'), 'X-Request-ID required');

      const stored = usersByEmail.get('student.one@smartface.pro');
      assert.ok(stored.password.startsWith('$scrypt$'), 'Stored password must use scrypt');
      assert.strictEqual(stored.legal_consent.terms_version, '2026-01');

      // Unverified pending user CANNOT sign in before verifying email
      const preVerifyLogin = await fetch(`${baseUrl}/login-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'student.one@smartface.pro', password: longPassphrase }),
      });
      assert.strictEqual(preVerifyLogin.status, 403, 'Pending unverified account must be blocked from signing in');

      // Parent public registration
      const pRes = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'parent.one@smartface.pro',
          full_name: 'Parent One',
          role: 'parent',
          password: 'ValidCampus!2026',
          terms_accepted: true,
        }),
      });
      assert.strictEqual(pRes.status, 201);
      console.log('  ✅ 1. Student & Parent registration, 64+ char passphrase, pending activation, & consent passed');
    }

    // 2. Validation: invalid email, empty fields, weak password, mismatch, rejected terms
    {
      for (const badBody of [
        { email: 'bad-email', full_name: 'A', role: 'student', password: 'ValidCampus!2026' },
        { email: 'a@b.com', full_name: '', role: 'student', password: 'ValidCampus!2026' },
        { email: 'a@b.com', full_name: 'A', role: 'student', password: 'weak' },
        { email: 'a@b.com', full_name: 'A', role: 'student', password: 'ValidCampus!2026', confirm_password: 'OtherPassword@2026' },
        { email: 'a@b.com', full_name: 'A', role: 'student', password: 'ValidCampus!2026', terms_accepted: false },
      ]) {
        const r = await fetch(`${baseUrl}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(badBody),
        });
        assert.strictEqual(r.status, 400, `Expected 400 for ${JSON.stringify(badBody)}, got ${r.status}`);
      }
      console.log('  ✅ 2. Validation (email, empty, weak password, mismatch, terms) passed');
    }

    // 3. Security: Mass assignment, privileged role escalation, authorized admin/teacher provisioning, institution validation
    {
      // Mass assignment attempt
      const massRes = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'mass@smartface.pro',
          full_name: 'Mass User',
          role: 'student',
          password: 'ValidCampus!2026',
          account_status: 'active',
          email_verified: true,
          permissions_override: ['*'],
        }),
      });
      assert.strictEqual(massRes.status, 400, 'Mass assignment of privileged fields must be rejected with 400');

      // Public super_admin & admin & teacher blocked
      for (const rName of ['super_admin', 'admin', 'teacher', 'principal', 'hod', 'management']) {
        const r = await fetch(`${baseUrl}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: `priv-${rName}@smartface.pro`,
            full_name: 'Priv',
            role: rName,
            password: 'ValidCampus!2026',
          }),
        });
        assert.ok([401, 403].includes(r.status), `Public role=${rName} must be 401/403, got ${r.status}`);
      }

      // Authorized super_admin provisioning an admin
      const saTok = AuthService.createAccessToken({ sub: 'sa@smartface.pro', role: 'super_admin' });
      const saHash = crypto.createHash('sha256').update(saTok).digest('hex');
      sessions.set(saHash, { userId: 'sa@smartface.pro', expiry: new Date(Date.now() + 60000) });
      usersByEmail.set('sa@smartface.pro', { _id: new mongoose.Types.ObjectId(), email: 'sa@smartface.pro', role: 'super_admin', account_status: 'active' });

      const adminProvRes = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${saTok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'new.admin@smartface.pro',
          full_name: 'New Admin',
          role: 'admin',
          password: 'ValidCampus!2026',
        }),
      });
      assert.strictEqual(adminProvRes.status, 201, 'Super Admin must be able to provision admin');

      // Invalid / suspended institution rejected
      const badColId = '507f1f77bcf86cd799439099';
      mockColleges.set(badColId, { _id: badColId, name: 'Suspended U', is_active: false, lifecycle_status: 'suspended' });
      const instRes = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'inst.fail@smartface.pro',
          full_name: 'Inst Fail',
          role: 'student',
          password: 'ValidCampus!2026',
          college_id: badColId,
        }),
      });
      assert.strictEqual(instRes.status, 400, 'Registration against suspended institution must be rejected');
      console.log('  ✅ 3. Mass assignment, role escalation, authorized provisioning, & institution guard passed');
    }

    // 4. Concurrency: simultaneous duplicate email registrations & simultaneous invitation redemption
    {
      User.findOne = () => withLean(null); // Simulate pre-check race where both requests see no user
      const [r1, r2] = await Promise.all([
        fetch(`${baseUrl}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'race.dup@smartface.pro', full_name: 'Race 1', role: 'student', password: 'ValidCampus!2026' }),
        }),
        fetch(`${baseUrl}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'race.dup@smartface.pro', full_name: 'Race 2', role: 'student', password: 'ValidCampus!2026' }),
        }),
      ]);
      assert.deepStrictEqual([r1.status, r2.status].sort(), [201, 400], 'Concurrent duplicate registration must yield [201, 400]');
      User.findOne = (q) => withLean(q?.email ? (usersByEmail.get(q.email) || null) : null);

      // Simultaneous invitation redemption
      const rawInv = 'inv_token_1234567890abcdef';
      const invHash = crypto.createHash('sha256').update(rawInv).digest('hex');
      mockInvites.set(invHash, {
        _id: 'inv_1',
        token_hash: invHash,
        email: 'invited.teacher@smartface.pro',
        role: 'teacher',
        college_id: 'col_1',
        college_name: 'Apex Tech',
        status: 'pending',
        expires_at: new Date(Date.now() + 3600000),
      });
      Invitation.findOneAndUpdate = async (q, u) => {
        const inv = mockInvites.get(q.token_hash);
        if (inv && inv.status === 'pending' && inv.expires_at > new Date()) {
          inv.status = u.$set.status;
          return inv;
        }
        return null;
      };
      const [i1, i2] = await Promise.all([
        fetch(`${baseUrl}/invitations/accept`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: rawInv, full_name: 'Teacher One', password: 'ValidCampus!2026' }),
        }),
        fetch(`${baseUrl}/invitations/accept`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: rawInv, full_name: 'Teacher Two', password: 'ValidCampus!2026' }),
        }),
      ]);
      assert.deepStrictEqual([i1.status, i2.status].sort(), [200, 400], 'Concurrent invitation redemption must yield [200, 400]');
      console.log('  ✅ 4. Concurrent duplicate registration & atomic invitation redemption passed');
    }

    // 5. Failure handling: Email provider failure does not break registration; Rate limit -> 429; DB down -> 503
    {
      EmailService.sendOtp = async () => false;
      const emailFailRes = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'emailfail@smartface.pro', full_name: 'Email Fail', role: 'student', password: 'ValidCampus!2026' }),
      });
      assert.strictEqual(emailFailRes.status, 201, 'Registration must succeed cleanly with pending verification even if email send fails');

      let got429 = false;
      for (let i = 0; i < 5; i++) {
        const rl = await fetch(`${baseUrl}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-test-ratelimit': '1' },
          body: JSON.stringify({ email: 'rl.reg@smartface.pro', full_name: 'RL', role: 'student', password: 'ValidCampus!2026' }),
        });
        if (rl.status === 429) {
          assert.ok(rl.headers.get('retry-after'));
          got429 = true;
          break;
        }
      }
      assert.strictEqual(got429, true, 'Registration rate limiter must return 429');

      Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
      const dbDown = await fetch(`${baseUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'dbdown@smartface.pro', full_name: 'DB Down', role: 'student', password: 'ValidCampus!2026' }),
      });
      assert.strictEqual(dbDown.status, 503, 'DB disconnection must fail closed with 503');
      console.log('  ✅ 5. Email failure resilience, Rate Limit (429), & DB Failure (503) passed');
    }
  } finally {
    User.findOne = orig.UserFindOne;
    User.findById = orig.UserFindById;
    User.create = orig.UserCreate;
    User.updateOne = orig.UserUpdateOne;
    User.findOneAndUpdate = orig.UserFindOneAndUpdate;
    User.prototype.save = orig.UserSave;
    College.findById = orig.CollegeFindById;
    Otp.updateOne = orig.OtpUpdateOne;
    Otp.findOne = orig.OtpFindOne;
    Otp.findOneAndDelete = orig.OtpFindOneAndDelete;
    Invitation.findOneAndUpdate = orig.InvFindOneAndUpdate;
    Invitation.updateOne = orig.InvUpdateOne;
    UserSession.create = orig.SessCreate;
    UserSession.findOne = orig.SessFindOne;
    AttendanceAuditLog.create = orig.AuditCreate;
    EmailService.sendOtp = orig.SendOtp;
    Object.defineProperty(mongoose.connection, 'readyState', { value: origReady, configurable: true });
    server.close();
  }

  console.log('🎉 ALL PRODUCTION SIGN UP TESTS PASSED!');
}

run().catch((e) => {
  console.error('❌ Sign Up test failed:', e);
  process.exit(1);
});
