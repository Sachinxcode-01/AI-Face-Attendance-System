'use strict';

const crypto = require('crypto');
const resetPasswordService = require('./reset-password.service');

function createResetPasswordHandler(logSecurityEvent) {
  return async (req, res) => {
    try {
      const requestId =
        req.id || req.headers['x-request-id'] || crypto.randomUUID();
      const { email, otp, new_password } = req.body;

      const result = await resetPasswordService.executePasswordReset({
        email,
        otp,
        newPassword: new_password,
        req,
        res,
        requestId,
        logSecurityEvent,
      });

      return res.status(result.status).json(result.body);
    } catch (error) {
      console.error('[Auth] Password reset error:', error);
      return res.status(500).json({ detail: 'Unable to reset password.' });
    }
  };
}

module.exports = {
  createResetPasswordHandler,
};
