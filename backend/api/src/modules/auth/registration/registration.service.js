'use strict';

const mongoose = require('mongoose');
const crypto = require('crypto');
const Invitation = require('../../../models/Invitation');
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
  const rawInviteCode = typeof payload.invitation_code === 'string' ? payload.invitation_code.trim() : '';
  let role = String(payload.role || 'student').toLowerCase();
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

  // Optional single-use invitation code redemption during unified registration
  let consumedInvite = null;
  if (rawInviteCode) {
    if (rawInviteCode.length < 16) {
      return { status: 400, body: { detail: 'Invalid invitation code.' } };
    }
    const tokenHash = crypto.createHash('sha256').update(rawInviteCode).digest('hex');
    consumedInvite = await Invitation.findOneAndUpdate(
      { token_hash: tokenHash, email, status: 'pending', expires_at: { $gt: new Date() } },
      { $set: { status: 'accepted', accepted_at: new Date() } },
      { new: true }
    );
    if (!consumedInvite) {
      return { status: 400, body: { detail: 'Invalid, expired, or email-mismatched invitation code.' } };
    }
    role = String(consumedInvite.role).toLowerCase();
  }

  // Validate institution if college_id was provided (or bound by invitation)
  const targetCollegeId = consumedInvite?.college_id || payload.college_id || null;
  let resolvedCollege = null;
  if (targetCollegeId) {
    resolvedCollege = await registrationRepo.findCollegeById(targetCollegeId);
    if (!consumedInvite && (!resolvedCollege || resolvedCollege.is_active === false || ['suspended', 'offboarded'].includes(resolvedCollege.lifecycle_status))) {
      logRegistrationMetric('registration_institution_rejected', req, { email, college_id: targetCollegeId });
      return { status: 400, body: { detail: 'Selected institution is invalid or inactive.' } };
    }
  }

  const isPublicSelfReg = !consumedInvite && PUBLIC_SELF_REGISTER_ROLES.has(role);
  if (isPublicSelfReg && !req?.userRole && resolvedCollege?.registration_policy?.self_registration_enabled === false) {
    logRegistrationMetric('registration_self_reg_disabled', req, { email, college_id: resolvedCollege._id?.toString() || targetCollegeId });
    return { status: 403, body: { detail: 'Public self-registration is disabled for this institution.' } };
  }
  const accountStatus = isPublicSelfReg ? 'pending' : 'active';
  const hashedPassword = await passwordService.hashPassword(password);

  const instCollegeId = resolvedCollege?._id?.toString() || consumedInvite?.college_id || null;
  const instCollegeName = resolvedCollege?.name || consumedInvite?.college_name || null;

  const userDoc = {
    email,
    full_name: fullName,
    role,
    password: hashedPassword,
    email_verified: Boolean(consumedInvite),
    account_status: accountStatus,
    role_provisioned: Boolean(consumedInvite || instCollegeId),
    ...(instCollegeId ? {
      college_id: instCollegeId,
      college: instCollegeName,
      department: consumedInvite?.department || payload.department || undefined,
      institutions: [{
        college_id: instCollegeId,
        college_name: instCollegeName,
        role,
        roles: [role],
        department: consumedInvite?.department || payload.department || undefined,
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
    if (consumedInvite) {
      await Invitation.updateOne({ _id: consumedInvite._id }, { $set: { status: 'pending', accepted_at: null } }).catch(() => {});
    }
    if (err && err.code === 11000) {
      logRegistrationMetric('registration_duplicate_race', req, { email });
      return { status: 400, body: { detail: 'Unable to complete registration with this email.' } };
    }
    throw err;
  }

  // Initiate email verification OTP in background when not already verified by invitation
  if (!consumedInvite) {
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
      email_verified: Boolean(consumedInvite),
      data: {
        accessToken: null,
        refreshToken: null,
        user: {
          id: createdUser.id,
          name: createdUser.full_name,
          email: createdUser.email,
          role: createdUser.role,
          account_status: accountStatus,
          email_verified: Boolean(consumedInvite),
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
