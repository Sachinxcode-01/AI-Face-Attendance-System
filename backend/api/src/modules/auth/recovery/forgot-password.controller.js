const crypto = require('crypto');
const forgotPasswordService = require('./forgot-password.service');

async function handleForgotPassword(req, res) {
  try {
    const requestId =
      req.id || req.headers['x-request-id'] || crypto.randomUUID();

    const result = await forgotPasswordService.requestPasswordReset({
      email: req.body.email,
      requestId,
    });

    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('[Auth] Password reset request error:', error);
    return res
      .status(500)
      .json({ detail: 'Unable to process password reset request.' });
  }
}

module.exports = {
  handleForgotPassword,
};
