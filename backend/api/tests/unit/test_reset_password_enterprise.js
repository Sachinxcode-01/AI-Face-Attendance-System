process.env.NODE_ENV = 'test';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');

const authRoutes = require('../../src/routes/auth');
const User = require('../../src/models/User');
const Otp = require('../../src/models/Otp');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');
const EmailService = require('../../src/services/emailService');
const AuthService = require('../../src/services/authService');
const otpService = require('../../src/modules/auth/verification/otp.service');

let usersStore = new Map();
let otpStore = new Map();
let sessionStore = new Map();
let auditLogs = [];
let sentSuccessEmails = [];
let forceEmailThrow = false;
let forceSessionDeleteThrow = false;
let dbReadyState = 1;

Object.defineProperty(mongoose.connection, 'readyState', {
  get: () => dbReadyState,
  configurable: true,
});

const origUserFindOne = User.findOne;
const origUserUpdateOne = User.updateOne;
const origOtpFindOne = Otp.findOne;
const origOtpFindOneAndUpdate = Otp.findOneAndUpdate;
const origOtpFindOneAndDelete = Otp.findOneAndDelete;
const origOtpDeleteOne = Otp.deleteOne;
const origSessionFind = UserSession.find;
const origSessionDeleteMany = UserSession.deleteMany;
const origAuditCreate = AttendanceAuditLog.create;
const origSendResetSuccess = EmailService.sendResetPasswordSuccess;

User.findOne = (query) => {
  const user = usersStore.get(query.email) || null;
  const chain = {
    select() { return chain; },
    lean() { return Promise.resolve(user); },
    then(resolve, reject) { return Promise.resolve(user).then(resolve, reject); },
  };
  return chain;
};

User.updateOne = async (filter, update) => {
  const user = usersStore.get(filter.email);
  if (user && update.$set) {
    Object.assign(user, update.$set);
  }
  return { acknowledged: true, modifiedCount: user ? 1 : 0 };
};

Otp.findOne = async (query) => {
  return otpStore.get(`${query.email}:${query.type}`) || null;
};

Otp.findOneAndUpdate = async (filter, update) => {
  for (const [k, v] of otpStore.entries()) {
    if (v._id === filter._id) {
      if (update.$inc && typeof update.$inc.attempts === 'number') {
        v.attempts = (v.attempts || 0) + update.$inc.attempts;
      }
      return v;
    }
  }
  return null;
};

Otp.findOneAndDelete = async (filter) => {
  for (const [k, v] of otpStore.entries()) {
    const matchId = !filter._id || v._id === filter._id;
    const matchOtp = !filter.otp || v.otp === filter.otp;
    const matchAttempts = !filter.attempts || (v.attempts || 0) < filter.attempts.$lt;
    const matchExpiry = !filter.expiry || v.expiry > filter.expiry.$gt;
    const matchDelivery = !filter.deliveryStatus || v.deliveryStatus !== filter.deliveryStatus.$ne;
    if (matchId && matchOtp && matchAttempts && matchExpiry && matchDelivery) {
      otpStore.delete(k);
      return v;
    }
  }
  return null;
};

Otp.deleteOne = async (filter) => {
  for (const [k, v] of otpStore.entries()) {
    if (v._id === filter._id) {
      otpStore.delete(k);
      return { deletedCount: 1 };
    }
  }
  return { deletedCount: 0 };
};

UserSession.find = (query) => {
  const list = [...sessionStore.values()].filter((s) => s.userId === query.userId);
  return {
    select() { return this; },
    lean() { return Promise.resolve(list); },
  };
};

UserSession.deleteMany = async (query) => {
  if (forceSessionDeleteThrow) throw new Error('Redis/Mongo session store error');
  let count = 0;
  for (const [k, v] of sessionStore.entries()) {
    if (v.userId === query.userId) {
      sessionStore.delete(k);
      count += 1;
    }
  }
  return { deletedCount: count };
};

AttendanceAuditLog.create = async (doc) => {
  auditLogs.push(doc);
  return doc;
};

EmailService.sendResetPasswordSuccess = async (email) => {
  if (forceEmailThrow) throw new Error('Email provider outage');
  sentSuccessEmails.push(email);
  return true;
};

