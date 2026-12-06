'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const BiometricProfile = require('../../models/BiometricProfile');
const ReportJob = require('../../models/ReportJob');
const UserSession = require('../../models/UserSession');
const SystemAuditLog = require('../../models/SystemAuditLog');
const { isSameTenant } = require('../../utils/tenantScope');
const { evaluateDependencies } = require('../admin/dependency.service');

/**
 * Full user dependency graph across academic, attendance, guardian, session, biometric, report, and audit records.
 */
async function inspectUserDependencies(userId, tenant) {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return { invalidId: true, found: false };
  }

  const baseDeps = await evaluateDependencies('user', userId, tenant);
  if (!baseDeps.found || baseDeps.forbidden) return baseDeps;

  const user = await User.findById(userId, 'email institutions role account_status college_id').lean();
  if (!user || !isSameTenant(tenant, user)) {
    return { found: true, forbidden: true };
  }

  const emailLower = user.email.toLowerCase();
  const [biometricCount, reportCount, activeSessionTokens, auditCount] = await Promise.all([
    BiometricProfile.countDocuments({ user_email: emailLower }),
    ReportJob.countDocuments({ requested_by: emailLower }),
    UserSession.countDocuments({
      userId: emailLower,
      ...(tenant?.collegeId ? { $or: [{ college_id: tenant.collegeId }, { college_id: { $exists: false } }] } : {}),
    }),
    SystemAuditLog.countDocuments({
      $or: [{ entity_id: userId }, { actor_email: emailLower }, { 'details.target_email': emailLower }],
    }),
  ]);

  const otherInstitutions = (user.institutions || []).filter(
    (inst) => !tenant?.collegeId || inst.college_id !== tenant.collegeId
  );

  const blockingReasons = [...(baseDeps.blockingReasons || [])];
  if (otherInstitutions.length > 0) {
    blockingReasons.push(`${otherInstitutions.length} external institutional membership(s)`);
  }
  if (biometricCount > 0) {
    blockingReasons.push(`${biometricCount} registered biometric profile(s)`);
  }

  const safeToDelete = baseDeps.safeToDelete && otherInstitutions.length === 0;
  return {
    ...baseDeps,
    summary: {
      ...baseDeps.summary,
      biometric_profiles: biometricCount,
      generated_reports: reportCount,
      active_login_sessions: activeSessionTokens,
      audit_records: auditCount,
      other_institution_memberships: otherInstitutions.length,
    },
    blockingReasons,
    safeToDelete,
    recommendedAction: safeToDelete ? 'delete' : 'archive',
    externalMembershipsCount: otherInstitutions.length,
  };
}

module.exports = {
  inspectUserDependencies,
};
