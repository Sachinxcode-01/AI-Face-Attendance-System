'use strict';

const mongoose = require('mongoose');
const EmailService = require('../../../services/emailService');
const { trackJob } = require('../../../utils/jobTracker');
const User = require('../../../models/User');
const AuthService = require('../../../services/authService');
const otpService = require('./otp.service');
const sessionService = require('../sessions/session.service');
const { getPurposePolicy, canActivateOnEmailVerify } = require('./verification.policy');
const { logVerificationEvent, dispatchVerificationOtp } = require('./verification.events');

const GENERIC_LOGIN_OTP_MSG =
  'If an eligible account exists for this email address, a verification code will be sent.';
const GENERIC_EMAIL_VERIFICATION_MSG =
  'If an eligible account exists, a verification code will be sent.';

async function requestLoginOtp({ email, requestId }) {
  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Authentication service temporarily unavailable' } };
  }

  const user = await User.findOne({ email }).select('email role account_status phone').lean();
  if (!user || (user.account_status && user.account_status !== 'active')) {
    logVerificationEvent('otp_skipped', { email, purpose: 'login', requestId, outcome: 'ineligible' });
    return { status: 200, body: { success: true, message: GENERIC_LOGIN_OTP_MSG } };
  }

  const policy = getPurposePolicy('login');
  const resendCheck = await otpService.checkResendPolicy(
    email,
    'login',
    policy.ttlMs,
    policy.cooldownSeconds,
    policy.maxResends
  );
  if (!resendCheck.allowed) {
    // Suppress silently to avoid account enumeration via 429
    logVerificationEvent('otp_suppressed', {
      email,
      purpose: 'login',
      requestId,
      outcome: resendCheck.reason,
    });
    return { status: 200, body: { success: true, message: GENERIC_LOGIN_OTP_MSG } };
  }

  const otpPlain = otpService.generateNumericOtp(6);
  await otpService.storeOtp(email, 'login', user.role, otpPlain, policy.ttlMs, {
    incrementResend: resendCheck.resendCount > 0 || (await otpService.checkResendCooldown(email, 'login', policy.ttlMs, policy.cooldownSeconds)) > 0,
  });

  logVerificationEvent('otp_generated', { email, purpose: 'login', requestId, outcome: 'issued' });

  dispatchVerificationOtp({
    email,
    phone: user.phone,
    otpPlain,
    purpose: 'login',
    emailTemplate: policy.emailTemplate,
    requestId,
    allowSmsFailover: true,
  });

  return { status: 200, body: { success: true, message: GENERIC_LOGIN_OTP_MSG } };
}

async function verifyLoginOtp({ email, otp, req, res, requestId, logSecurityEvent }) {
  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Authentication service temporarily unavailable' } };
  }

  const policy = getPurposePolicy('login');
  const result = await otpService.verifyAndConsumeOtp(email, 'login', otp, {
    maxAttempts: policy.maxAttempts,
  });
  if (!result.ok) {
    if (logSecurityEvent && (result.reason === 'max_attempts' || result.reason === 'mismatch')) {
      await logSecurityEvent(
        email,
        result.role,
        'LOGIN_FAILED',
        { reason: result.reason, attempts: result.attempts, requestId },
        req
      );
    }
    logVerificationEvent('otp_verify_failed', { email, purpose: 'login', requestId, outcome: result.reason });
    return { status: result.status, body: { detail: result.detail } };
  }

  const user = await User.findOne({ email });
  if (!user) {
    return { status: 401, body: { detail: 'Account not found.' } };
  }
  if (user.account_status && user.account_status !== 'active') {
    return {
      status: 403,
      body: { detail: 'Your account is inactive or suspended. Contact your administrator.' },
    };
  }

  if (user.mfa && user.mfa.enabled) {
    const mfaToken = AuthService.createAccessToken({ sub: email, role: user.role, mfa_pending: true }, 5);
    return {
      status: 200,
      body: {
        success: true,
        mfa_required: true,
        mfa_token: mfaToken,
        message: 'Additional verification is required.',
      },
    };
  }

  const role = user.role || result.role;
  const token = AuthService.createAccessToken({ sub: email, role });
  const refreshToken = await sessionService.registerSession(email, token, req, false, 'otp');
  await User.updateOne({ _id: user._id }, { $set: { last_login_at: new Date(), email_verified: true } }).catch(() => {});

  if (logSecurityEvent) {
    await logSecurityEvent(
      email,
      role,
      'LOGIN_EVENT',
      { method: 'otp', device: req.headers['user-agent'], requestId },
      req
    );
  }

  logVerificationEvent('otp_verified', { email, purpose: 'login', requestId, outcome: 'success' });

  return {
    status: 200,
    body: sessionService.formatAuthResponse(user, token, refreshToken, 'OTP verified successfully', req, res),
  };
}

