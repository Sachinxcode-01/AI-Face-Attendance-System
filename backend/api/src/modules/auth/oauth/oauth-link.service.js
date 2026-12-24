'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../../../models/User');
const UserSession = require('../../../models/UserSession');
const AuthService = require('../../../services/authService');
const TotpService = require('../../../services/totpService');
const loginPolicy = require('../policies/login.policy');
const sessionService = require('../sessions/session.service');
const { completeAuthenticatedSignIn } = require('../sessions/auth-completion.service');
const { resolveUserWorkspaces, sanitizeWorkspaceForClient } = require('../../access-control');
const otpService = require('../verification/otp.service');

const ALLOWED_PROVIDERS = new Set(['google', 'github', 'linkedin']);
const PROVIDER_LABELS = {
  google: 'Google',
  github: 'GitHub',
  linkedin: 'LinkedIn',
};

function isSupportedProvider(provider) {
  return ALLOWED_PROVIDERS.has(String(provider || '').toLowerCase());
}

function sanitizeReturnTo(raw) {
  if (typeof raw !== 'string') return '/';
  const clean = raw.replace(/[\r\n\0]/g, '').trim();
  if (!clean.startsWith('/') || clean.startsWith('//') || clean.startsWith('/\\')) {
    return '/';
  }
  return clean.slice(0, 256);
}

function createOAuthHandoffToken({ email, accessToken }) {
  const tokenHash = crypto.createHash('sha256').update(accessToken).digest('hex');
  return AuthService.createAccessToken(
    { purpose: 'oauth_handoff', sub: String(email).toLowerCase(), th: tokenHash },
    2
  );
}

function createPendingLinkToken({ provider, providerId, email, avatarUrl, user }) {
  return AuthService.createAccessToken(
    {
      purpose: 'oauth_link',
      provider,
      provider_user_id: String(providerId),
      email: String(email).toLowerCase(),
      avatar_url: avatarUrl || null,
      has_password: Boolean(user?.password),
      mfa_enabled: Boolean(user?.mfa?.enabled),
    },
    10
  );
}

function createLinkIntentToken({ user, provider, returnTo, portalOrigin }) {
  return AuthService.createAccessToken(
    {
      purpose: 'provider_link_intent',
      sub: String(user.email).toLowerCase(),
      uid: String(user._id),
      provider,
      return_to: sanitizeReturnTo(returnTo),
      portal_origin: portalOrigin,
    },
    5
  );
}

function verifyLinkIntentToken(rawToken, expectedProvider) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const payload = AuthService.decodeToken(rawToken);
  if (
    !payload ||
    payload.purpose !== 'provider_link_intent' ||
    payload.provider !== expectedProvider ||
    !payload.sub ||
    !payload.uid
  ) {
    return null;
  }
  return payload;
}

const MOBILE_OAUTH_BASE = 'smartface://auth';

function isMobileClient(client) {
  return String(client || '').toLowerCase() === 'mobile';
}

function buildClientSuccessRedirect({ client, portalOrigin, accessToken, email, provider }) {
  const handoff = createOAuthHandoffToken({ email, accessToken });
  if (isMobileClient(client)) {
    return `${MOBILE_OAUTH_BASE}/oauth/callback?provider=${encodeURIComponent(provider)}#handoff=${encodeURIComponent(handoff)}`;
  }
  return `${portalOrigin}/auth/oauth/callback?provider=${encodeURIComponent(provider)}#handoff=${encodeURIComponent(handoff)}`;
}

function buildClientErrorRedirect({ client, portalOrigin, errorCode, provider }) {
  const safeErr = encodeURIComponent(errorCode || 'oauth_failed');
  const safeProvider = encodeURIComponent(provider || '');
  if (isMobileClient(client)) {
    return `${MOBILE_OAUTH_BASE}/oauth/callback?error=${safeErr}&provider=${safeProvider}`;
  }
  return `${portalOrigin}/auth/auth-error?error=${safeErr}&provider=${safeProvider}`;
}

