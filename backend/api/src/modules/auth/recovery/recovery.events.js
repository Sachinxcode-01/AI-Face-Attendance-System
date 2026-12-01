const EmailService = require('../../../services/emailService');
const { trackJob } = require('../../../utils/jobTracker');
const recoveryChallengeRepository = require('./recovery-challenge.repository');

function maskEmail(email) {
  if (!email || typeof email !== 'string' || !email.includes('@')) {
    return 'masked';
  }
  const [local, domain] = email.split('@');
  return `${local[0] || '*'}***@${domain || ''}`;
}

function logRecoveryEvent(event, { email, requestId, outcome, detail } = {}) {
  console.log(
    JSON.stringify({
      event,
      purpose: 'password_reset',
      recipient: maskEmail(email),
      requestId: requestId || undefined,
      outcome: outcome || undefined,
      detail: detail || undefined,
    })
  );
}

/**
 * Dispatches the password reset OTP email in a tracked background job so the HTTP
 * response stays fast and timing-uniform regardless of account existence.
 */
function dispatchRecoveryOtpEmail({ email, otpPlain, requestId }) {
  const job = (async () => {
    try {
      const sent = await EmailService.sendOtp(email, otpPlain, 'password_reset');
      await recoveryChallengeRepository.markPasswordResetDeliveryStatus(email, sent);
      logRecoveryEvent('recovery_email_dispatched', {
        email,
        requestId,
        outcome: sent ? 'sent' : 'failed',
      });
    } catch (err) {
      await recoveryChallengeRepository
        .markPasswordResetDeliveryStatus(email, false)
        .catch(() => {});
      console.error(
        `[Auth] Recovery email dispatch error (requestId=${requestId || 'n/a'}):`,
        err.message
      );
    }
  })();

  trackJob(job);
  return job;
}

module.exports = {
  maskEmail,
  logRecoveryEvent,
  dispatchRecoveryOtpEmail,
};
