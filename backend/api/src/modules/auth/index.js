'use strict';

const AuthService = require('../../services/authService');
const totpService = require('../../services/totpService');
const passwordService = require('./credentials/password.service');
const loginService = require('./credentials/login.service');
const loginPolicy = require('./policies/login.policy');
const registrationController = require('./registration/registration.controller');
const registrationService = require('./registration/registration.service');
const registrationPolicy = require('./registration/registration.policy');
const { registerSchema } = require('./registration/registration.schema');
const sessionService = require('./sessions/session.service');
const authCompletionService = require('./sessions/auth-completion.service');
const otpService = require('./verification/otp.service');
const authPolicy = require('./policies/authPolicy');
const googleProvider = require('./oauth/google.provider');
const googleService = require('./oauth/google.service');
const googleController = require('./oauth/google.controller');
const oauthState = require('./oauth/oauth-state.service');
const oauthLinkService = require('./oauth/oauth-link.service');
const githubProvider = require('./oauth/github.provider');
const githubService = require('./oauth/github.service');
const githubController = require('./oauth/github.controller');
const linkedinProvider = require('./oauth/linkedin.provider');
const linkedinService = require('./oauth/linkedin.service');
const linkedinController = require('./oauth/linkedin.controller');
const forgotPasswordController = require('./recovery/forgot-password.controller');
const forgotPasswordService = require('./recovery/forgot-password.service');
const { forgotPasswordSchema } = require('./recovery/recovery.schema');
const resetPasswordController = require('./recovery/reset-password.controller');
const resetPasswordService = require('./recovery/reset-password.service');
const { resetPasswordSchema } = require('./recovery/reset-password.schema');
const verificationController = require('./verification/verification.controller');
const verificationService = require('./verification/verification.service');
const { verificationSendSchema, verificationVerifySchema } = require('./verification/verification.schema');

module.exports = {
  AuthService,
  totpService,
  passwordService,
  loginService,
  loginPolicy,
  registrationController,
  registrationService,
  registrationPolicy,
  registerSchema,
  sessionService,
  authCompletionService,
  otpService,
  authPolicy,
  googleProvider,
  googleService,
  googleController,
  oauthState,
  oauthLinkService,
  githubProvider,
  githubService,
  githubController,
  linkedinProvider,
  linkedinService,
  linkedinController,
  forgotPasswordController,
  forgotPasswordService,
  forgotPasswordSchema,
  resetPasswordController,
  resetPasswordService,
  resetPasswordSchema,
  verificationController,
  verificationService,
  verificationSendSchema,
  verificationVerifySchema,
};
