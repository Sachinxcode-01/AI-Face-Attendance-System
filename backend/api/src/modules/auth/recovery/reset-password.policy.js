'use strict';

const { validatePasswordPolicy, isPrivilegedRole } = require('../policies/authPolicy');

function evaluateResetTarget(user) {
  if (!user) {
    return {
      ok: false,
      status: 404,
      reason: 'user_not_found',
      detail: 'User not found',
    };
  }

  if (user.account_status && user.account_status !== 'active') {
    return {
      ok: false,
      status: 403,
      reason: 'inactive_account',
      detail: 'Account is inactive or suspended.',
    };
  }

  return {
    ok: true,
    role: user.role,
    privileged: isPrivilegedRole(user.role),
  };
}

function validateResetPassword(newPassword, email) {
  return validatePasswordPolicy(newPassword, email);
}

module.exports = {
  evaluateResetTarget,
  validateResetPassword,
};
