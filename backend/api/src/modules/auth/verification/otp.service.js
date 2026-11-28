'use strict';

const crypto = require('crypto');
const Otp = require('../../../models/Otp');
const { timingSafeEqualStr } = require('../policies/authPolicy');

function hashOtp(email, type, otp) {
  return crypto
    .createHash('sha256')
    .update(`${String(email || '').toLowerCase().trim()}:${String(type || '')}:${String(otp || '').trim()}`)
    .digest('hex');
}

function generateNumericOtp(digits = 6) {
  return Array.from({ length: digits }, () => crypto.randomInt(0, 10)).join('');
}

async function checkResendCooldown(email, type, ttlMs, cooldownSeconds = 60) {
  const existing = await Otp.findOne({ email, type });
  if (!existing || !existing.expiry) return 0;
  const createdTime = existing.expiry.getTime() - ttlMs;
  const elapsed = (Date.now() - createdTime) / 1000;
  if (elapsed < cooldownSeconds) {
    return Math.ceil(cooldownSeconds - elapsed);
  }
  return 0;
}

async function storeOtp(email, type, role, otpPlain, ttlMs) {
  const expiry = new Date(Date.now() + ttlMs);
  const hashed = hashOtp(email, type, otpPlain);
  await Otp.updateOne(
    { email, type },
    { $set: { otp: hashed, expiry, role, type, attempts: 0, deliveryStatus: 'pending' } },
    { upsert: true }
  );
}

async function markOtpDeliveryStatus(email, type, sent) {
  await Otp.updateOne(
    { email, type },
    { $set: { deliveryStatus: sent ? 'sent' : 'failed' } }
  );
}

/**
 * Atomically verifies and consumes a purpose-bound OTP.
 * Prevents concurrent replay attacks via findOneAndDelete on the expected hash.
 */
async function verifyAndConsumeOtp(email, type, otpInput) {
  const record = await Otp.findOne({ email, type });
  if (!record) {
    return { ok: false, status: 401, reason: 'not_found', detail: 'Invalid OTP' };
  }

  if (record.deliveryStatus === 'failed') {
    return { ok: false, status: 401, reason: 'delivery_failed', detail: 'OTP delivery failed. Please request a new OTP.' };
  }

  const now = new Date();
  if (now > record.expiry) {
    await Otp.deleteOne({ _id: record._id });
    return { ok: false, status: 401, reason: 'expired', detail: 'OTP expired' };
  }

  if (record.attempts >= 3) {
    await Otp.deleteOne({ _id: record._id });
    return { ok: false, status: 401, reason: 'max_attempts', role: record.role, detail: 'Too many failed attempts. OTP invalidated.' };
  }

  const expectedHash = hashOtp(email, type, otpInput);
  if (!timingSafeEqualStr(record.otp, expectedHash)) {
    const updated = await Otp.findOneAndUpdate(
      { _id: record._id },
      { $inc: { attempts: 1 } },
      { new: true }
    );
    const attempts = updated ? updated.attempts : (record.attempts || 0) + 1;
    return {
      ok: false,
      status: 401,
      reason: 'mismatch',
      role: record.role,
      attempts,
      detail: `Invalid OTP. ${Math.max(0, 3 - attempts)} attempts remaining.`,
    };
  }

  // Atomic single-use consumption: only one concurrent request can delete this matching record
  const consumed = await Otp.findOneAndDelete({
    _id: record._id,
    otp: expectedHash,
    deliveryStatus: { $ne: 'failed' },
    expiry: { $gt: now },
    attempts: { $lt: 3 },
  });

  if (!consumed) {
    return { ok: false, status: 401, reason: 'replayed', detail: 'Invalid or already used OTP.' };
  }

  return { ok: true, role: consumed.role };
}

module.exports = {
  hashOtp,
  generateNumericOtp,
  checkResendCooldown,
  storeOtp,
  markOtpDeliveryStatus,
  verifyAndConsumeOtp,
};
