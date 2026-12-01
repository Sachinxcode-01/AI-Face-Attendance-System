const GENERIC_RECOVERY_MESSAGE =
  'If an eligible account exists for this email address, password reset instructions will be sent.';

const PASSWORD_RESET_OTP_TTL_MS = 5 * 60 * 1000;
const PASSWORD_RESET_COOLDOWN_SECONDS = 60;

/**
 * Evaluates whether a user record is eligible to receive a password reset OTP.
 * Suspended, archived, or pending accounts are rejected silently to avoid enumeration.
 */
function evaluateRecoveryEligibility(user) {
  if (!user) {
    return { eligible: false, reason: 'not_found' };
  }

  if (user.account_status && user.account_status !== 'active') {
    return { eligible: false, reason: 'inactive_account', status: user.account_status };
  }

  return {
    eligible: true,
    role: user.role,
    hasPassword: Boolean(user.password),
    hasOAuth: Array.isArray(user.oauth_providers) && user.oauth_providers.length > 0,
  };
}

module.exports = {
  GENERIC_RECOVERY_MESSAGE,
  PASSWORD_RESET_OTP_TTL_MS,
  PASSWORD_RESET_COOLDOWN_SECONDS,
  evaluateRecoveryEligibility,
};
