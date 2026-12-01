'use strict';

const AttendanceAuditLog = require('../../../models/AttendanceAuditLog');

function maskEmail(email) {
  const s = String(email || '');
  const parts = s.split('@');
  if (parts.length !== 2) return 'masked';
  return `${parts[0][0] || '*'}***@${parts[1]}`;
}

function logRegistrationMetric(event, req, meta = {}) {
  const payload = {
    event,
    requestId: req?.id || req?.headers?.['x-request-id'] || null,
    ...meta,
    ...(meta.email ? { email: maskEmail(meta.email) } : {}),
  };
  console.log(JSON.stringify(payload));
}

async function recordRegistrationAudit(email, role, action, details, req) {
  try {
    const ip = req ? (req.ip || req.headers['x-forwarded-for'] || '127.0.0.1') : '127.0.0.1';
    await AttendanceAuditLog.create({
      actor_email: email,
      role: role || 'student',
      action,
      details,
      ip_address: ip,
    });
  } catch (err) {
    console.error('[Registration] Audit log error:', err.message);
  }
}

module.exports = {
  logRegistrationMetric,
  recordRegistrationAudit,
};
