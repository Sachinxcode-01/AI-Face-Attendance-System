'use strict';

const { authenticate } = require('../../../middleware/auth');
const { PUBLIC_SELF_REGISTER_ROLES } = require('../policies/authPolicy');

const authorizeRegistrationRequest = (req, res, next) => {
  const requestedRole = String(req.body?.role || 'student').toLowerCase();
  if (requestedRole === 'super_admin') {
    return res.status(403).json({ detail: 'Super Admin accounts cannot be created via public registration.' });
  }
  const hasInvitationCode = typeof req.body?.invitation_code === 'string' && req.body.invitation_code.trim().length >= 16;
  if (hasInvitationCode) {
    return next();
  }
  if (PUBLIC_SELF_REGISTER_ROLES.has(requestedRole)) {
    return next();
  }

  return authenticate(req, res, () => {
    const adminProvisionedRoles = ['admin', 'principal', 'management'];
    const allowedCreators = adminProvisionedRoles.includes(requestedRole)
      ? ['super_admin']
      : ['admin', 'super_admin', 'principal'];
    if (!allowedCreators.includes(req.userRole)) {
      return res.status(403).json({ detail: 'You are not allowed to create this account role.' });
    }
    return next();
  });
};

function validateLegalConsent(body) {
  if (body.terms_accepted === false || body.privacy_acknowledged === false) {
    return 'Please acknowledge the Terms of Service and Privacy Policy.';
  }
  return null;
}

module.exports = {
  PUBLIC_SELF_REGISTER_ROLES,
  authorizeRegistrationRequest,
  validateLegalConsent,
};