function buildClientMfaRedirect({ client, portalOrigin, mfaToken }) {
  if (isMobileClient(client)) {
    return `${MOBILE_OAUTH_BASE}/mfa#token=${encodeURIComponent(mfaToken)}`;
  }
  return `${portalOrigin}/auth/mfa?token=${encodeURIComponent(mfaToken)}`;
}

function buildClientLinkRequiredRedirect({ client, portalOrigin, provider, linkPending }) {
  const token = createPendingLinkToken({
    provider,
    providerId: linkPending.providerId,
    email: linkPending.email,
    avatarUrl: linkPending.avatarUrl,
    user: {
      password: linkPending.hasPassword ? 'set' : null,
      mfa: { enabled: Boolean(linkPending.mfaEnabled) },
    },
  });
  if (isMobileClient(client)) {
    return `${MOBILE_OAUTH_BASE}/link-account?provider=${encodeURIComponent(provider)}#token=${encodeURIComponent(token)}`;
  }
  return `${portalOrigin}/auth/link-account#token=${encodeURIComponent(token)}`;
}

function buildWebSuccessRedirect({ portalOrigin, accessToken, email, provider }) {
  return buildClientSuccessRedirect({ client: 'web', portalOrigin, accessToken, email, provider });
}

function buildWebLinkRequiredRedirect({ portalOrigin, provider, linkPending }) {
  return buildClientLinkRequiredRedirect({ client: 'web', portalOrigin, provider, linkPending });
}

async function verifyMfaFactor(user, mfaCode, { allowRecovery = false } = {}) {
  if (!mfaCode || typeof mfaCode !== 'string' || !user?.mfa?.totp_secret_encrypted) {
    return false;
  }
  const cleanCode = mfaCode.trim();
  const secret = TotpService.decryptSecret(user.mfa.totp_secret_encrypted);
  if (TotpService.verifyTotp(secret, cleanCode)) {
    return true;
  }
  if (!allowRecovery) return false;
  const codeHash = TotpService.hashRecoveryCode(cleanCode);
  const consumed = await User.findOneAndUpdate(
    { _id: user._id, 'mfa.recovery_code_hashes': codeHash },
    { $pull: { 'mfa.recovery_code_hashes': codeHash } }
  );
  return Boolean(consumed);
}

async function reauthenticateForLink(user, { current_password, mfa_code, otp_code } = {}) {
  if (user.mfa?.enabled) {
    return verifyMfaFactor(user, mfa_code, { allowRecovery: false });
  }
  if (current_password && user.password) {
    return AuthService.verifyPassword(current_password, user.password);
  }
  if (otp_code && !user.password) {
    const otpCheck = await otpService.verifyAndConsumeOtp(user.email, 'login', String(otp_code).trim(), {
      maxAttempts: 5,
    });
    return otpCheck.ok;
  }
  return false;
}

async function linkProviderToUser({ user, provider, providerId, providerEmail, avatarUrl, markLogin = false }) {
  const cleanProviderId = String(providerId);
  const existingOwner = await User.findOne({
    'oauth_providers.provider': provider,
    'oauth_providers.provider_user_id': cleanProviderId,
    _id: { $ne: user._id },
  });
  if (existingOwner) {
    return {
      ok: false,
      status: 409,
      errorCode: 'provider_already_linked',
      detail: 'This external account is already linked to another user.',
    };
  }

  const alreadyLinked = (user.oauth_providers || []).some(
    (p) => p.provider === provider && p.provider_user_id === cleanProviderId
  );
  const update = {};
  if (!alreadyLinked) {
    update.$push = {
      oauth_providers: {
        provider,
        provider_user_id: cleanProviderId,
        email: providerEmail,
        linked_at: new Date(),
      },
    };
  }
  const setFields = {};
  if (markLogin) {
    setFields.email_verified = true;
    setFields.last_login_at = new Date();
  }
  if (avatarUrl && !user.profilePhotoUrl && !user.avatar_url) {
    setFields.avatar_url = avatarUrl;
    setFields.profilePhotoUrl = avatarUrl;
  }
  if (Object.keys(setFields).length > 0) {
    update.$set = setFields;
  }
  if (Object.keys(update).length > 0) {
    await User.updateOne({ _id: user._id }, update);
  }

  return { ok: true, alreadyLinked };
}

