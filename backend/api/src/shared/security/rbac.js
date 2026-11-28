'use strict';

const configRbac = require('../../config/rbac');
const securityRbac = require('../../security/rbac');

/**
 * Unified RBAC facade bridging config/rbac.js (colon notation) and security/rbac.js (dot notation).
 */
function hasPermission(role, permission) {
  if (!role || !permission) return false;
  return configRbac.hasPermission(role, permission) || securityRbac.hasPermission(role, permission);
}

function hasAnyPermission(role, permissions = []) {
  if (!role || !Array.isArray(permissions)) return false;
  return permissions.some((p) => hasPermission(role, p));
}

function hasAllPermissions(role, permissions = []) {
  if (!role || !Array.isArray(permissions)) return false;
  return permissions.every((p) => hasPermission(role, p));
}

module.exports = {
  ROLES: configRbac.ROLES,
  ROLE_HIERARCHY: configRbac.ROLE_HIERARCHY,
  PERMISSIONS: configRbac.PERMISSIONS,
  ROLE_PERMISSIONS: configRbac.ROLE_PERMISSIONS,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
};
