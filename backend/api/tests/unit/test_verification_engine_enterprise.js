process.env.NODE_ENV = 'test';

const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');

const authRoutes = require('../../src/routes/auth');
const User = require('../../src/models/User');
const Otp = require('../../src/models/Otp');
const UserSession = require('../../src/models/UserSession');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');
const EmailService = require('../../src/services/emailService');
const SmsService = require('../../src/services/smsService');
const otpService = require('../../src/modules/auth/verification/otp.service');

let usersStore = new Map();
let otpStore = new Map();
let sessionStore = new Map();
let sentEmails = [];
let sentSms = [];
let forceEmailFail = false;
let dbReadyState = 1;

Object.defineProperty(mongoose.connection, 'readyState', {
  get: () => dbReadyState,
  configurable: true,
});

const origUserFindOne = User.findOne;
const origUserUpdateOne = User.updateOne;
const origUserFindOneAndUpdate = User.findOneAndUpdate;
const origOtpFindOne = Otp.findOne;
const origOtpUpdateOne = Otp.updateOne;
const origOtpFindOneAndUpdate = Otp.findOneAndUpdate;
const origOtpFindOneAndDelete = Otp.findOneAndDelete;
const origOtpDeleteOne = Otp.deleteOne;
const origSessionCreate = UserSession.create;
const origAuditCreate = AttendanceAuditLog.create;
const origSendOtp = EmailService.sendOtp;
const origSmsSendOtp = SmsService.sendOtp;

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
  for (const u of usersStore.values()) {
    if ((filter._id && u._id === filter._id) || (filter.email && u.email === filter.email)) {
      if (update.$set) Object.assign(u, update.$set);
      return { acknowledged: true, modifiedCount: 1 };
    }
  }
  return { acknowledged: true, modifiedCount: 0 };
};

User.findOneAndUpdate = async (filter, update) => {
  const u = usersStore.get(filter.email);
  if (!u) return null;
  if (filter.account_status && filter.account_status.$in && !filter.account_status.$in.includes(u.account_status)) {
    return null;
  }
  if (update.$set) Object.assign(u, update.$set);
  return u;
};

Otp.findOne = (query) => {
  const rec = otpStore.get(`${query.email}:${query.type}`) || null;
  const chain = {
    lean() { return Promise.resolve(rec); },
    then(resolve, reject) { return Promise.resolve(rec).then(resolve, reject); },
  };
  return chain;
};

Otp.updateOne = async (filter, update, options) => {
  const key = `${filter.email}:${filter.type}`;
  let rec = otpStore.get(key);
  if (!rec && options && options.upsert) {
    rec = { _id: `otp-${key}`, email: filter.email, type: filter.type, resendCount: 0 };
    otpStore.set(key, rec);
  }
  if (rec) {
    if (update.$set) Object.assign(rec, update.$set);
    if (update.$inc && typeof update.$inc.resendCount === 'number') {
      rec.resendCount = (rec.resendCount || 0) + update.$inc.resendCount;
    }
  }
  return { acknowledged: true };
};

Otp.findOneAndUpdate = async (filter, update) => {
  for (const v of otpStore.values()) {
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
    if ((filter._id && v._id === filter._id) || (filter.email && v.email === filter.email && (!filter.type || v.type === filter.type))) {
      otpStore.delete(k);
      return { deletedCount: 1 };
    }
  }
  return { deletedCount: 0 };
};

UserSession.create = async (doc) => {
  sessionStore.set(doc.tokenHash, doc);
  return doc;
};

AttendanceAuditLog.create = async (doc) => doc;

EmailService.sendOtp = async (email, otp, type) => {
  if (forceEmailFail) return false;
  sentEmails.push({ email, otp, type });
  return true;
};

SmsService.sendOtp = async (phone, otp, type) => {
  sentSms.push({ phone, otp, type });
  return { success: true };
};

const app = express();
app.use(express.json());
app.use('/api/v1/auth', authRoutes);

