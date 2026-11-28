'use strict';

const { authorizeWardAccess } = require('../../services/guardianService');
const { resolveAdminTenant, isSameTenant } = require('../../utils/tenantScope');
const User = require('../../models/User');

function isMethodAllowed(session, method) {
  const raw = session?.verification_methods;
  if (!Array.isArray(raw) || raw.length === 0) return true;
  const normalized = raw.map((m) => String(m || '').trim().toLowerCase()).filter(Boolean);
  if (normalized.length === 0) return true;
  if (method === 'kiosk') {
    return normalized.includes('kiosk') || normalized.includes('face');
  }
  return normalized.includes(method);
}

function resolveCheckInStatus(session, timestamp = new Date()) {
  const thresholdMins = Number(session?.late_threshold_minutes);
  if (!Number.isFinite(thresholdMins) || thresholdMins <= 0 || !session?.start_time) {
    return 'Present';
  }
  const startMs = new Date(session.start_time).getTime();
  if (!Number.isFinite(startMs)) return 'Present';
  return (timestamp.getTime() - startMs) > thresholdMins * 60000 ? 'Late' : 'Present';
}

async function canReadStudentAttendance(req, targetEmail) {
  const cleanTarget = String(targetEmail || '').trim().toLowerCase();
  const callerEmail = String(req.userEmail || '').trim().toLowerCase();
  const role = String(req.userRole || '').toLowerCase();

  if (role === 'super_admin') return true;
  if (callerEmail === cleanTarget) return true;
  if (role === 'parent') {
    const authz = await authorizeWardAccess(req, cleanTarget, 'view_attendance');
    return Boolean(authz.allowed);
  }
  if (['teacher', 'hod', 'principal', 'management', 'admin'].includes(role)) {
    const [tenant, targetUser] = await Promise.all([
      resolveAdminTenant(req),
      User.findOne({ email: cleanTarget }, 'college_id college').lean(),
    ]);
    return isSameTenant(tenant, targetUser);
  }
  return false;
}

module.exports = {
  isMethodAllowed,
  resolveCheckInStatus,
  canReadStudentAttendance,
};

