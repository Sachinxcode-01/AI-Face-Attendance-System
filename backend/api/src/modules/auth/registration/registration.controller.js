'use strict';

const registrationService = require('./registration.service');

async function register(req, res) {
  try {
    const result = await registrationService.registerAccount(req.body || {}, req);
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error('[Auth] Registration error:', error);
    return res.status(500).json({ detail: 'Unable to register account.' });
  }
}

module.exports = {
  register,
};
