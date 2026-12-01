const User = require('../../../models/User');
const otpService = require('../verification/otp.service');

async function findUserForRecovery(email) {
  return User.findOne({ email })
    .select('email role account_status password oauth_providers')
    .lean();
}

async function getResendCooldownSeconds(email, ttlMs, cooldownSeconds) {
  return otpService.checkResendCooldown(email, 'password_reset', ttlMs, cooldownSeconds);
}

async function savePasswordResetOtp(email, role, otpPlain, ttlMs) {
  return otpService.storeOtp(email, 'password_reset', role, otpPlain, ttlMs);
}

async function markPasswordResetDeliveryStatus(email, sent) {
  return otpService.markOtpDeliveryStatus(email, 'password_reset', sent);
}

module.exports = {
  findUserForRecovery,
  getResendCooldownSeconds,
  savePasswordResetOtp,
  markPasswordResetDeliveryStatus,
};
