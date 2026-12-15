'use strict';

const mongoose = require('mongoose');
const User = require('../../../models/User');
const AuthService = require('../../../services/authService');
const EmailService = require('../../../services/emailService');
const { trackJob } = require('../../../utils/jobTracker');
const loginPolicy = require('../policies/login.policy');
const sessionService = require('../sessions/session.service');

function maskEmail(email) {
  const s = String(email || '');
  const parts = s.split('@');
  return parts.length === 2 ? `${parts[0][0] || '*'}***@${parts[1]}` : 'masked';
}

function logLinkedinEvent(event, req, meta = {}) {
  console.log(JSON.stringify({
    event,
    provider: 'linkedin',
    requestId: req?.id || req?.headers?.['x-request-id'] || null,
    ...meta,
    ...(meta.email ? { email: maskEmail(meta.email) } : {}),
  }));
}

async function authenticateLinkedinIdentity(li, req, res, { mode = 'api', logSecurityEvent } = {}) {
  const startedAt = Date.now();
  if (mongoose.connection.readyState !== 1) {
    return { ok: false, status: 503, errorCode: 'service_unavailable', detail: 'Authentication service unavailable.' };
  }

  const { providerId, email: verifiedEmail, name, avatarUrl } = li;
  if (!providerId || !verifiedEmail) {
    return { ok: false, status: 401, errorCode: 'unverified_email', detail: 'LinkedIn identity could not be verified.' };
  }

  const byProviderQuery = User.findOne({
    'oauth_providers.provider': 'linkedin',
    'oauth_providers.provider_user_id': providerId,
  });
  let user = typeof byProviderQuery?.select === 'function'
    ? await byProviderQuery.select('email full_name role account_status college_id institutions avatar_url profilePhotoUrl mfa.enabled biometric_registered setup_completed email_verified').lean()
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
      logLinkedinEvent('linkedin_oauth_link_required', req, { email: verifiedEmail });
      return {
        ok: false,
        status: 409,
        errorCode: 'account_link_required',
        code: 'ACCOUNT_LINK_REQUIRED',
        detail: 'An account with this email already exists. Sign in with your existing method and link LinkedIn from account settings.',
        ...(mode === 'web' ? {
          linkPending: {
            email: existingByEmail.email || verifiedEmail,
            hasPassword: Boolean(existingByEmail.password),
            mfaEnabled: Boolean(existingByEmail.mfa?.enabled),
            providerId,
            avatarUrl: avatarUrl || null,
          },
        } : {}),
      };
    }

    try {
      const created = new User({
        email: verifiedEmail,
        full_name: name || 'LinkedIn User',
        role: 'student',
        email_verified: true,
        account_status: 'active',
        biometric_registered: false,
        avatar_url: avatarUrl || null,
        profilePhotoUrl: avatarUrl || null,
        oauth_providers: [{
          provider: 'linkedin',
          provider_user_id: providerId,
          email: verifiedEmail,
          linked_at: new Date(),
        }],
      });
      await created.save();
      user = typeof created.toObject === 'function' ? created.toObject() : created;
      trackJob(EmailService.sendRegistrationSuccess(verifiedEmail, user.full_name).catch(console.error));
    } catch (err) {
      if (err && err.code === 11000) {
        logLinkedinEvent('linkedin_oauth_concurrent_conflict', req, { email: verifiedEmail });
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
    if (avatarUrl && !existingPhoto) {
      updates.avatar_url = avatarUrl;
      updates.profilePhotoUrl = avatarUrl;
      user = { ...user, ...updates };
    }
    await User.updateOne({ _id: user._id }, { $set: updates }).catch(() => {});
  }

  const roleResolution = loginPolicy.resolveAuthoritativeRole(user);
  if (!roleResolution.ok) {
    return { ok: false, status: roleResolution.status, errorCode: 'oauth_failed', detail: roleResolution.detail };
  }
  const authoritativeRole = roleResolution.role;

  if (user.mfa && user.mfa.enabled) {
    const mfaToken = AuthService.createAccessToken(
      { sub: user.email, role: authoritativeRole, mfa_pending: true },
      5
    );
    logLinkedinEvent('linkedin_oauth_mfa_required', req, { email: user.email, mode });
    return { ok: true, mfaRequired: true, mfaToken };
  }

  const accessToken = AuthService.createAccessToken({ sub: user.email, role: authoritativeRole });
  const refreshToken = await sessionService.registerSession(user.email, accessToken, req, false, 'linkedin');
  if (logSecurityEvent) {
    await logSecurityEvent(user.email, authoritativeRole, 'LOGIN_EVENT', { method: mode === 'web' ? 'linkedin_web' : 'linkedin' }, req);
  }

  logLinkedinEvent('linkedin_oauth_success', req, {
    email: user.email,
    role: authoritativeRole,
    mode,
    latencyMs: Date.now() - startedAt,
  });

  return {
    ok: true,
    mfaRequired: false,
    userEmail: user.email,
    accessToken,
    refreshToken,
    body: sessionService.formatAuthResponse({ ...user, role: authoritativeRole }, accessToken, refreshToken, 'LinkedIn login successful', req, res),
  };
}

module.exports = {
  logLinkedinEvent,
  authenticateLinkedinIdentity,
};
