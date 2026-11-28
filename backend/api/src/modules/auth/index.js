'use strict';

const AuthService = require('../../services/authService');
const totpService = require('../../services/totpService');
const sessionService = require('./sessions/session.service');
const otpService = require('./verification/otp.service');
const authPolicy = require('./policies/authPolicy');
const googleProvider = require('./oauth/google.provider');
const githubProvider = require('./oauth/github.provider');

module.exports = {
  AuthService,
  totpService,
  sessionService,
  otpService,
  authPolicy,
  googleProvider,
  githubProvider,
};
