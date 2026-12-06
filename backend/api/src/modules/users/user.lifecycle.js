'use strict';

const User = require('../../models/User');
const UserSession = require('../../models/UserSession');

const MEMBERSHIP_STATUSES = [
  'invited',
  'pending_verification',
  'pending_approval',
  'active',
  'suspended',
  'inactive',
  'archived',
  'revoked',
];

const VALID_TRANSITIONS = Object.freeze({
  invited: new Set(['invited', 'pending_verification', 'pending_approval', 'active', 'suspended', 'archived', 'revoked']),
  pending: new Set(['pending', 'pending_verification', 'pending_approval', 'active', 'suspended', 'archived', 'revoked']),
  pending_verification: new Set(['pending_verification', 'pending_approval', 'active', 'suspended', 'archived', 'revoked']),
  pending_approval: new Set(['pending_approval', 'active', 'suspended', 'archived', 'revoked']),
  active: new Set(['active', 'suspended', 'inactive', 'archived', 'revoked']),
  suspended: new Set(['suspended', 'active', 'archived', 'revoked']),
  inactive: new Set(['inactive', 'active', 'suspended', 'archived', 'revoked']),
  archived: new Set(['archived', 'active', 'revoked']),
  revoked: new Set(['revoked', 'active', 'archived']),
});

function isTransitionAllowed(fromStatus, toStatus) {
  const fromKey = String(fromStatus || 'active').toLowerCase();
  const toKey = String(toStatus || '').toLowerCase();
  if (!MEMBERSHIP_STATUSES.includes(toKey)) return false;
  const allowedSet = VALID_TRANSITIONS[fromKey];
  if (!allowedSet) return true;
  return allowedSet.has(toKey);
}

/**
 * Apply an institutional membership status change without corrupting unrelated institution
 * memberships when a user belongs to multiple colleges.
 */
async function applyMembershipTransition(targetUser, tenant, nextStatus, { actorEmail, reason = '', academicOverride = null } = {}) {
  const cleanNext = String(nextStatus || '').toLowerCase();
  const institutions = Array.isArray(targetUser.institutions) ? [...targetUser.institutions] : [];
  const targetCollegeId = tenant?.collegeId || targetUser.college_id || null;
  const now = new Date();

  let currentStatus = targetUser.account_status || 'active';
  let idx = targetCollegeId ? institutions.findIndex((m) => m.college_id === targetCollegeId) : -1;

  if (idx >= 0) {
    currentStatus = institutions[idx].status || currentStatus;
  }

  if (!isTransitionAllowed(currentStatus, cleanNext)) {
    return {
      ok: false,
      status: 409,
      detail: `Invalid membership lifecycle transition from "${currentStatus}" to "${cleanNext}".`,
    };
  }

  // Ensure membership record for caller's institution exists and records the transition
  if (targetCollegeId) {
    if (idx === -1) {
      institutions.push({
        college_id: targetCollegeId,
        college_name: tenant?.collegeName || targetUser.college || '',
        role: targetUser.role,
        department: targetUser.department || '',
        course: targetUser.course || '',
        section: targetUser.section || '',
        semester: targetUser.semester || '',
        campus: targetUser.campus || 'Main Campus',
        status: cleanNext,
        suspended_reason: cleanNext === 'suspended' ? String(reason || '').slice(0, 300) : null,
        archived_at: cleanNext === 'archived' ? now : null,
        archived_by: cleanNext === 'archived' ? actorEmail : null,
        joined_at: targetUser.created_at || now,
        updated_at: now,
        updated_by: actorEmail,
      });
    } else {
      const m = institutions[idx];
      m.status = cleanNext;
      m.updated_at = now;
      m.updated_by = actorEmail;
      if (cleanNext === 'suspended') m.suspended_reason = String(reason || '').slice(0, 300);
      if (cleanNext === 'archived') {
        m.archived_at = now;
        m.archived_by = actorEmail;
      }
      if (cleanNext === 'active') {
        m.suspended_reason = null;
        m.archived_at = null;
        m.archived_by = null;
      }
    }
    targetUser.institutions = institutions;
  }

  // Check whether the user holds active memberships in any OTHER institution
  const otherActiveInstitutions = institutions.filter(
    (m) => (!targetCollegeId || m.college_id !== targetCollegeId) && m.status === 'active'
  );
  const hasOtherActiveMembership = otherActiveInstitutions.length > 0;

  if (academicOverride && cleanNext === 'active') {
    if (academicOverride.department) targetUser.department = String(academicOverride.department).trim();
    if (academicOverride.course) targetUser.course = String(academicOverride.course).trim();
    if (academicOverride.semester) targetUser.semester = String(academicOverride.semester).trim();
    if (academicOverride.section) targetUser.section = String(academicOverride.section).trim();
    if (academicOverride.academic_year) targetUser.academic_year = String(academicOverride.academic_year).trim();
  }

  const emailLower = targetUser.email.toLowerCase();
  const isRestrictive = ['suspended', 'archived', 'revoked', 'inactive'].includes(cleanNext);

  if (hasOtherActiveMembership && isRestrictive) {
    // Do NOT suspend global SmartFace account or revoke sessions belonging to unrelated institutions!
    targetUser.account_status = 'active';
    if (targetUser.college_id === targetCollegeId) {
      targetUser.college_id = otherActiveInstitutions[0].college_id;
      targetUser.college = otherActiveInstitutions[0].college_name || targetUser.college;
    }
    await UserSession.deleteMany({ userId: emailLower, college_id: targetCollegeId });
  } else {
    // Single-institution member (or reactivating) -> keep global account_status synchronized
    targetUser.account_status = ['invited', 'pending_verification', 'pending_approval'].includes(cleanNext)
      ? 'pending'
      : cleanNext;
    if (cleanNext === 'archived') {
      targetUser.archived_at = now;
      targetUser.archived_by = actorEmail;
    } else if (cleanNext === 'suspended') {
      targetUser.suspended_reason = String(reason || '').slice(0, 300);
    } else if (cleanNext === 'active') {
      targetUser.archived_at = null;
      targetUser.archived_by = null;
      targetUser.suspended_reason = null;
      if (targetCollegeId && targetUser.college_id !== targetCollegeId && idx >= 0 && institutions[idx].college_id) {
        // Reactivated membership stays intact without clobbering active primary if another exists
      }
    }
    if (isRestrictive) {
      await UserSession.deleteMany({ userId: emailLower });
    }
  }

  targetUser.version = (targetUser.version || 1) + 1;
  await targetUser.save();

  return {
    ok: true,
    previous_status: currentStatus,
    new_status: cleanNext,
    global_account_status: targetUser.account_status,
    multi_institution_preserved: hasOtherActiveMembership && isRestrictive,
    college_id: targetCollegeId,
  };
}

module.exports = {
  MEMBERSHIP_STATUSES,
  VALID_TRANSITIONS,
  isTransitionAllowed,
  applyMembershipTransition,
};
