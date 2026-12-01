const otpService = require('../verification/otp.service');
const recoveryChallengeRepository = require('./recovery-challenge.repository');
const {
  PASSWORD_RESET_OTP_TTL_MS,
  PASSWORD_RESET_COOLDOWN_SECONDS,
} = require('./recovery.policy');

/**
 * Generates and stores a purpose-bound password reset OTP, respecting resend cooldown.
 * Cooldown suppression is returned to callers without leaking existence to HTTP clients.
 */
async function issuePasswordResetChallenge(email, role) {
  const waitSeconds = await recoveryChallengeRepository.getResendCooldownSeconds(
    email,
    PASSWORD_RESET_OTP_TTL_MS,
    PASSWORD_RESET_COOLDOWN_SECONDS
  );

  if (waitSeconds > 0) {
    return { issued: false, reason: 'cooldown_active', waitSeconds };
  }

  const otpPlain = otpService.generateNumericOtp(6);
  await recoveryChallengeRepository.savePasswordResetOtp(
    email,
    role,
    otpPlain,
    PASSWORD_RESET_OTP_TTL_MS
  );

  return { issued: true, otpPlain };
}

module.exports = {
  issuePasswordResetChallenge,
};