function seedOtp(email, otpPlain, { type = 'password_reset', role = 'student', expired = false } = {}) {
  otpStore.set(`${email}:${type}`, {
    _id: `otp-${email}-${type}`,
    email,
    type,
    role,
    otp: otpService.hashOtp(email, type, otpPlain),
    attempts: 0,
    deliveryStatus: 'sent',
    expiry: new Date(Date.now() + (expired ? -60000 : 300000)),
  });
}

const app = express();
app.use(express.json());
app.use('/api/v1/auth', authRoutes);

async function postResetPassword(baseUrl, body, headers = {}) {
  const res = await fetch(`${baseUrl}/api/v1/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, headers: res.headers, body: json };
}

(async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Schema & password policy validation
    const badEmail = await postResetPassword(baseUrl, { email: 'bad', otp: '123456', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(badEmail.status, 400);

    const badOtp = await postResetPassword(baseUrl, { email: 'a@smartface.pro', otp: '12ab', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(badOtp.status, 400);

    const mismatchConfirm = await postResetPassword(baseUrl, {
      email: 'a@smartface.pro',
      otp: '123456',
      new_password: 'Vanguard$2026#Reset!',
      confirm_password: 'Different$2026#Reset!',
    });
    assert.strictEqual(mismatchConfirm.status, 400);

    const weakPw = await postResetPassword(baseUrl, { email: 'a@smartface.pro', otp: '123456', new_password: 'password1234' });
    assert.strictEqual(weakPw.status, 400);

    // 2. All 5 roles + 64-char passphrase + MFA/role/oauth preservation + session revocation
    const oldHash = await AuthService.hashPassword('OldSecret$2025!');
    const roles = ['student', 'faculty', 'admin', 'parent', 'super_admin'];
    for (const role of roles) {
      const email = `${role}@smartface.pro`;
      usersStore.set(email, {
        _id: `u-${role}`,
        email,
        role,
        account_status: 'active',
        password: oldHash,
        mfa: { enabled: true, secret: 'JBSWY3DPEHPK3PXP' },
        institutions: [{ college_id: 'col-1', status: 'active' }],
        oauth_providers: [{ provider: 'google', providerId: `g-${role}` }],
      });
      sessionStore.set(`sess-${role}`, { userId: email, tokenHash: `tok-${role}` });
      seedOtp(email, '654321', { role });

      const newPass = role === 'student'
        ? 'a-very-long-correct-horse-battery-staple-passphrase-for-campus-2026' // 67 chars
        : `Vanguard#2026#Reset!${roles.indexOf(role) + 1}`;

      const res = await postResetPassword(baseUrl, {
        email: `  ${role.toUpperCase()}@SmartFace.PRO  `,
        otp: ' 654321 ',
        new_password: newPass,
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);

      const updatedUser = usersStore.get(email);
      assert.ok(updatedUser.password.startsWith('$scrypt$'));
      assert.strictEqual(await AuthService.verifyPassword(newPass, updatedUser.password), true);
      assert.strictEqual(await AuthService.verifyPassword('OldSecret$2025!', updatedUser.password), false);
      assert.strictEqual(updatedUser.role, role);
      assert.strictEqual(updatedUser.mfa.enabled, true);
      assert.strictEqual(updatedUser.institutions.length, 1);
      assert.strictEqual(updatedUser.oauth_providers.length, 1);
      assert.strictEqual(sessionStore.has(`sess-${role}`), false);
      assert.strictEqual(otpStore.has(`${email}:password_reset`), false);

      // Replay attempt after consumption must fail
      const replay = await postResetPassword(baseUrl, { email, otp: '654321', new_password: newPass });
      assert.strictEqual(replay.status, 401);
    }

    await new Promise((r) => setTimeout(r, 30));
    assert.strictEqual(sentSuccessEmails.length, 5);
    assert.ok(auditLogs.some((l) => l.action === 'PASSWORD_RESET' && l.details.privileged === true));

    // 3. Cross-purpose OTP & expired OTP rejected
    const crossEmail = 'student@smartface.pro';
    seedOtp(crossEmail, '111222', { type: 'login', role: 'student' });
    const crossRes = await postResetPassword(baseUrl, { email: crossEmail, otp: '111222', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(crossRes.status, 401);

    seedOtp(crossEmail, '222333', { expired: true });
    const expRes = await postResetPassword(baseUrl, { email: crossEmail, otp: '222333', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(expRes.status, 401);

    // 4. Wrong OTP attempt tracking (max 3)
    seedOtp(crossEmail, '999888');
    for (let i = 0; i < 3; i++) {
      const wrong = await postResetPassword(baseUrl, { email: crossEmail, otp: '000000', new_password: 'Vanguard$2026#Reset!' });
      assert.strictEqual(wrong.status, 401);
    }
    const afterMax = await postResetPassword(baseUrl, { email: crossEmail, otp: '999888', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(afterMax.status, 401);

    // 5. Concurrent reset requests with the SAME valid OTP: only ONE succeeds
    seedOtp(crossEmail, '777666');
    const [r1, r2] = await Promise.all([
      postResetPassword(baseUrl, { email: crossEmail, otp: '777666', new_password: 'Vanguard$2026#Reset!' }),
      postResetPassword(baseUrl, { email: crossEmail, otp: '777666', new_password: 'Vanguard$2026#Reset!' }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepStrictEqual(statuses, [200, 401]);

    // 6. Suspended user -> 403, OTP preserved
    usersStore.set('suspended@smartface.pro', {
      _id: 'u-susp',
      email: 'suspended@smartface.pro',
      role: 'student',
      account_status: 'suspended',
      password: oldHash,
    });
    seedOtp('suspended@smartface.pro', '444555');
    const suspRes = await postResetPassword(baseUrl, { email: 'suspended@smartface.pro', otp: '444555', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(suspRes.status, 403);
    assert.ok(otpStore.has('suspended@smartface.pro:password_reset'));

    // 7. Email/session failure resilience
    forceEmailThrow = true;
    forceSessionDeleteThrow = true;
    seedOtp(crossEmail, '555444');
    const resil = await postResetPassword(baseUrl, { email: crossEmail, otp: '555444', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(resil.status, 200);
    await new Promise((r) => setTimeout(r, 25));
    forceEmailThrow = false;
    forceSessionDeleteThrow = false;

    // 8. Rate limiter (per account, 5 allowed)
    for (let i = 0; i < 5; i++) {
      const rl = await postResetPassword(
        baseUrl,
        { email: 'ratelimit.reset@smartface.pro', otp: '123456', new_password: 'Vanguard$2026#Reset!' },
        { 'x-test-ratelimit': '1' }
      );
      assert.strictEqual(rl.status, 404);
    }
    const blocked = await postResetPassword(
      baseUrl,
      { email: 'ratelimit.reset@smartface.pro', otp: '123456', new_password: 'Vanguard$2026#Reset!' },
      { 'x-test-ratelimit': '1' }
    );
    assert.strictEqual(blocked.status, 429);
    assert.ok(blocked.headers.get('retry-after'));

    // 9. DB unavailable -> 503
    dbReadyState = 0;
    const dbDown = await postResetPassword(baseUrl, { email: crossEmail, otp: '123456', new_password: 'Vanguard$2026#Reset!' });
    assert.strictEqual(dbDown.status, 503);
    dbReadyState = 1;

    console.log('✅ All 9 Reset Password enterprise security & concurrency suites passed.');
  } finally {
    User.findOne = origUserFindOne;
    User.updateOne = origUserUpdateOne;
    Otp.findOne = origOtpFindOne;
    Otp.findOneAndUpdate = origOtpFindOneAndUpdate;
    Otp.findOneAndDelete = origOtpFindOneAndDelete;
    Otp.deleteOne = origOtpDeleteOne;
    UserSession.find = origSessionFind;
    UserSession.deleteMany = origSessionDeleteMany;
    AttendanceAuditLog.create = origAuditCreate;
    EmailService.sendResetPasswordSuccess = origSendResetSuccess;
    await new Promise((r) => server.close(r));
  }
})();
