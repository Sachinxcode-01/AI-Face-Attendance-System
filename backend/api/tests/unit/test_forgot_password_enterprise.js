process.env.NODE_ENV = 'test';

const assert = require('assert');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');

const authRoutes = require('../../src/routes/auth');
const User = require('../../src/models/User');
const Otp = require('../../src/models/Otp');
const EmailService = require('../../src/services/emailService');
const { GENERIC_RECOVERY_MESSAGE } = require('../../src/modules/auth/recovery/recovery.policy');

let usersStore = new Map();
let otpStore = new Map();
let sentEmails = [];
let forceEmailFailure = false;
let dbReadyState = 1;

Object.defineProperty(mongoose.connection, 'readyState', {
  get: () => dbReadyState,
  configurable: true,
});

const origUserFindOne = User.findOne;
const origOtpFindOne = Otp.findOne;
const origOtpFindOneAndUpdate = Otp.findOneAndUpdate;
const origOtpUpdateOne = Otp.updateOne;
const origSendOtp = EmailService.sendOtp;

User.findOne = (query) => {
  const user = usersStore.get(query.email) || null;
  const chain = {
    select() { return chain; },
    lean() { return Promise.resolve(user); },
    then(resolve, reject) { return Promise.resolve(user).then(resolve, reject); },
  };
  return chain;
};

Otp.findOne = (query) => {
  const rec = otpStore.get(`${query.email}:${query.type}`) || null;
  const chain = {
    lean() { return Promise.resolve(rec); },
    then(resolve, reject) { return Promise.resolve(rec).then(resolve, reject); },
  };
  return chain;
};

Otp.findOneAndUpdate = async (filter, update) => {
  const key = `${filter.email}:${filter.type}`;
  const doc = {
    email: filter.email,
    type: filter.type,
    ...(update.$set || {}),
  };
  otpStore.set(key, doc);
  return doc;
};

Otp.updateOne = async (filter, update, options) => {
  const key = `${filter.email}:${filter.type}`;
  let rec = otpStore.get(key);
  if (!rec && options && options.upsert) {
    rec = { email: filter.email, type: filter.type };
    otpStore.set(key, rec);
  }
  if (rec && update.$set) {
    Object.assign(rec, update.$set);
  }
  return { acknowledged: true };
};

EmailService.sendOtp = async (email, otp, type) => {
  if (forceEmailFailure) return false;
  sentEmails.push({ email, otp, type });
  return true;
};

const app = express();
app.use(express.json());
app.use('/api/v1/auth', authRoutes);

