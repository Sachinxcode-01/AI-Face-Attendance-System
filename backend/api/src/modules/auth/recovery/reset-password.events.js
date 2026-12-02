'use strict';

const EmailService = require('../../../services/emailService');
const { trackJob } = require('../../../utils/jobTracker');
const { maskEmail } = require('./recovery.events');

function logResetEvent(event, { email, requestId, role, privileged, outcome, reason } = {}) {
  console.log(
    JSON.stringify({
      event,
      purpose: 'password_reset',
      recipient: maskEmail(email),
      requestId: requestId || undefined,
      role: role || undefined,
      privileged: typeof privileged === 'boolean' ? privileged : undefined,
      outcome: outcome || undefined,
      reason: reason || undefined,
    })
  );
}

/**
 * Dispatches password-change security notification in a tracked background job.
 * Delivery failure is logged and never rolls back an already-committed password update.
 */
function dispatchResetSuccessNotification({ email, requestId }) {
  const job = (async () => {
    try {
      const sent = await EmailService.sendResetPasswordSuccess(email);
      logResetEvent('reset_notification_dispatched', {
        email,
        requestId,
        outcome: sent ? 'sent' : 'failed',
      });
    } catch (err) {
      console.error(
        `[Auth] Password reset notification error (requestId=${requestId || 'n/a'}):`,
        err.message
      );
    }
  })();

  trackJob(job);
  return job;
}

module.exports = {
  logResetEvent,
  dispatchResetSuccessNotification,
};