async function requestEmailVerification({ email, requestId }) {
  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Authentication service temporarily unavailable' } };
  }

  const user = await User.findOne({ email }).select('email role account_status email_verified').lean();
  // Allow both pending and active unverified accounts; never reveal status or existence
  if (!user || user.email_verified || (user.account_status && !['active', 'pending'].includes(user.account_status))) {
    logVerificationEvent('otp_skipped', { email, purpose: 'email_verification', requestId, outcome: 'ineligible' });
    return { status: 200, body: { success: true, message: GENERIC_EMAIL_VERIFICATION_MSG } };
  }

  const policy = getPurposePolicy('email_verification');
  const resendCheck = await otpService.checkResendPolicy(
    email,
    'email_verification',
    policy.ttlMs,
    policy.cooldownSeconds,
    policy.maxResends
  );
  if (!resendCheck.allowed) {
    logVerificationEvent('otp_suppressed', {
      email,
      purpose: 'email_verification',
      requestId,
      outcome: resendCheck.reason,
    });
    return { status: 200, body: { success: true, message: GENERIC_EMAIL_VERIFICATION_MSG } };
  }

  const otpPlain = otpService.generateNumericOtp(6);
  await otpService.storeOtp(email, 'email_verification', user.role, otpPlain, policy.ttlMs, {
    incrementResend: true,
  });

  logVerificationEvent('otp_generated', { email, purpose: 'email_verification', requestId, outcome: 'issued' });

  dispatchVerificationOtp({
    email,
    otpPlain,
    purpose: 'email_verification',
    emailTemplate: policy.emailTemplate,
    requestId,
    allowSmsFailover: false,
  });

  return { status: 200, body: { success: true, message: GENERIC_EMAIL_VERIFICATION_MSG } };
}

async function verifyEmailOwnership({ email, otp, req, requestId, logSecurityEvent }) {
  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Authentication service temporarily unavailable' } };
  }

  const policy = getPurposePolicy('email_verification');
  const result = await otpService.verifyAndConsumeOtp(email, 'email_verification', otp, {
    maxAttempts: policy.maxAttempts,
  });
  if (!result.ok) {
    logVerificationEvent('otp_verify_failed', { email, purpose: 'email_verification', requestId, outcome: result.reason });
    return { status: result.status, body: { detail: result.detail } };
  }

  const existing = await User.findOne({ email }).select('email role account_status').lean();
  if (!existing || (existing.account_status && !['active', 'pending'].includes(existing.account_status))) {
    return { status: 404, body: { detail: 'User not found' } };
  }

  const updateFields = { email_verified: true };
  if (canActivateOnEmailVerify(existing)) {
    updateFields.account_status = 'active';
  }

  const user = await User.findOneAndUpdate(
    { email, account_status: { $in: ['active', 'pending'] } },
    { $set: updateFields },
    { new: true }
  );
  if (!user) {
    return { status: 404, body: { detail: 'User not found' } };
  }

  if (canActivateOnEmailVerify(existing)) {
    trackJob(EmailService.sendRegistrationSuccess(user.email, user.full_name || 'User').catch(() => {}));
  }

  if (logSecurityEvent) {
    await logSecurityEvent(email, user.role, 'EMAIL_VERIFIED', { requestId }, req);
  }

  logVerificationEvent('otp_verified', { email, purpose: 'email_verification', requestId, outcome: 'success' });

  return {
    status: 200,
    body: {
      success: true,
      email_verified: true,
      account_status: user.account_status,
      message: 'Email verified successfully.',
    },
  };
}

module.exports = {
  requestLoginOtp,
  verifyLoginOtp,
  requestEmailVerification,
  verifyEmailOwnership,
};
