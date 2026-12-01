const mongoose = require('mongoose');
const recoveryChallengeRepository = require('./recovery-challenge.repository');
const recoveryChallengeService = require('./recovery-challenge.service');
const recoveryEvents = require('./recovery.events');
const {
  GENERIC_RECOVERY_MESSAGE,
  evaluateRecoveryEligibility,
} = require('./recovery.policy');

/**
 * Initiates password recovery while preserving uniform HTTP responses and timing
 * across existing, non-existing, cooldown-suppressed, and ineligible accounts.
 */
async function requestPasswordReset({ email, requestId }) {
  if (mongoose.connection.readyState !== 1) {
    return {
      status: 503,
      body: { detail: 'Authentication service temporarily unavailable' },
    };
  }

  const user = await recoveryChallengeRepository.findUserForRecovery(email);
  const eligibility = evaluateRecoveryEligibility(user);

  if (!eligibility.eligible) {
    recoveryEvents.logRecoveryEvent('recovery_skipped', {
      email,
      requestId,
      outcome: eligibility.reason,
    });
    return {
      status: 200,
      body: { success: true, message: GENERIC_RECOVERY_MESSAGE },
    };
  }

  const challenge = await recoveryChallengeService.issuePasswordResetChallenge(
    email,
    eligibility.role
  );

  if (!challenge.issued) {
    recoveryEvents.logRecoveryEvent('recovery_cooldown_suppressed', {
      email,
      requestId,
      outcome: challenge.reason,
    });
    return {
      status: 200,
      body: { success: true, message: GENERIC_RECOVERY_MESSAGE },
    };
  }

  recoveryEvents.logRecoveryEvent('otp_generated', {
    email,
    requestId,
    outcome: 'issued',
  });

  recoveryEvents.dispatchRecoveryOtpEmail({
    email,
    otpPlain: challenge.otpPlain,
    requestId,
  });

  return {
    status: 200,
    body: { success: true, message: GENERIC_RECOVERY_MESSAGE },
  };
}

module.exports = {
  requestPasswordReset,
};