async function exchangeOAuthHandoff({ handoffToken, req, res }) {
  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Authentication service unavailable.' } };
  }
  const payload = AuthService.decodeToken(handoffToken);
  if (!payload || payload.purpose !== 'oauth_handoff' || !payload.sub || !payload.th) {
    return { status: 401, body: { detail: 'Invalid or expired OAuth sign-in token.' } };
  }

  const email = String(payload.sub).toLowerCase();
  const claimedSession = await UserSession.findOneAndUpdate(
    {
      tokenHash: payload.th,
      userId: email,
      handoff_used: { $ne: true },
      expiry: { $gt: new Date() },
    },
    { $set: { handoff_used: true, lastActive: new Date() } },
    { new: true }
  );
  if (!claimedSession) {
    return { status: 401, body: { detail: 'OAuth session expired or already claimed. Please sign in again.' } };
  }

  const userQuery = User.findOne({ email });
  const user = typeof userQuery?.select === 'function'
    ? await userQuery.select('email full_name role account_status college_id college department campus institutions custom_role permissions_override last_workspace_id remember_workspace_enabled avatar_url profilePhotoUrl mfa.enabled biometric_registered setup_completed email_verified').lean()
    : await userQuery;
  if (!user) {
    return { status: 404, body: { detail: 'User not found.' } };
  }

  const eligibility = await loginPolicy.validateAccountEligibility(user);
  if (!eligibility.ok) {
    return { status: eligibility.status, body: { detail: eligibility.detail } };
  }
  const membership = await loginPolicy.validateInstitutionMembership(user);
  if (!membership.ok) {
    return { status: membership.status, body: { detail: membership.detail } };
  }
  const roleResolution = loginPolicy.resolveAuthoritativeRole(user);
  if (!roleResolution.ok) {
    return { status: roleResolution.status, body: { detail: roleResolution.detail } };
  }

  const resolved = await resolveUserWorkspaces(user);
  const sanitizedWorkspaces = resolved.workspaces.map(sanitizeWorkspaceForClient);
  const workspacePending = Boolean(claimedSession.workspace_pending) || resolved.workspaces.length === 0 || (resolved.workspaces.length > 1 && !claimedSession.workspace_id);
  const selectedWorkspace = !workspacePending
    ? (resolved.workspaces.find((w) => w.id === claimedSession.workspace_id) || resolved.workspaces[0] || null)
    : null;

  const newAccessToken = AuthService.createAccessToken({
    sub: user.email,
    role: selectedWorkspace ? selectedWorkspace.role : undefined,
    college_id: selectedWorkspace ? (selectedWorkspace.institution?.id || null) : undefined,
    workspace_id: selectedWorkspace ? selectedWorkspace.id : undefined,
    workspace_pending: workspacePending || undefined,
    mfa_verified: Boolean(claimedSession.mfa_verified),
  });
  const newRefreshToken = crypto.randomBytes(32).toString('hex');
  claimedSession.tokenHash = crypto.createHash('sha256').update(newAccessToken).digest('hex');
  claimedSession.refreshTokenHash = crypto.createHash('sha256').update(newRefreshToken).digest('hex');
  claimedSession.workspace_pending = workspacePending;
  claimedSession.workspace_id = selectedWorkspace ? selectedWorkspace.id : undefined;
  claimedSession.active_role = selectedWorkspace ? selectedWorkspace.role : undefined;
  claimedSession.college_id = selectedWorkspace ? (selectedWorkspace.institution?.id || undefined) : undefined;
  claimedSession.lastActive = new Date();
  if (typeof claimedSession.save === 'function') {
    await claimedSession.save();
  }

  const methodLabel = PROVIDER_LABELS[claimedSession.auth_method] || 'SSO';
  const responseUser = selectedWorkspace
    ? { ...user, role: selectedWorkspace.role, college_id: selectedWorkspace.institution?.id || null }
    : user;

  return {
    status: 200,
    body: sessionService.formatAuthResponse(
      responseUser,
      newAccessToken,
      newRefreshToken,
      `${methodLabel} login successful`,
      req,
      res,
      false,
      {
        activeWorkspace: selectedWorkspace ? sanitizeWorkspaceForClient(selectedWorkspace) : null,
        workspaces: sanitizedWorkspaces,
        requiresWorkspaceSelection: resolved.workspaces.length > 1 && workspacePending,
        workspacePending,
        accountState: resolved.accountState,
        lastWorkspaceId: resolved.lastWorkspaceId,
      }
    ),
  };
}

