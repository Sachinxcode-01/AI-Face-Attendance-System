'use strict';

const AuthService = require('../../services/authService');
const totpService = require('../../services/totpService');
const passwordService = require('./credentials/password.service');
const loginService = require('./credentials/login.service');
const loginPolicy = require('./policies/login.policy');
const sessionService = require('./sessions/session.service');
const otpService = require('./verification/otp.service');
const authPolicy = require('./policies/authPolicy');
const googleProvider = require('./oauth/google.provider');
const githubProvider = require('./oauth/github.provider');

module.exports = {
  AuthService,
  totpService,
  passwordService,
  loginService,
  loginPolicy,
  sessionService,
  otpService,
  authPolicy,
  googleProvider,
  githubProvider,
};
