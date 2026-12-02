'use strict';

const crypto = require('crypto');
const Otp = require('../../../models/Otp');
const { timingSafeEqualStr } = require('../policies/authPolicy');

const DEFAULT_MAX_ATTEMPTS = Number(process.env.OTP_MAX_ATTEMPTS) || 5;
const ACTIVE_KEY_VERSION = process.env.OTP_KEY_VERSION || 'v1';

function getOtpHmacSecret() {
  const secret = process.env.OTP_HMAC_SECRET || process.env.JWT_SECRET || process.env.SECRET_KEY;
  if (!secret || !secret.trim()) {
    if (process.env.NODE_ENV === 'test') {
      return 'test-only-otp-hmac-secret';
    }
    throw new Error('CRITICAL SECURITY ERROR: OTP_HMAC_SECRET or JWT_SECRET is missing.');
  }
  return secret;
}

/**
 * Computes a server-keyed HMAC-SHA256 digest bound to normalized email, purpose, and OTP.
 */
function hashOtp(email, type, otp, _keyVersion = ACTIVE_KEY_VERSION) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedType = String(type || 'login').trim().toLowerCase();
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${normalizedEmail}:${normalizedType}:${String(otp || '')}`)
    .digest('hex');
}

function generateNumericOtp(digits = 6) {
  return Array.from({ length: digits }, () => crypto.randomInt(0, 10)).join('');
}

async function checkResendCooldown(email, type, ttlMs, cooldownSeconds = 60) {
  const existing = await Otp.findOne({ email, type }).lean();
  if (!existing || !existing.expiry) return 0;
  const createdTime = existing.lastSentAt
    ? new Date(existing.lastSentAt).getTime()
    : new Date(existing.expiry).getTime() - ttlMs;
  const elapsed = (Date.now() - createdTime) / 1000;
  if (elapsed < cooldownSeconds) {
    return Math.ceil(cooldownSeconds - elapsed);
  }
  return 0;
}

async function checkResendPolicy(email, type, ttlMs, cooldownSeconds = 60, maxResends = 3) {
  const existing = await Otp.findOne({ email, type }).lean();
  if (!existing) return { allowed: true, waitSeconds: 0, resendCount: 0 };

  const resendCount = existing.resendCount || 0;
  if (resendCount >= maxResends) {
    return { allowed: false, reason: 'max_resends', waitSeconds: 0, resendCount };
  }

  const createdTime = existing.lastSentAt
    ? new Date(existing.lastSentAt).getTime()
    : new Date(existing.expiry).getTime() - ttlMs;
  const elapsed = (Date.now() - createdTime) / 1000;
  if (elapsed < cooldownSeconds) {
    return {
      allowed: false,
      reason: 'cooldown',
      waitSeconds: Math.ceil(cooldownSeconds - elapsed),
      resendCount,
    };
  }

  return { allowed: true, waitSeconds: 0, resendCount };
}

async function storeOtp(email, type, role, otpPlain, ttlMs, { incrementResend = false } = {}) {
  const now = new Date();
  const expiry = new Date(now.getTime() + ttlMs);
  const hashed = hashOtp(email, type, otpPlain, ACTIVE_KEY_VERSION);
  const update = {
    $set: {
      otp: hashed,
      expiry,
      role,
      type,
      attempts: 0,
      lastSentAt: now,
      keyVersion: ACTIVE_KEY_VERSION,
      revokedAt: null,
      deliveryStatus: 'pending',
    },
  };
  if (incrementResend) {
    update.$inc = { resendCount: 1 };
  } else {
    update.$set.resendCount = 0;
  }

  await Otp.updateOne({ email, type }, update, { upsert: true });
}

async function markOtpDeliveryStatus(email, type, sent) {
  await Otp.updateOne(
    { email, type },
    { $set: { deliveryStatus: sent ? 'sent' : 'failed' } }
  );
}

async function revokeOtp(email, type) {
  await Otp.deleteOne({ email, type });
}

/**
 * Atomically verifies and consumes a purpose-bound OTP.
 * Enforces revocation, delivery status, server-authoritative expiration, attempt limit,
 * and single-use consumption via findOneAndDelete on the expected HMAC digest.
 */
async function verifyAndConsumeOtp(email, type, otpInput, { maxAttempts = DEFAULT_MAX_ATTEMPTS } = {}) {
  const record = await Otp.findOne({ email, type });
  if (!record) {
    return { ok: false, status: 401, reason: 'not_found', detail: 'Invalid OTP' };
  }

  if (record.revokedAt) {
    return { ok: false, status: 401, reason: 'revoked', detail: 'Verification code has been revoked.' };
  }

  if (record.deliveryStatus === 'failed') {
    return { ok: false, status: 401, reason: 'delivery_failed', detail: 'OTP delivery failed. Please request a new OTP.' };
  }

  const now = new Date();
  if (now > record.expiry) {
    await Otp.deleteOne({ _id: record._id });
    return { ok: false, status: 401, reason: 'expired', detail: 'OTP expired' };
  }

  if ((record.attempts || 0) >= maxAttempts) {
    await Otp.deleteOne({ _id: record._id });
    return { ok: false, status: 401, reason: 'max_attempts', role: record.role, detail: 'Too many failed attempts. OTP invalidated.' };
  }

  const expectedHash = hashOtp(email, type, otpInput, record.keyVersion || ACTIVE_KEY_VERSION);
  if (!timingSafeEqualStr(record.otp, expectedHash)) {
    const updated = await Otp.findOneAndUpdate(
      { _id: record._id },
      { $inc: { attempts: 1 } },
      { new: true }
    );
    const attempts = updated ? updated.attempts : (record.attempts || 0) + 1;
    if (attempts >= maxAttempts) {
      await Otp.deleteOne({ _id: record._id });
      return {
        ok: false,
        status: 401,
        reason: 'max_attempts',
        role: record.role,
        attempts,
        detail: 'Too many failed attempts. OTP invalidated.',
      };
    }
    return {
      ok: false,
      status: 401,
      reason: 'mismatch',
      role: record.role,
      attempts,
      detail: `Invalid OTP. ${Math.max(0, maxAttempts - attempts)} attempts remaining.`,
    };
  }

  // Atomic single-use consumption: only one concurrent request can delete this matching record
  const consumed = await Otp.findOneAndDelete({
    _id: record._id,
    otp: expectedHash,
    deliveryStatus: { $ne: 'failed' },
    expiry: { $gt: now },
    attempts: { $lt: maxAttempts },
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
  checkResendPolicy,
  storeOtp,
  markOtpDeliveryStatus,
  revokeOtp,
  verifyAndConsumeOtp,
};