async function postForgotPassword(baseUrl, body, headers = {}) {
  const res = await fetch(`${baseUrl}/api/v1/auth/forgot-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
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
    // 1. Validation checks
    const invalid1 = await postForgotPassword(baseUrl, { email: 'not-an-email' });
    assert.strictEqual(invalid1.status, 400);

    const invalid2 = await postForgotPassword(baseUrl, {});
    assert.strictEqual(invalid2.status, 400);

    // 2. All 5 roles + trimming/lowercasing
    const roles = ['superadmin', 'admin', 'faculty', 'staff', 'student'];
    for (const role of roles) {
      const email = `${role}@smartface.pro`;
      usersStore.set(email, {
        _id: `id-${role}`,
        email,
        role,
        account_status: 'active',
        password: 'hashed-password',
      });
      const res = await postForgotPassword(baseUrl, { email: `  ${role.toUpperCase()}@SmartFace.PRO  ` });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.message, GENERIC_RECOVERY_MESSAGE);
      await new Promise((r) => setTimeout(r, 25));
      assert.ok(otpStore.has(`${email}:password_reset`), `OTP should be stored for ${role}`);
      assert.strictEqual(otpStore.get(`${email}:password_reset`).deliveryStatus, 'sent');
    }
    assert.strictEqual(sentEmails.length, 5);
    assert.ok(sentEmails.every((e) => e.type === 'password_reset' && /^\d{6}$/.test(e.otp)));

    // 3. Non-existing user -> identical 200, no OTP, no email
    const beforeCount = sentEmails.length;
    const missing = await postForgotPassword(baseUrl, { email: 'nobody@smartface.pro' });
    assert.strictEqual(missing.status, 200);
    assert.strictEqual(missing.body.message, GENERIC_RECOVERY_MESSAGE);
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(sentEmails.length, beforeCount);
    assert.strictEqual(otpStore.has('nobody@smartface.pro:password_reset'), false);

    // 4. Suspended/inactive user -> identical 200, no OTP, no email
    usersStore.set('suspended@smartface.pro', {
      _id: 'id-susp',
      email: 'suspended@smartface.pro',
      role: 'student',
      account_status: 'suspended',
      password: 'hashed-password',
    });
    const susp = await postForgotPassword(baseUrl, { email: 'suspended@smartface.pro' });
    assert.strictEqual(susp.status, 200);
    assert.strictEqual(susp.body.message, GENERIC_RECOVERY_MESSAGE);
    assert.strictEqual(otpStore.has('suspended@smartface.pro:password_reset'), false);

    // 5. OAuth-only active user -> eligible
    usersStore.set('oauth@smartface.pro', {
      _id: 'id-oauth',
      email: 'oauth@smartface.pro',
      role: 'student',
      account_status: 'active',
      oauth_providers: [{ provider: 'google', providerId: 'g-1' }],
    });
    const oauthRes = await postForgotPassword(baseUrl, { email: 'oauth@smartface.pro' });
    assert.strictEqual(oauthRes.status, 200);
    await new Promise((r) => setTimeout(r, 25));
    assert.ok(otpStore.has('oauth@smartface.pro:password_reset'));

    // 6. Cooldown suppression must NOT leak 429 (anti-enumeration)
    const countBeforeCooldown = sentEmails.length;
    const secondTry = await postForgotPassword(baseUrl, { email: 'student@smartface.pro' });
    assert.strictEqual(secondTry.status, 200);
    assert.strictEqual(secondTry.body.message, GENERIC_RECOVERY_MESSAGE);
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(sentEmails.length, countBeforeCooldown);

    // 7. Email dispatch failure does not crash HTTP response and marks deliveryStatus = 'failed'
    forceEmailFailure = true;
    usersStore.set('failmail@smartface.pro', {
      _id: 'id-fail',
      email: 'failmail@smartface.pro',
      role: 'student',
      account_status: 'active',
      password: 'hashed-password',
    });
    const failMailRes = await postForgotPassword(baseUrl, { email: 'failmail@smartface.pro' });
    assert.strictEqual(failMailRes.status, 200);
    await new Promise((r) => setTimeout(r, 25));
    assert.strictEqual(otpStore.get('failmail@smartface.pro:password_reset').deliveryStatus, 'failed');
    forceEmailFailure = false;

    // 8. Rate limiter enforcement (per normalized account, independent of existence)
    for (let i = 0; i < 3; i++) {
      const r = await postForgotPassword(
        baseUrl,
        { email: 'ratelimited@smartface.pro' },
        { 'x-test-ratelimit': '1' }
      );
      assert.strictEqual(r.status, 200);
    }
    const rateLimited = await postForgotPassword(
      baseUrl,
      { email: 'ratelimited@smartface.pro' },
      { 'x-test-ratelimit': '1' }
    );
    assert.strictEqual(rateLimited.status, 429);
    assert.ok(rateLimited.headers.get('retry-after'));

    // 9. DB unavailable -> 503 fail-closed
    dbReadyState = 0;
    const dbDown = await postForgotPassword(baseUrl, { email: 'student@smartface.pro' });
    assert.strictEqual(dbDown.status, 503);
    dbReadyState = 1;

    // 10. Concurrent requests
    const concurrent = await Promise.all([
      postForgotPassword(baseUrl, { email: 'c1@smartface.pro' }),
      postForgotPassword(baseUrl, { email: 'c2@smartface.pro' }),
      postForgotPassword(baseUrl, { email: 'student@smartface.pro' }),
    ]);
    assert.ok(concurrent.every((r) => r.status === 200));

    console.log('✅ All 10 Forgot Password enterprise test suites passed.');
  } finally {
    User.findOne = origUserFindOne;
    Otp.findOne = origOtpFindOne;
    Otp.findOneAndUpdate = origOtpFindOneAndUpdate;
    Otp.updateOne = origOtpUpdateOne;
    EmailService.sendOtp = origSendOtp;
    server.close();
  }
})();
