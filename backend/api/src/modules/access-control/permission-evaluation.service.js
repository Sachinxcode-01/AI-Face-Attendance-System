'use strict';

const { ROLES, ROLE_PERMISSIONS, normalizePermission } = require('../../shared/security/rbac');

const PLATFORM_PROTECTED_PERMISSIONS = new Set([
  'colleges:manage',
  'system:config',
  'system:health',
  'security:audit',
]);

const DEFAULT_MFA_MANDATORY_ROLES = new Set([ROLES.ADMIN, ROLES.SUPER_ADMIN]);

function isMfaMandatoryForWorkspace(role, collegeDoc = null) {
  const cleanRole = String(role || '').toLowerCase().trim();
  if (DEFAULT_MFA_MANDATORY_ROLES.has(cleanRole)) return true;
  const configured = collegeDoc?.governance_config?.mfa_required_roles;
  if (Array.isArray(configured)) {
    return configured.map((r) => String(r).toLowerCase().trim()).includes(cleanRole);
  }
  return false;
}

function evaluateEffectivePermissions({ role, user = null, membership = null, collegeDoc = null }) {
  const cleanRole = String(role || ROLES.STUDENT).toLowerCase().trim();
  const basePerms = Array.isArray(ROLE_PERMISSIONS[cleanRole]) ? ROLE_PERMISSIONS[cleanRole] : [];
  const effective = new Set(basePerms);

  const customRoleName = membership?.custom_role || (
    user && (!membership || String(user.role || '').toLowerCase() === cleanRole) ? user.custom_role : null
  );
  if (customRoleName && Array.isArray(collegeDoc?.custom_roles)) {
    const matchedRole = collegeDoc.custom_roles.find(
      (cr) => cr && cr.status !== 'archived' && String(cr.name).toLowerCase() === String(customRoleName).toLowerCase()
    );
    if (matchedRole && Array.isArray(matchedRole.permissions)) {
      for (const rawPerm of matchedRole.permissions) {
        const perm = normalizePermission(rawPerm);
        if (!perm) continue;
        if (cleanRole !== ROLES.SUPER_ADMIN && PLATFORM_PROTECTED_PERMISSIONS.has(perm)) continue;
        effective.add(perm);
      }
    }
  }

  const overrides = Array.isArray(membership?.permissions_override) && membership.permissions_override.length > 0
    ? membership.permissions_override
    : (user && (!membership || String(user.role || '').toLowerCase() === cleanRole) && Array.isArray(user.permissions_override)
      ? user.permissions_override
      : []);

  for (const rawPerm of overrides) {
    const perm = normalizePermission(rawPerm);
    if (!perm) continue;
    if (cleanRole !== ROLES.SUPER_ADMIN && PLATFORM_PROTECTED_PERMISSIONS.has(perm)) continue;
    effective.add(perm);
  }

  return Array.from(effective);
}

module.exports = {
  PLATFORM_PROTECTED_PERMISSIONS,
  DEFAULT_MFA_MANDATORY_ROLES,
  isMfaMandatoryForWorkspace,
  evaluateEffectivePermissions,
};