async function completeLinkAndSignIn({ link_token, current_password, otp_code, mfa_code, req, res, logSecurityEvent }) {
  if (mongoose.connection.readyState !== 1) {
    return { status: 503, body: { detail: 'Authentication service unavailable.' } };
  }

  const payload = AuthService.decodeToken(link_token);
  if (
    !payload ||
    payload.purpose !== 'oauth_link' ||
    !isSupportedProvider(payload.provider) ||
    !payload.provider_user_id ||
    !payload.email
  ) {
    return { status: 401, body: { detail: 'Your sign-in link session has expired. Please start again.' } };
  }

  const provider = String(payload.provider).toLowerCase();
  const email = String(payload.email).toLowerCase();
  const user = await User.findOne({ email });
  if (!user) {
    return { status: 404, body: { detail: 'Account not found.' } };
  }

  const eligibility = await loginPolicy.validateAccountEligibility(user);
  if (!eligibility.ok) {
    return { status: eligibility.status, body: { detail: eligibility.detail } };
  }
  const membership = await loginPolicy.validateInstitutionMembership(user);
  if (!membership.ok) {
    return { status: membership.status, body: { detail: membership.detail } };
  }

  let primaryVerified = false;
  if (current_password) {
    if (!user.password) {
      return { status: 400, body: { detail: 'This account does not have a password. Verify with an email code instead.' } };
    }
    primaryVerified = await AuthService.verifyPassword(current_password, user.password);
    if (!primaryVerified) {
      if (logSecurityEvent) {
        await logSecurityEvent(email, user.role, 'LOGIN_FAILED', { reason: 'oauth_link_bad_password', provider }, req);
      }
      return { status: 401, body: { detail: 'Incorrect password. Please try again.' } };
    }
  } else if (otp_code) {
    const otpResult = await otpService.verifyAndConsumeOtp(email, 'login', String(otp_code).trim(), {
      maxAttempts: 5,
    });
    if (!otpResult.ok) {
      if (logSecurityEvent) {
        await logSecurityEvent(email, user.role, 'LOGIN_FAILED', { reason: `oauth_link_otp_${otpResult.reason}`, provider }, req);
      }
      return { status: otpResult.status, body: { detail: otpResult.detail } };
    }
    primaryVerified = true;
  } else {
    return { status: 400, body: { detail: 'Please verify ownership with your password or an email verification code.' } };
  }

  if (user.mfa?.enabled) {
    const mfaOk = await verifyMfaFactor(user, mfa_code, { allowRecovery: true });
    if (!mfaOk) {
      if (logSecurityEvent) {
        await logSecurityEvent(email, user.role, 'MFA_CHALLENGE_FAILED', { reason: 'oauth_link', provider }, req);
      }
      return { status: 401, body: { detail: 'Valid 6-digit 2FA or recovery code is required.' } };
    }
  }

  const linkRes = await linkProviderToUser({
    user,
    provider,
    providerId: payload.provider_user_id,
    providerEmail: email,
    avatarUrl: payload.avatar_url || null,
    markLogin: true,
  });
  if (!linkRes.ok) {
    return { status: linkRes.status, body: { detail: linkRes.detail } };
  }

  const roleResolution = loginPolicy.resolveAuthoritativeRole(user);
  if (!roleResolution.ok) {
    return { status: roleResolution.status, body: { detail: roleResolution.detail } };
  }

  const userObj = typeof user.toObject === 'function' ? user.toObject() : { ...user };
  if (payload.avatar_url && !userObj.profilePhotoUrl && !userObj.avatar_url) {
    userObj.avatar_url = payload.avatar_url;
    userObj.profilePhotoUrl = payload.avatar_url;
  }

  if (logSecurityEvent) {
    await logSecurityEvent(user.email, roleResolution.role, 'PROVIDER_LINKED', { provider, flow: 'web_signin' }, req);
  }

  const completion = await completeAuthenticatedSignIn({
    user: { ...userObj, email_verified: true },
    authMethod: provider,
    rememberMe: false,
    mfaVerified: Boolean(user.mfa?.enabled),
    message: `${PROVIDER_LABELS[provider]} linked and signed in`,
    req,
    res,
    logSecurityEvent,
  });

  return {
    status: completion.status,
    body: completion.body,
  };
}

