'use strict';

const mongoose = require('mongoose');
const EmailService = require('../../../services/emailService');
const { trackJob } = require('../../../utils/jobTracker');
const { validatePasswordPolicy, PUBLIC_SELF_REGISTER_ROLES } = require('../policies/authPolicy');
const passwordService = require('../credentials/password.service');
const otpService = require('../verification/otp.service');
const registrationRepo = require('./registration.repository');
const { validateLegalConsent } = require('./registration.policy');
const { logRegistrationMetric, recordRegistrationAudit } = require('./registration.events');

const TERMS_VERSION = '2026-01';
const PRIVACY_VERSION = '2026-01';

async function registerAccount(payload, req) {
  const startedAt = Date.now();
  const email = String(payload.email || '').trim().toLowerCase();
  const fullName = String(payload.full_name || '').trim();
  const role = String(payload.role || '').toLowerCase();
  const password = typeof payload.password === 'string' ? payload.password : '';

  logRegistrationMetric('registration_attempt', req, { email, role });

  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Registration service unavailable.' } };
  }

  const consentError = validateLegalConsent(payload);
  if (consentError) {
    return { status: 400, body: { detail: consentError } };
  }

  const pwError = validatePasswordPolicy(password, email);
  if (pwError) {
    return { status: 400, body: { detail: pwError } };
  }

  const existingUser = await registrationRepo.findUserByEmail(email);
  if (existingUser) {
    logRegistrationMetric('registration_duplicate_conflict', req, { email });
    return { status: 400, body: { detail: 'Unable to complete registration with this email.' } };
  }

  // Validate institution if college_id was provided
  let resolvedCollege = null;
  if (payload.college_id) {
    resolvedCollege = await registrationRepo.findCollegeById(payload.college_id);
    if (!resolvedCollege || resolvedCollege.is_active === false || ['suspended', 'offboarded'].includes(resolvedCollege.lifecycle_status)) {
      logRegistrationMetric('registration_institution_rejected', req, { email, college_id: payload.college_id });
      return { status: 400, body: { detail: 'Selected institution is invalid or inactive.' } };
    }
  }

  const isPublicSelfReg = PUBLIC_SELF_REGISTER_ROLES.has(role);
  if (isPublicSelfReg && !req?.userRole && resolvedCollege?.registration_policy?.self_registration_enabled === false) {
    logRegistrationMetric('registration_self_reg_disabled', req, { email, college_id: resolvedCollege._id?.toString() || payload.college_id });
    return { status: 403, body: { detail: 'Public self-registration is disabled for this institution.' } };
  }
  const accountStatus = isPublicSelfReg ? 'pending' : 'active';
  const hashedPassword = await passwordService.hashPassword(password);

  const userDoc = {
    email,
    full_name: fullName,
    role,
    password: hashedPassword,
    email_verified: false,
    account_status: accountStatus,
    ...(resolvedCollege ? {
      college_id: resolvedCollege._id.toString(),
      college: resolvedCollege.name,
      institutions: [{
        college_id: resolvedCollege._id.toString(),
        college_name: resolvedCollege.name,
        role,
        department: payload.department || undefined,
        status: isPublicSelfReg ? 'pending' : 'active',
      }],
    } : {}),
    ...(payload.terms_accepted ? {
      legal_consent: {
        terms_version: TERMS_VERSION,
        privacy_version: PRIVACY_VERSION,
        accepted_at: new Date(),
      },
    } : {}),
  };

  let createdUser;
  try {
    createdUser = await registrationRepo.createUserRecord(userDoc);
  } catch (err) {
    if (err && err.code === 11000) {
      logRegistrationMetric('registration_duplicate_race', req, { email });
      return { status: 400, body: { detail: 'Unable to complete registration with this email.' } };
    }
    throw err;
  }

  // Initiate email verification OTP in background (purpose-bound + hashed)
  const verifyOtp = otpService.generateNumericOtp(6);
  try {
    await otpService.storeOtp(email, 'email_verification', createdUser.role, verifyOtp, 10 * 60 * 1000);
    trackJob(
      EmailService.sendOtp(email, verifyOtp, 'register')
        .then((ok) => otpService.markOtpDeliveryStatus(email, 'email_verification', ok))
        .catch((err) => {
          logRegistrationMetric('registration_verification_init_failed', req, { email, error: err?.message });
        })
    );
  } catch (otpErr) {
    logRegistrationMetric('registration_verification_init_failed', req, { email, error: otpErr?.message });
  }

  await recordRegistrationAudit(email, createdUser.role, 'USER_REGISTERED', {
    account_status: accountStatus,
    provisioned_by: req.userEmail || 'self',
  }, req);

  logRegistrationMetric('registration_success', req, {
    email,
    role: createdUser.role,
    account_status: accountStatus,
    latencyMs: Date.now() - startedAt,
  });

  return {
    status: 201,
    body: {
      success: true,
      message: 'User registered successfully',
      id: createdUser.id,
      email: createdUser.email,
      full_name: createdUser.full_name,
      role: createdUser.role,
      account_status: accountStatus,
      email_verified: false,
      data: {
        accessToken: null,
        refreshToken: null,
        user: {
          id: createdUser.id,
          name: createdUser.full_name,
          email: createdUser.email,
          role: createdUser.role,
          account_status: accountStatus,
          email_verified: false,
          introCompleted: false,
          wizardCompleted: false,
        },
      },
    },
  };
}

module.exports = {
  registerAccount,
};
