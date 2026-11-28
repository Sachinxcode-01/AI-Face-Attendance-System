'use strict';

  const rbac = require('../shared/security/rbac');

module.exports = {
  ROLE_PERMISSIONS_MATRIX: rbac.ROLE_PERMISSIONS,
  hasPermission: rbac.hasPermission,
  hasAnyPermission: rbac.hasAnyPermission,
  hasAllPermissions: rbac.hasAllPermissions,
};
