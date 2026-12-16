'use strict';

const crypto = require('crypto');
const UserSession = require('../../../models/UserSession');
const User = require('../../../models/User');
const AuthService = require('../../../services/authService');
const { isPrivilegedRole } = require('../policies/authPolicy');
const {
  resolveUserWorkspaces,
  sanitizeWorkspaceForClient,
} = require('../../access-control');

const REFRESH_COOKIE_NAME = 'smartface_refresh';

function refreshCookieOptions(rememberMe = false) {
  const secure = process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
  const days = rememberMe ? 30 : 7;
  return {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    maxAge: days * 24 * 60 * 60 * 1000,
    path: '/',
  };
}

function readCookie(req, name) {
  const cookie = (req.headers.cookie || '').split(';').map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.slice(name.length + 1));
  } catch {
    return null;
  }
}

function readRefreshCookie(req) {
  return readCookie(req, REFRESH_COOKIE_NAME);
}

function clearRefreshCookie(res) {
  const secure = process.env.APP_ENV === 'production' || process.env.NODE_ENV === 'production';
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure,
    sameSite: secure ? 'none' : 'lax',
    path: '/',
  });
}

function formatAuthResponse(user, accessToken, refreshToken, message = 'Success', req, res, rememberMe = false, workspaceMeta = {}) {
  const browserClient = Boolean(req?.headers.origin);
  if (browserClient && res) res.cookie(REFRESH_COOKIE_NAME, refreshToken, refreshCookieOptions(rememberMe));
  const wizardCompleted = user.setup_completed || user.biometric_registered || false;
  const photoUrl = user.profilePhotoUrl || user.avatar_url || null;
  const fullName = user.full_name || user.name || 'Student User';
  const activeWorkspace = workspaceMeta.activeWorkspace || null;
  const role = activeWorkspace?.role || user.role || 'student';
  const collegeId = activeWorkspace?.institution?.id ?? user.college_id ?? null;
  const mfaEnabled = Boolean(user.mfa?.enabled);
  const mfaEnrollmentRecommended = isPrivilegedRole(role) && !mfaEnabled;
  const mfaEnrollmentRequired = ['admin', 'super_admin'].includes(String(role).toLowerCase()) && !mfaEnabled;
  const requiresWorkspaceSelection = Boolean(workspaceMeta.requiresWorkspaceSelection);
  const workspacePending = Boolean(workspaceMeta.workspacePending ?? requiresWorkspaceSelection);
  const workspaces = Array.isArray(workspaceMeta.workspaces) ? workspaceMeta.workspaces : (activeWorkspace ? [activeWorkspace] : []);
  const accountState = workspaceMeta.accountState || (workspaces.length > 0 ? 'active' : 'active');
  const lastWorkspaceId = workspaceMeta.lastWorkspaceId ?? user.last_workspace_id ?? null;

  return {
    success: true,
    message,
    access_token: accessToken,
    refresh_token: browserClient ? undefined : refreshToken,
    token_type: 'bearer',
    role: workspacePending ? null : role,
    college_id: collegeId,
    name: fullName,
    full_name: fullName,
    profilePhotoUrl: photoUrl,
    avatar_url: photoUrl,
    email_verified: Boolean(user.email_verified),
    mfa_enabled: mfaEnabled,
    mfa_enrollment_recommended: mfaEnrollmentRecommended,
    mfa_enrollment_required: mfaEnrollmentRequired,
    biometric_registered: user.biometric_registered || false,
    setup_completed: wizardCompleted,
    introCompleted: true,
    wizardCompleted,
    requires_workspace_selection: requiresWorkspaceSelection,
    requiresWorkspaceSelection: requiresWorkspaceSelection,
    workspace_pending: workspacePending,
    account_state: accountState,
    last_workspace_id: lastWorkspaceId,
    active_workspace: activeWorkspace,
    workspaces,
    data: {
      accessToken,
      refreshToken: browserClient ? undefined : refreshToken,
      requiresWorkspaceSelection,
      workspacePending,
      activeWorkspace,
      workspaces,
      user: {
        id: user._id ? user._id.toString() : (user.id || ''),
        name: fullName,
        email: user.email,
        role: workspacePending ? null : role,
        college_id: collegeId,
        workspace_id: activeWorkspace?.id || null,
        email_verified: Boolean(user.email_verified),
        mfa_enabled: mfaEnabled,
        mfa_enrollment_recommended: mfaEnrollmentRecommended,
        mfa_enrollment_required: mfaEnrollmentRequired,
        profilePhotoUrl: photoUrl,
        avatar_url: photoUrl,
        introCompleted: true,
        wizardCompleted,
      },
    },
  };
}

