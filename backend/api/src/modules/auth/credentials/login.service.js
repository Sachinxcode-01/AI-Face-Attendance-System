'use strict';

const mongoose = require('mongoose');
const User = require('../../../models/User');
const UserSession = require('../../../models/UserSession');
const AuthService = require('../../../services/authService');
const EmailService = require('../../../services/emailService');
const { trackJob } = require('../../../utils/jobTracker');
const passwordService = require('./password.service');
const loginPolicy = require('../policies/login.policy');
const sessionService = require('../sessions/session.service');

const GENERIC_AUTH_ERROR = 'Unable to sign in. Check your credentials and try again.';

async function signInWithPassword({ email, password, rememberMe = false, requestedRole = null }, req, res, logSecurityEvent) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = typeof password === 'string' ? password : '';

  if (!cleanEmail || !rawPassword) {
    return { status: 400, body: { detail: 'Email and password are required.' } };
  }

  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Authentication service unavailable.' } };
  }

  const userQuery = User.findOne({ email: cleanEmail });
  const user = typeof userQuery?.select === 'function'
    ? await userQuery
        .select(
          'email full_name role account_status college_id college institutions password ' +
          'failedLoginAttempts lockoutUntil mfa.enabled biometric_registered setup_completed ' +
          'profilePhotoUrl avatar_url email_verified'
        )
        .lean()
    : await userQuery;

  if (!user) {
    await passwordService.verifyDummy();
    return { status: 401, body: { detail: GENERIC_AUTH_ERROR } };
  }

  // Temporary lockout check (15-min window, never permanent)
  if (user.lockoutUntil && new Date(user.lockoutUntil) > new Date()) {
    const waitSec = Math.ceil((new Date(user.lockoutUntil).getTime() - Date.now()) / 1000);
    return {
      status: 423,
      body: { detail: `Account locked due to too many failed attempts. Try again in ${waitSec}s.` },
    };
  }

  const isPasswordValid = user.password
    ? await passwordService.verifyPassword(rawPassword, user.password)
    : false;

  if (!isPasswordValid) {
    const nextAttempts = (user.failedLoginAttempts || 0) + 1;
    const delay = Math.min(500 * Math.pow(2, nextAttempts - 1), 2000);
    const updateSet = { loginProgressiveDelay: delay };
    if (nextAttempts >= 5) {
      updateSet.lockoutUntil = new Date(Date.now() + 15 * 60 * 1000);
      trackJob(
        EmailService.sendSuspiciousLoginAlert(user.email, req.ip || '127.0.0.1', new Date().toISOString()).catch(console.error)
      );
    }

    await User.updateOne(
      { _id: user._id },
      { $inc: { failedLoginAttempts: 1 }, $set: updateSet }
    ).catch(() => {});

    if (logSecurityEvent) {
      await logSecurityEvent(cleanEmail, user.role, 'LOGIN_FAILED', { reason: 'Password mismatch', attempts: nextAttempts }, req);
    }

    await new Promise((resolve) => setTimeout(resolve, delay));
    return { status: 401, body: { detail: GENERIC_AUTH_ERROR } };
  }

  // Account eligibility (suspended / archived / pending)
  const eligibility = await loginPolicy.validateAccountEligibility(user);
  if (!eligibility.ok) {
    return { status: eligibility.status, body: { detail: eligibility.detail } };
  }

  // Institution membership & college active status
  const membership = await loginPolicy.validateInstitutionMembership(user);
  if (!membership.ok) {
    return { status: membership.status, body: { detail: membership.detail } };
  }

  // Authoritative role resolution
  const roleResolution = loginPolicy.resolveAuthoritativeRole(user, requestedRole);
  if (!roleResolution.ok) {
    return { status: roleResolution.status, body: { detail: roleResolution.detail } };
  }
  const authoritativeRole = roleResolution.role;

  // Reset failed attempts and transparently upgrade legacy bcrypt hashes to scrypt
  const successUpdates = {
    failedLoginAttempts: 0,
    loginProgressiveDelay: 0,
    lockoutUntil: null,
    last_login_at: new Date(),
  };
  if (passwordService.needsRehash(user.password)) {
    successUpdates.password = await passwordService.hashPassword(rawPassword);
  }
  await User.updateOne({ _id: user._id }, { $set: successUpdates }).catch(() => {});

  // Required MFA verification before creating a session
  if (user.mfa && user.mfa.enabled) {
    const mfaToken = AuthService.createAccessToken(
      {
        sub: cleanEmail,
        role: authoritativeRole,
        mfa_pending: true,
        remember_me: Boolean(rememberMe),
      },
      5
    );
    return {
      status: 200,
      body: {
        success: true,
        mfa_required: true,
        mfa_token: mfaToken,
        message: 'Additional verification is required.',
      },
    };
  }

  const userAgent = req.headers['user-agent'] || 'Unknown Device';
  const remember = Boolean(rememberMe);
  const token = AuthService.createAccessToken({ sub: cleanEmail, role: authoritativeRole });

  const [knownDevice, refreshToken] = await Promise.all([
    UserSession.exists({ userId: cleanEmail, device: userAgent }).catch(() => true),
    sessionService.registerSession(cleanEmail, token, req, remember, 'password', user.college_id || null),
  ]);

  if (!knownDevice) {
    trackJob(
      EmailService.sendNewDeviceLoginAlert(cleanEmail, userAgent, req.ip || '127.0.0.1', new Date().toISOString()).catch(console.error)
    );
  }

  if (logSecurityEvent) {
    await logSecurityEvent(cleanEmail, authoritativeRole, 'LOGIN_EVENT', { method: 'password', device: userAgent }, req);
  }

  const responseUser = { ...user, role: authoritativeRole };
  return {
    status: 200,
    body: sessionService.formatAuthResponse(responseUser, token, refreshToken, 'Login successful', req, res, remember),
  };
}

module.exports = {
  GENERIC_AUTH_ERROR,
  signInWithPassword,
};
