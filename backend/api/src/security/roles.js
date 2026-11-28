'use strict';

// Compatibility adapter: authoritative role definitions live in shared/security/rbac.js
const { ROLES, ROLE_HIERARCHY } = require('../shared/security/rbac');

module.exports = {
  ROLES,
  ROLE_HIERARCHY,
};