async function registerSession(userId, accessToken, req, rememberMe = false, authMethod = 'password', collegeId = null, sessionOpts = {}) {
  const userAgent = req.headers['user-agent'] || 'Unknown Device';
  const ip = req.ip || req.headers['x-forwarded-for'] || '127.0.0.1';

  const tokenHash = crypto.createHash('sha256').update(accessToken).digest('hex');
  const refreshToken = crypto.randomBytes(32).toString('hex');
  const refreshTokenHash = crypto.createHash('sha256').update(refreshToken).digest('hex');

  const days = rememberMe ? 30 : 7;
  const expiry = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  let resolvedCollegeId = collegeId ?? req?.user?.college_id ?? null;
  if (!resolvedCollegeId && !sessionOpts.workspacePending) {
    try {
      const u = await User.findOne({ email: String(userId).toLowerCase() }, 'college_id').lean();
      resolvedCollegeId = u?.college_id || null;
    } catch { /* fallback if test mocks User.findOne */ }
  }

  await UserSession.create({
    userId,
    college_id: resolvedCollegeId || undefined,
    workspace_id: sessionOpts.workspaceId || undefined,
    active_role: sessionOpts.activeRole || undefined,
    membership_id: sessionOpts.membershipId || undefined,
    workspace_pending: Boolean(sessionOpts.workspacePending),
    mfa_verified: Boolean(sessionOpts.mfaVerified),
    mfa_verified_at: sessionOpts.mfaVerifiedAt || (sessionOpts.mfaVerified ? new Date() : null),
    auth_assurance: sessionOpts.authAssurance || authMethod,
    device: userAgent,
    ip,
    location: 'Local Network',
    tokenHash,
    refreshTokenHash,
    refreshTokenFamily: crypto.randomUUID(),
    auth_method: authMethod,
    remember_me: Boolean(rememberMe),
    expiry,
    created_at: new Date(),
  });

  return refreshToken;
}

async function revokeAllUserSessions(email) {
  if (process.env.NODE_ENV === 'test') {
    const userSessions = await UserSession.find({ userId: email }).select('tokenHash').lean();
    if (!global._revokedTestTokens) global._revokedTestTokens = new Set();
    for (const s of userSessions) {
      if (s.tokenHash) global._revokedTestTokens.add(s.tokenHash);
    }
  }
  await UserSession.deleteMany({ userId: email });
}

