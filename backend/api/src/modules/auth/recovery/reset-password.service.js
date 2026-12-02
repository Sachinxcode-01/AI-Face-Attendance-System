'use strict';

const mongoose = require('mongoose');
const User = require('../../../models/User');
const otpService = require('../verification/otp.service');
const passwordService = require('../credentials/password.service');
const sessionService = require('../sessions/session.service');
const recoveryChallengeRepository = require('./recovery-challenge.repository');
const resetPasswordPolicy = require('./reset-password.policy');
const resetPasswordEvents = require('./reset-password.events');

/**
 * Completes password recovery: validates policy & active account eligibility,
 * atomically consumes the purpose-bound OTP, hashes the new password with scrypt,
 * updates only credential fields, revokes all active sessions, and queues
 * security notification without ever weakening MFA, roles, or memberships.
 */
async function executePasswordReset({ email, otp, newPassword, req, res, requestId, logSecurityEvent }) {
  if (mongoose.connection.readyState !== 1) {
    return {
      status: 503,
      body: { detail: 'Authentication service temporarily unavailable' },
    };
  }

  const pwError = resetPasswordPolicy.validateResetPassword(newPassword, email);
  if (pwError) {
    resetPasswordEvents.logResetEvent('password_reset_rejected', {
      email,
      requestId,
      outcome: 'policy_violation',
    });
    return { status: 400, body: { detail: pwError } };
  }

  const user = await recoveryChallengeRepository.findUserForRecovery(email);
  const eligibility = resetPasswordPolicy.evaluateResetTarget(user);
  if (!eligibility.ok) {
    resetPasswordEvents.logResetEvent('password_reset_rejected', {
      email,
      requestId,
      outcome: eligibility.reason,
    });
    return { status: eligibility.status, body: { detail: eligibility.detail } };
  }

  const otpResult = await otpService.verifyAndConsumeOtp(email, 'password_reset', otp);
  if (!otpResult.ok) {
    if (logSecurityEvent && (otpResult.reason === 'max_attempts' || otpResult.reason === 'mismatch')) {
      await logSecurityEvent(
        email,
        otpResult.role || eligibility.role,
        'PASSWORD_RESET_FAILED',
        { reason: otpResult.reason, attempts: otpResult.attempts, requestId },
        req
      );
    }
    resetPasswordEvents.logResetEvent('password_reset_rejected', {
      email,
      requestId,
      role: eligibility.role,
      privileged: eligibility.privileged,
      outcome: otpResult.reason,
    });
    return { status: otpResult.status, body: { detail: otpResult.detail } };
  }

  const hashedPassword = await passwordService.hashPassword(newPassword);

  const filter = user.account_status ? { email, account_status: 'active' } : { email };
  await User.updateOne(filter, {
    $set: {
      password: hashedPassword,
      password_changed_at: new Date(),
      failedLoginAttempts: 0,
      lockoutUntil: null,
    },
  });

  try {
    await sessionService.revokeAllUserSessions(email);
  } catch (err) {
    console.error(`[Auth] Session revocation warning (requestId=${requestId || 'n/a'}):`, err.message);
  }
  if (res) {
    sessionService.clearRefreshCookie(res);
  }

  resetPasswordEvents.dispatchResetSuccessNotification({ email, requestId });

  if (logSecurityEvent) {
    await logSecurityEvent(
      email,
      eligibility.role,
      'PASSWORD_RESET',
      { status: 'success', privileged: eligibility.privileged, requestId },
      req
    );
  }

  resetPasswordEvents.logResetEvent('password_reset_succeeded', {
    email,
    requestId,
    role: eligibility.role,
    privileged: eligibility.privileged,
    outcome: 'success',
  });

  return {
    status: 200,
    body: { success: true, message: 'Password updated successfully' },
  };
}

module.exports = {
  executePasswordReset,
};