async function postJson(baseUrl, path, body, headers = {}) {
  const res = await fetch(`${baseUrl}/api/v1/auth${path}`, {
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
    // 1. Cryptographic generation + leading zeros + keyed HMAC protection
    const codes = Array.from({ length: 200 }, () => otpService.generateNumericOtp(6));
    assert.ok(codes.every((c) => /^\d{6}$/.test(c)), 'All OTPs must be 6 digits preserving leading zeros');
    const h1 = otpService.hashOtp('User@SmartFace.PRO', 'login', '004219');
    const h2 = otpService.hashOtp('user@smartface.pro', 'login', '004219');
    const hCrossPurpose = otpService.hashOtp('user@smartface.pro', 'email_verification', '004219');
    const unkeyedSha = crypto.createHash('sha256').update('user@smartface.pro:login:004219').digest('hex');
    assert.strictEqual(h1, h2);
    assert.notStrictEqual(h1, hCrossPurpose);
    assert.notStrictEqual(h1, unkeyedSha);
    assert.notStrictEqual(h1, '004219');

    // 2. Login OTP send & verify (plus silent cooldown anti-enumeration + MFA preservation)
    const studentEmail = 'otp.student@smartface.pro';
    usersStore.set(studentEmail, {
      _id: 'u-otp-1',
      email: studentEmail,
      role: 'student',
      account_status: 'active',
      mfa: { enabled: false },
    });
    const send1 = await postJson(baseUrl, '/login-otp/send', { email: `  ${studentEmail.toUpperCase()}  ` });
    assert.strictEqual(send1.status, 200);
    await new Promise((r) => setTimeout(r, 25));
    assert.strictEqual(sentEmails.length, 1);
    assert.strictEqual(sentEmails[0].type, 'login');

    // Second send within cooldown -> silent 200 (no 429 enumeration leak)
    const sendCooldown = await postJson(baseUrl, '/login-otp/send', { email: studentEmail });
    assert.strictEqual(sendCooldown.status, 200);
    assert.strictEqual(sentEmails.length, 1);

    // Cross-purpose rejection (login OTP cannot verify email)
    const crossEmailVerify = await postJson(baseUrl, '/verify-email', { email: studentEmail, otp: sentEmails[0].otp });
    assert.strictEqual(crossEmailVerify.status, 401);

    // Verify login OTP succeeds & creates session
    const verifyLogin = await postJson(baseUrl, '/login-otp/verify', { email: studentEmail, otp: sentEmails[0].otp });
    assert.strictEqual(verifyLogin.status, 200);
    assert.ok(verifyLogin.body.access_token);

    // Replay login OTP rejected
    const replayLogin = await postJson(baseUrl, '/login-otp/verify', { email: studentEmail, otp: sentEmails[0].otp });
    assert.strictEqual(replayLogin.status, 401);

    // 3. MFA-enabled user cannot bypass MFA via login OTP
    const mfaEmail = 'mfa.otp@smartface.pro';
    usersStore.set(mfaEmail, {
      _id: 'u-mfa-1',
      email: mfaEmail,
      role: 'admin',
      account_status: 'active',
      mfa: { enabled: true },
    });
    await postJson(baseUrl, '/login-otp/send', { email: mfaEmail });
    await new Promise((r) => setTimeout(r, 25));
    const mfaOtp = sentEmails.find((e) => e.email === mfaEmail).otp;
    const mfaRes = await postJson(baseUrl, '/login-otp/verify', { email: mfaEmail, otp: mfaOtp });
    assert.strictEqual(mfaRes.status, 200);
    assert.strictEqual(mfaRes.body.mfa_required, true);
    assert.strictEqual(mfaRes.body.access_token, undefined);

    // 4. SMS failover when email fails
    forceEmailFail = true;
    const smsEmail = 'sms.otp@smartface.pro';
    usersStore.set(smsEmail, {
      _id: 'u-sms-1',
      email: smsEmail,
      role: 'student',
      account_status: 'active',
      phone: '+15550001111',
    });
    await postJson(baseUrl, '/login-otp/send', { email: smsEmail });
    await new Promise((r) => setTimeout(r, 25));
    assert.strictEqual(sentSms.length, 1);
    assert.strictEqual(otpStore.get(`${smsEmail}:login`).deliveryStatus, 'sent');
    forceEmailFail = false;

    // 5. Email verification: pending student activates, pending faculty stays pending
    const pendingStudent = 'pending.student@smartface.pro';
    usersStore.set(pendingStudent, {
      _id: 'u-pend-s',
      email: pendingStudent,
      role: 'student',
      account_status: 'pending',
      email_verified: false,
    });
    await postJson(baseUrl, '/send-verification', { email: pendingStudent });
    await new Promise((r) => setTimeout(r, 25));
    const studOtp = sentEmails.find((e) => e.email === pendingStudent).otp;
    const studVerify = await postJson(baseUrl, '/verify-email', { email: pendingStudent, otp: studOtp });
    assert.strictEqual(studVerify.status, 200);
    assert.strictEqual(studVerify.body.email_verified, true);
    assert.strictEqual(studVerify.body.account_status, 'active');

    const pendingFaculty = 'pending.faculty@smartface.pro';
    usersStore.set(pendingFaculty, {
      _id: 'u-pend-f',
      email: pendingFaculty,
      role: 'faculty',
      account_status: 'pending',
      email_verified: false,
    });
    await postJson(baseUrl, '/resend-verification', { email: pendingFaculty });
    await new Promise((r) => setTimeout(r, 25));
    const facOtp = sentEmails.find((e) => e.email === pendingFaculty).otp;
    const facVerify = await postJson(baseUrl, '/verify-email', { email: pendingFaculty, otp: facOtp });
    assert.strictEqual(facVerify.status, 200);
    assert.strictEqual(facVerify.body.email_verified, true);
    assert.strictEqual(facVerify.body.account_status, 'pending');

    // 6. Concurrent OTP verification -> only ONE succeeds
    otpStore.delete(`${studentEmail}:login`);
    await postJson(baseUrl, '/login-otp/send', { email: studentEmail });
    await new Promise((r) => setTimeout(r, 25));
    const concOtp = sentEmails.filter((e) => e.email === studentEmail).pop().otp;
    const [c1, c2] = await Promise.all([
      postJson(baseUrl, '/login-otp/verify', { email: studentEmail, otp: concOtp }),
      postJson(baseUrl, '/login-otp/verify', { email: studentEmail, otp: concOtp }),
    ]);
    assert.deepStrictEqual([c1.status, c2.status].sort((a, b) => a - b), [200, 401]);

    // 7. 5 wrong attempts invalidate challenge
    otpStore.delete(`${studentEmail}:login`);
    await postJson(baseUrl, '/login-otp/send', { email: studentEmail });
    await new Promise((r) => setTimeout(r, 25));
    const validOtpBeforeExhaust = sentEmails.filter((e) => e.email === studentEmail).pop().otp;
    for (let i = 0; i < 5; i++) {
      const wrong = await postJson(baseUrl, '/login-otp/verify', { email: studentEmail, otp: '000000' });
      assert.strictEqual(wrong.status, 401);
    }
    const afterExhaust = await postJson(baseUrl, '/login-otp/verify', { email: studentEmail, otp: validOtpBeforeExhaust });
    assert.strictEqual(afterExhaust.status, 401);

    // 8. Revoked & expired OTPs rejected
    otpStore.set(`${studentEmail}:login`, {
      _id: 'otp-revoked',
      email: studentEmail,
      type: 'login',
      role: 'student',
      otp: otpService.hashOtp(studentEmail, 'login', '123456'),
      attempts: 0,
      deliveryStatus: 'sent',
      revokedAt: new Date(),
      expiry: new Date(Date.now() + 60000),
    });
    const revRes = await postJson(baseUrl, '/login-otp/verify', { email: studentEmail, otp: '123456' });
    assert.strictEqual(revRes.status, 401);

    // 9. Rate limiting (x-test-ratelimit: 1) & DB 503
    for (let i = 0; i < 5; i++) {
      await postJson(baseUrl, '/login-otp/send', { email: 'rl.otp@smartface.pro' }, { 'x-test-ratelimit': '1' });
    }
    const rlBlocked = await postJson(baseUrl, '/login-otp/send', { email: 'rl.otp@smartface.pro' }, { 'x-test-ratelimit': '1' });
    assert.strictEqual(rlBlocked.status, 429);
    assert.ok(rlBlocked.headers.get('retry-after'));

    dbReadyState = 0;
    const dbDown = await postJson(baseUrl, '/login-otp/send', { email: studentEmail });
    assert.strictEqual(dbDown.status, 503);
    dbReadyState = 1;

    console.log('✅ All 9 Email & OTP Verification Engine enterprise suites passed.');
  } finally {
    User.findOne = origUserFindOne;
    User.updateOne = origUserUpdateOne;
    User.findOneAndUpdate = origUserFindOneAndUpdate;
    Otp.findOne = origOtpFindOne;
    Otp.updateOne = origOtpUpdateOne;
    Otp.findOneAndUpdate = origOtpFindOneAndUpdate;
    Otp.findOneAndDelete = origOtpFindOneAndDelete;
    Otp.deleteOne = origOtpDeleteOne;
    UserSession.create = origSessionCreate;
    AttendanceAuditLog.create = origAuditCreate;
    EmailService.sendOtp = origSendOtp;
    SmsService.sendOtp = origSmsSendOtp;
    await new Promise((r) => server.close(r));
  }
})();
