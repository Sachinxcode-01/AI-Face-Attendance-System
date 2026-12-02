'use strict';

const { PUBLIC_SELF_REGISTER_ROLES } = require('../policies/authPolicy');

const PURPOSE_POLICIES = {
  login: {
    ttlMs: (Number(process.env.OTP_LOGIN_TTL_SECONDS) || 300) * 1000,
    cooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 60,
    maxResends: Number(process.env.OTP_MAX_RESENDS) || 3,
    maxAttempts: Number(process.env.OTP_MAX_ATTEMPTS) || 5,
    emailTemplate: 'login',
  },
  email_verification: {
    ttlMs: (Number(process.env.OTP_DEFAULT_TTL_SECONDS) || 600) * 1000,
    cooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 60,
    maxResends: Number(process.env.OTP_MAX_RESENDS) || 3,
    maxAttempts: Number(process.env.OTP_MAX_ATTEMPTS) || 5,
    emailTemplate: 'register',
  },
  password_reset: {
    ttlMs: (Number(process.env.OTP_RECOVERY_TTL_SECONDS) || 300) * 1000,
    cooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 60,
    maxResends: Number(process.env.OTP_MAX_RESENDS) || 3,
    maxAttempts: Number(process.env.OTP_MAX_ATTEMPTS) || 5,
    emailTemplate: 'password_reset',
  },
};

function getPurposePolicy(purpose) {
  return PURPOSE_POLICIES[purpose] || PURPOSE_POLICIES.email_verification;
}

/**
 * Only self-registered roles (student, parent) with pending status auto-activate
 * upon email ownership verification. Privileged/faculty accounts require institutional approval.
 */
function canActivateOnEmailVerify(user) {
  if (!user) return false;
  if (user.account_status !== 'pending') return false;
  return PUBLIC_SELF_REGISTER_ROLES.has(String(user.role || '').toLowerCase());
}

module.exports = {
  PURPOSE_POLICIES,
  getPurposePolicy,
  canActivateOnEmailVerify,
};
