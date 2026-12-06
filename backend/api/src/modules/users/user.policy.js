'use strict';

const User = require('../../models/User');
const { ROLE_HIERARCHY, PERMISSIONS, ROLE_PERMISSIONS } = require('../../shared/security/rbac');

const INSTITUTIONAL_USER_ROLES = ['student', 'teacher', 'parent', 'staff', 'hod', 'principal', 'management', 'admin'];

const PROFILE_EDITABLE_STRING_FIELDS = [
  'full_name', 'phone', 'dob', 'gender', 'address',
  'department', 'course', 'section', 'academic_year',
  'student_id', 'usn', 'roll_number', 'employee_id',
  'designation', 'specialization', 'qualification', 'experience',
  'campus', 'profilePhotoUrl', 'avatar_url',
];

const HIGH_RISK_PROFILE_FIELDS = [
  'email', 'role', 'password', 'mfa', 'institutions',
  'college_id', 'college', 'account_status', 'permissions_override',
  'custom_role', 'email_verified', 'deleted', 'lockoutUntil',
];

const PLATFORM_PROTECTED_PERMISSIONS = new Set([
  PERMISSIONS.COLLEGES_MANAGE,
  PERMISSIONS.SYSTEM_CONFIG,
]);

function isEmailValid(email) {
  return typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function resolveMembershipStatusForTenant(user, tenant) {
  const institutions = Array.isArray(user.institutions) ? user.institutions : [];
  if (tenant?.collegeId && institutions.length > 0) {
    const match = institutions.find((m) => m.college_id === tenant.collegeId);
    if (match) return match.status || 'active';
  }
  return user.account_status || 'active';
}

function formatDirectoryUser(user, tenant = null, invitationMap = null) {
  const emailLower = String(user.email || '').toLowerCase();
  const invStatus = invitationMap && invitationMap.get(emailLower)
    ? invitationMap.get(emailLower)
    : (user.setup_completed ? 'accepted' : (user.invited_at ? 'pending' : 'not_invited'));
  const membershipStatus = resolveMembershipStatusForTenant(user, tenant);
  return {
    id: user._id ? user._id.toString() : user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    custom_role: user.custom_role || null,
    department: user.department || null,
    semester: user.semester || null,
    section: user.section || null,
    course: user.course || null,
    academic_year: user.academic_year || null,
    campus: user.campus || 'Main Campus',
    department_scope: user.department_scope || null,
    campus_scope: user.campus_scope || null,
    college: user.college || null,
    college_id: user.college_id || null,
    student_id: user.student_id || user.usn || user.roll_number || null,
    usn: user.usn || null,
    roll_number: user.roll_number || null,
    employee_id: user.employee_id || null,
    designation: user.designation || null,
    phone: user.phone || null,
    profilePhotoUrl: user.profilePhotoUrl || user.avatar_url || null,
    account_status: user.account_status || 'active',
    membership_status: membershipStatus,
    email_verified: Boolean(user.email_verified),
    invitation_status: invStatus,
    mfa_enabled: Boolean(user.mfa?.enabled),
    biometric_registered: Boolean(user.biometric_registered),
    assigned_subjects: user.assigned_subjects || [],
    assigned_sections: user.assigned_sections || [],
    permissions_override: user.permissions_override || [],
    admission_date: user.admission_date || null,
    invited_at: user.invited_at || null,
    last_login_at: user.last_login_at || null,
    version: user.version || 1,
    created_at: user.created_at,
  };
}

function assertHierarchyAllowed(callerRole, targetRole, allowEqualForSuperAdmin = true) {
  const cleanCaller = String(callerRole || '').toLowerCase();
  const cleanTarget = String(targetRole || '').toLowerCase();
  if (allowEqualForSuperAdmin && cleanCaller === 'super_admin') return { ok: true };
  const callerRank = ROLE_HIERARCHY[cleanCaller] || 0;
  const targetRank = ROLE_HIERARCHY[cleanTarget] || 0;
  if (callerRank <= targetRank) {
    return { ok: false, detail: 'Forbidden: Cannot modify or provision an equal or higher authority account.' };
  }
  return { ok: true };
}

async function assertNoIdentifierConflicts({ collegeId, collegeName, studentId, usn, employeeId, excludeUserId = null }) {
  const scopeFilter = collegeId
    ? { college_id: collegeId }
    : (collegeName ? { college: collegeName } : {});
  const exclude = excludeUserId ? { _id: { $ne: excludeUserId } } : {};

  const sid = String(studentId || usn || '').trim();
  if (sid) {
    const dupStudent = await User.findOne({
      ...scopeFilter,
      ...exclude,
      $or: [{ student_id: sid }, { usn: sid }],
    }, 'email full_name').lean();
    if (dupStudent) {
      return `Institutional identifier "${sid}" is already assigned to ${dupStudent.email}.`;
    }
  }

  const eid = String(employeeId || '').trim();
  if (eid) {
    const dupEmp = await User.findOne({
      ...scopeFilter,
      ...exclude,
      employee_id: eid,
    }, 'email full_name').lean();
    if (dupEmp) {
      return `Employee identifier "${eid}" is already assigned to ${dupEmp.email}.`;
    }
  }

  return null;
}

module.exports = {
  INSTITUTIONAL_USER_ROLES,
  PROFILE_EDITABLE_STRING_FIELDS,
  HIGH_RISK_PROFILE_FIELDS,
  PLATFORM_PROTECTED_PERMISSIONS,
  ROLE_HIERARCHY,
  ROLE_PERMISSIONS,
  isEmailValid,
  resolveMembershipStatusForTenant,
  formatDirectoryUser,
  assertHierarchyAllowed,
  assertNoIdentifierConflicts,
};