async function completeAuthenticatedWebLink({ provider, providerId, providerEmail, avatarUrl, linkIntent, req, logSecurityEvent }) {
  if (mongoose.connection.readyState !== 1) {
    return { ok: false, errorCode: 'service_unavailable' };
  }
  const user = await User.findOne({ email: String(linkIntent.email).toLowerCase() });
  if (!user || String(user._id) !== String(linkIntent.userId)) {
    return { ok: false, errorCode: 'invalid_oauth_state' };
  }
  const eligibility = await loginPolicy.validateAccountEligibility(user);
  if (!eligibility.ok) {
    return { ok: false, errorCode: 'account_inactive' };
  }

  const linkRes = await linkProviderToUser({
    user,
    provider,
    providerId,
    providerEmail,
    avatarUrl,
    markLogin: false,
  });
  if (!linkRes.ok) {
    return { ok: false, errorCode: linkRes.errorCode || 'oauth_failed' };
  }

  if (logSecurityEvent) {
    await logSecurityEvent(user.email, user.role, 'PROVIDER_LINKED', { provider, flow: 'account_settings' }, req);
  }
  return { ok: true };
}

function resolveLinkIntentCookieMeta(req, provider, portalOrigin) {
  const rawIntent = req.query?.link_intent;
  if (!rawIntent) {
    return { ok: true, portalOrigin, linkIntent: null };
  }
  const intent = verifyLinkIntentToken(String(rawIntent), provider);
  if (!intent) {
    return { ok: false, portalOrigin };
  }
  return {
    ok: true,
    portalOrigin: intent.portal_origin || portalOrigin,
    linkIntent: {
      userId: intent.uid,
      email: intent.sub,
      returnTo: sanitizeReturnTo(intent.return_to),
    },
  };
}

function buildLinkIntentErrorRedirect(portalOrigin, linkIntent, errorCode, provider) {
  const returnTo = sanitizeReturnTo(linkIntent?.returnTo);
  const sep = returnTo.includes('?') ? '&' : '?';
  return `${portalOrigin}${returnTo}${sep}link_error=${encodeURIComponent(errorCode || 'oauth_failed')}&provider=${encodeURIComponent(provider)}`;
}

function buildLinkIntentSuccessRedirect(portalOrigin, linkIntent, provider) {
  const returnTo = sanitizeReturnTo(linkIntent?.returnTo);
  const sep = returnTo.includes('?') ? '&' : '?';
  return `${portalOrigin}${returnTo}${sep}linked=${encodeURIComponent(provider)}`;
}

module.exports = {
  ALLOWED_PROVIDERS,
  PROVIDER_LABELS,
  isSupportedProvider,
  sanitizeReturnTo,
  createOAuthHandoffToken,
  createPendingLinkToken,
  createLinkIntentToken,
  verifyLinkIntentToken,
  buildWebSuccessRedirect,
  buildWebLinkRequiredRedirect,
  MOBILE_OAUTH_BASE,
  isMobileClient,
  buildClientSuccessRedirect,
  buildClientErrorRedirect,
  buildClientMfaRedirect,
  buildClientLinkRequiredRedirect,
  resolveLinkIntentCookieMeta,
  buildLinkIntentErrorRedirect,
  buildLinkIntentSuccessRedirect,
  reauthenticateForLink,
  linkProviderToUser,
  exchangeOAuthHandoff,
  completeLinkAndSignIn,
  completeAuthenticatedWebLink,
};
