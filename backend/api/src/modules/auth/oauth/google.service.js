'use strict';

const mongoose = require('mongoose');
const User = require('../../../models/User');
const EmailService = require('../../../services/emailService');
const { trackJob } = require('../../../utils/jobTracker');
const loginPolicy = require('../policies/login.policy');
const { completeAuthenticatedSignIn } = require('../sessions/auth-completion.service');

function maskEmail(email) {
  const s = String(email || '');
  const parts = s.split('@');
  return parts.length === 2 ? `${parts[0][0] || '*'}***@${parts[1]}` : 'masked';
}

function logGoogleEvent(event, req, meta = {}) {
  console.log(JSON.stringify({
    event,
    provider: 'google',
    requestId: req?.id || req?.headers?.['x-request-id'] || null,
    ...meta,
    ...(meta.email ? { email: maskEmail(meta.email) } : {}),
  }));
}

async function authenticateGoogleIdentity(verified, req, res, { mode = 'api', logSecurityEvent } = {}) {
  const startedAt = Date.now();
  if (mongoose.connection.readyState !== 1) {
    return { ok: false, status: 503, errorCode: 'service_unavailable', detail: 'Authentication service unavailable.' };
  }

  const { email: verifiedEmail, name: verifiedName, picture: verifiedPicture, providerId: providerSub } = verified;
  if (!providerSub || !verifiedEmail) {
    return { ok: false, status: 401, errorCode: 'unverified_email', detail: 'Google identity could not be verified.' };
  }

  const byProviderQuery = User.findOne({
    'oauth_providers.provider': 'google',
    'oauth_providers.provider_user_id': providerSub,
  });
  let user = typeof byProviderQuery?.select === 'function'
    ? await byProviderQuery.select('email full_name role account_status college_id college department campus institutions custom_role permissions_override last_workspace_id remember_workspace_enabled avatar_url profilePhotoUrl profilePhotoPublicId mfa.enabled biometric_registered setup_completed email_verified').lean()
    : await byProviderQuery;

  if (!user) {
    const byEmailQuery = User.findOne({ email: verifiedEmail });
    const existingByEmail = typeof byEmailQuery?.select === 'function'
      ? await byEmailQuery.select('_id email role account_status college_id institutions password mfa.enabled').lean()
      : await byEmailQuery;
    if (existingByEmail) {
      if (mode === 'web') {
        const eligibility = await loginPolicy.validateAccountEligibility(existingByEmail);
        if (!eligibility.ok) {
          return { ok: false, status: eligibility.status, errorCode: 'account_inactive', detail: eligibility.detail };
        }
        const membership = await loginPolicy.validateInstitutionMembership(existingByEmail);
        if (!membership.ok) {
          return { ok: false, status: membership.status, errorCode: 'institution_inactive', detail: membership.detail };
        }
      }
      logGoogleEvent('google_oauth_link_required', req, { email: verifiedEmail });
      return {
        ok: false,
        status: 409,
        errorCode: 'account_link_required',
        code: 'ACCOUNT_LINK_REQUIRED',
        detail: 'An account with this email already exists. Sign in with your existing method and link Google from account settings.',
        ...(mode === 'web' ? {
          linkPending: {
            email: existingByEmail.email || verifiedEmail,
            hasPassword: Boolean(existingByEmail.password),
            mfaEnabled: Boolean(existingByEmail.mfa?.enabled),
            providerId: providerSub,
            avatarUrl: verifiedPicture || null,
          },
        } : {}),
      };
    }

    try {
      const created = new User({
        email: verifiedEmail,
        full_name: verifiedName || 'Google User',
        role: 'student',
        email_verified: true,
        account_status: 'active',
        biometric_registered: false,
        avatar_url: verifiedPicture || null,
        profilePhotoUrl: verifiedPicture || null,
        oauth_providers: [{
          provider: 'google',
          provider_user_id: providerSub,
          email: verifiedEmail,
          linked_at: new Date(),
        }],
      });
      await created.save();
      user = typeof created.toObject === 'function' ? created.toObject() : created;
      trackJob(EmailService.sendRegistrationSuccess(verifiedEmail, user.full_name).catch(console.error));
    } catch (err) {
      if (err && err.code === 11000) {
        logGoogleEvent('google_oauth_concurrent_conflict', req, { email: verifiedEmail });
        return {
          ok: false,
          status: 409,
          errorCode: 'account_link_required',
          code: 'ACCOUNT_LINK_REQUIRED',
          detail: 'Account creation conflict. Please retry sign in.',
        };
      }
      throw err;
    }
  } else {
    const eligibility = await loginPolicy.validateAccountEligibility(user);
    if (!eligibility.ok) {
      return { ok: false, status: eligibility.status, errorCode: 'account_inactive', detail: eligibility.detail };
    }

    const membership = await loginPolicy.validateInstitutionMembership(user);
    if (!membership.ok) {
      return { ok: false, status: membership.status, errorCode: 'institution_inactive', detail: membership.detail };
    }

    const updates = { last_login_at: new Date(), email_verified: true };
    const existingPhoto = user.profilePhotoUrl || user.avatar_url;
    const isGoogleHostedPhoto = typeof existingPhoto === 'string' && existingPhoto.includes('googleusercontent.com');
    if (verifiedPicture && !user.profilePhotoPublicId && (!existingPhoto || (isGoogleHostedPhoto && existingPhoto !== verifiedPicture))) {
      updates.avatar_url = verifiedPicture;
      updates.profilePhotoUrl = verifiedPicture;
      user = { ...user, ...updates };
    }
    await User.updateOne({ _id: user._id }, { $set: updates }).catch(() => {});
  }

  const roleResolution = loginPolicy.resolveAuthoritativeRole(user);
  if (!roleResolution.ok) {
    return { ok: false, status: roleResolution.status, errorCode: 'oauth_failed', detail: roleResolution.detail };
  }

  const completion = await completeAuthenticatedSignIn({
    user,
    authMethod: 'google',
    rememberMe: false,
    mfaVerified: false,
    message: 'Google login successful',
    req,
    res,
    logSecurityEvent,
  });

  if (completion.mfaRequired) {
    logGoogleEvent('google_oauth_mfa_required', req, { email: user.email, mode });
    return { ok: true, mfaRequired: true, mfaToken: completion.mfaToken };
  }
  if (completion.status !== 200) {
    return { ok: false, status: completion.status, errorCode: 'oauth_failed', detail: completion.body?.detail || 'Google sign-in failed.' };
  }

  logGoogleEvent('google_oauth_success', req, {
    email: user.email,
    role: completion.body?.role || null,
    mode,
    latencyMs: Date.now() - startedAt,
  });

  return {
    ok: true,
    mfaRequired: false,
    userEmail: user.email,
    accessToken: completion.accessToken,
    refreshToken: completion.refreshToken,
    body: completion.body,
  };
}

module.exports = {
  logGoogleEvent,
  authenticateGoogleIdentity,
};
