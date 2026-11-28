'use strict';

    const { requirePermission, requireAnyPermission } = require('../shared/security/rbac');

module.exports = {
  requirePermission,
  requireAnyPermission,
};
