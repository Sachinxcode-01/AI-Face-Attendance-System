'use strict';

const EmailService = require('../../../services/emailService');
const SmsService = require('../../../services/smsService');
const { trackJob } = require('../../../utils/jobTracker');
const otpService = require('./otp.service');
const { maskEmail } = require('../recovery/recovery.events');

function logVerificationEvent(event, { email, purpose, requestId, outcome, detail } = {}) {
  console.log(
    JSON.stringify({
      event,
      purpose,
      recipient: maskEmail(email),
      requestId: requestId || undefined,
      outcome: outcome || undefined,
      detail: detail || undefined,
    })
  );
}

/**
 * Dispatches verification OTP via email (with optional SMS failover for login)
 * in a tracked background job so HTTP endpoints return fast and timing-uniformly.
 */
function dispatchVerificationOtp({ email, phone, otpPlain, purpose, emailTemplate, requestId, allowSmsFailover = false }) {
  const job = (async () => {
    try {
      const emailSent = await EmailService.sendOtp(email, otpPlain, emailTemplate);
      if (emailSent) {
        await otpService.markOtpDeliveryStatus(email, purpose, true);
        logVerificationEvent('otp_dispatched', { email, purpose, requestId, outcome: 'email_sent' });
        return;
      }

      if (allowSmsFailover && phone) {
        const smsResult = await SmsService.sendOtp(phone, otpPlain, purpose);
        if (smsResult && smsResult.success) {
          await otpService.markOtpDeliveryStatus(email, purpose, true);
          logVerificationEvent('otp_dispatched', { email, purpose, requestId, outcome: 'sms_sent' });
          return;
        }
      }

      await otpService.markOtpDeliveryStatus(email, purpose, false);
      logVerificationEvent('otp_dispatch_failed', { email, purpose, requestId, outcome: 'failed' });
    } catch (err) {
      await otpService.markOtpDeliveryStatus(email, purpose, false).catch(() => {});
      console.error(`[Auth] Verification dispatch error (purpose=${purpose}, requestId=${requestId || 'n/a'}):`, err.message);
    }
  })();

  trackJob(job);
  return job;
}

module.exports = {
  logVerificationEvent,
  dispatchVerificationOtp,
};
