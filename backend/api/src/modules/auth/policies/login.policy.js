'use strict';

const mongoose = require('mongoose');
const College = require('../../../models/College');
const { resolveUserWorkspaces } = require('../../access-control');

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
    const status = String(user.account_status).toLowerCase();
    const accountState = status === 'pending' && !user.email_verified
      ? 'email_verification_required'
      : (status === 'suspended' ? 'account_suspended' : 'account_restricted');
    return {
      ok: false,
      status: 403,
      accountState,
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

  const resolved = await resolveUserWorkspaces(user);
  if (resolved.workspaces.length > 0) {
    return { ok: true, resolved };
  }

  if (resolved.ineligibleMemberships.length > 0) {
    const first = resolved.ineligibleMemberships[0];
    if (first.status === 'institution_suspended') {
      return {
        ok: false,
        status: 403,
        accountState: 'institution_suspended',
        detail: 'Your institution is currently suspended or inactive. Contact your administrator.',
      };
    }
    return {
      ok: false,
      status: 403,
      accountState: resolved.accountState,
      detail: `Your institutional membership is currently ${first.status}. Contact your administrator.`,
    };
  }

  return { ok: true, resolved };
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
    const activeMembershipRoles = [];
    for (const inst of (user.institutions || [])) {
      if (inst.status !== 'active') continue;
      if (inst.role) activeMembershipRoles.push(String(inst.role).toLowerCase());
      if (Array.isArray(inst.roles)) {
        for (const r of inst.roles) activeMembershipRoles.push(String(r).toLowerCase());
      }
    }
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
