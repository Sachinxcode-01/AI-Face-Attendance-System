'use strict';

const mongoose = require('mongoose');
const College = require('../../../models/College');

const AUTHORIZED_ROLES = new Set([
  'student',
  'teacher',
  'admin',
  'parent',
  'super_admin',
  'hod',
  'principal',
  'management',
  'staff',
]);

async function validateAccountEligibility(user) {
  if (user.account_status && user.account_status !== 'active') {
    return {
      ok: false,
      status: 403,
      detail: 'Your account is inactive or suspended. Contact your administrator.',
    };
  }
  return { ok: true };
}

async function validateInstitutionMembership(user) {
  const role = String(user.role || '').toLowerCase();
  if (role === 'super_admin') {
    return { ok: true };
  }

  const institutions = Array.isArray(user.institutions) ? user.institutions : [];
  if (user.college_id && institutions.length > 0) {
    const primaryMembership = institutions.find((inst) => inst.college_id === user.college_id);
    if (primaryMembership && primaryMembership.status && primaryMembership.status !== 'active') {
      return {
        ok: false,
        status: 403,
        detail: `Your institutional membership is currently ${primaryMembership.status}. Contact your administrator.`,
      };
    }
  }

  if (user.college_id && mongoose.Types.ObjectId.isValid(user.college_id)) {
    const collegeQuery = College.findById(user.college_id);
    const college = typeof collegeQuery?.select === 'function'
      ? await collegeQuery.select('is_active lifecycle_status').lean()
      : await collegeQuery;
    if (college && (college.is_active === false || college.lifecycle_status === 'suspended' || college.lifecycle_status === 'offboarded')) {
      return {
        ok: false,
        status: 403,
        detail: 'Your institution is currently suspended or inactive. Contact your administrator.',
      };
    }
  }

  return { ok: true };
}

function resolveAuthoritativeRole(user, requestedRole = null) {
  const userRole = String(user.role || '').toLowerCase();
  if (!AUTHORIZED_ROLES.has(userRole)) {
    return {
      ok: false,
      status: 403,
      detail: 'Account role is not authorized for sign in.',
    };
  }

  if (requestedRole) {
    const cleanRequested = String(requestedRole).trim().toLowerCase();
    const activeMembershipRoles = (user.institutions || [])
      .filter((inst) => inst.status === 'active' && inst.role)
      .map((inst) => String(inst.role).toLowerCase());
    if (cleanRequested !== userRole && !activeMembershipRoles.includes(cleanRequested)) {
      return {
        ok: false,
        status: 403,
        detail: 'Requested role is not authorized for this account.',
      };
    }
    return { ok: true, role: cleanRequested };
  }

  return { ok: true, role: userRole };
}

module.exports = {
  AUTHORIZED_ROLES,
  validateAccountEligibility,
  validateInstitutionMembership,
  resolveAuthoritativeRole,
};