async function rotateRefreshToken(refreshToken, req, res, browserClient, logSecurityEvent) {
  const incomingHash = crypto.createHash('sha256').update(refreshToken).digest('hex');
  const session = await UserSession.findOne({ refreshTokenHash: incomingHash });

  if (!session) {
    const compromisedSession = await UserSession.findOne({ revokedRefreshTokenHashes: incomingHash });
    if (compromisedSession) {
      await UserSession.deleteOne({ _id: compromisedSession._id });
      if (logSecurityEvent) {
        await logSecurityEvent(compromisedSession.userId, 'unknown', 'ROLE_VIOLATION', { reason: 'Refresh token reuse/theft attempt', tokenHash: incomingHash }, req);
      }
      if (browserClient) clearRefreshCookie(res);
      return { status: 401, detail: 'Revoked session family due to token reuse detection.' };
    }
    if (browserClient) clearRefreshCookie(res);
    return { status: 401, detail: 'Invalid refresh token' };
  }

  if (new Date() > session.expiry) {
    await UserSession.deleteOne({ _id: session._id });
    if (browserClient) clearRefreshCookie(res);
    return { status: 401, detail: 'Refresh token expired' };
  }

  const user = await User.findOne({ email: session.userId });
  if (!user || (user.account_status && user.account_status !== 'active')) {
    await UserSession.deleteOne({ _id: session._id });
    if (browserClient) clearRefreshCookie(res);
    return { status: 401, detail: 'Account inactive or not found' };
  }

  // Revalidate session's bound workspace against current DB memberships & institution status
  const resolved = await resolveUserWorkspaces(user);
  let activeRole = session.active_role || user.role;
  let activeCollegeId = session.college_id || user.college_id || null;
  let activeWorkspaceId = session.workspace_id || null;
  const workspacePending = Boolean(session.workspace_pending);

  if (!workspacePending) {
    const matchedWorkspace = activeWorkspaceId
      ? resolved.workspaces.find((w) => w.id === activeWorkspaceId)
      : resolved.workspaces.find((w) => w.role === String(activeRole || '').toLowerCase() && (!activeCollegeId || w.institution?.id === activeCollegeId));

    if (!matchedWorkspace && resolved.workspaces.length === 0) {
      await UserSession.deleteOne({ _id: session._id });
      if (browserClient) clearRefreshCookie(res);
      return { status: 403, detail: 'Institutional membership is no longer active.' };
    }
    if (activeWorkspaceId && !matchedWorkspace) {
      await UserSession.deleteOne({ _id: session._id });
      if (browserClient) clearRefreshCookie(res);
      return { status: 403, detail: 'Selected workspace membership was revoked or suspended.' };
    }
    if (matchedWorkspace) {
      activeRole = matchedWorkspace.role;
      activeCollegeId = matchedWorkspace.institution?.id || null;
      activeWorkspaceId = matchedWorkspace.id;
    }
  }

  const newAccessToken = AuthService.createAccessToken({
    sub: user.email,
    role: workspacePending ? undefined : activeRole,
    college_id: workspacePending ? undefined : activeCollegeId,
    workspace_id: workspacePending ? undefined : activeWorkspaceId,
    workspace_pending: workspacePending || undefined,
    mfa_verified: Boolean(session.mfa_verified),
  });
  const newRefreshToken = crypto.randomBytes(32).toString('hex');
  const newTokenHash = crypto.createHash('sha256').update(newAccessToken).digest('hex');
  const newRefreshTokenHash = crypto.createHash('sha256').update(newRefreshToken).digest('hex');

  const rememberMe = Boolean(session.remember_me);
  const ttlDays = rememberMe ? 30 : 7;

  session.tokenHash = newTokenHash;
  session.revokedRefreshTokenHashes = [...(session.revokedRefreshTokenHashes || []).slice(-19), incomingHash];
  session.refreshTokenHash = newRefreshTokenHash;
  session.lastActive = new Date();
  session.expiry = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
  if (typeof session.save === 'function') {
    await session.save();
  }

  if (browserClient) res.cookie(REFRESH_COOKIE_NAME, newRefreshToken, refreshCookieOptions(rememberMe));

  return {
    status: 200,
    payload: {
      access_token: newAccessToken,
      refresh_token: browserClient ? undefined : newRefreshToken,
      token_type: 'bearer',
      role: workspacePending ? null : activeRole,
      college_id: activeCollegeId,
      workspace_id: activeWorkspaceId,
      workspace_pending: workspacePending,
      workspaces: resolved.workspaces.map(sanitizeWorkspaceForClient),
    },
  };
}

module.exports = {
  REFRESH_COOKIE_NAME,
  refreshCookieOptions,
  readCookie,
  readRefreshCookie,
  clearRefreshCookie,
  formatAuthResponse,
  registerSession,
  revokeAllUserSessions,
  rotateRefreshToken,
};
