'use strict';

const crypto = require('crypto');
const url = require('url');
const AuthService = require('../../services/authService');
const User = require('../../models/User');
const UserSession = require('../../models/UserSession');
const { resolveCanonicalCollegeId } = require('../../services/teacherService');

const LIVE_LOGS_ROLES = new Set(['admin', 'super_admin', 'hod', 'principal', 'management']);
const { resolveUserWorkspaces } = require('../../modules/access-control');

async function authenticateWebSocketUpgrade(request) {
  const parsedUrl = url.parse(request.url, true);
  const pathname = parsedUrl.pathname;
  const token = parsedUrl.query.token;

  if (pathname !== '/ws/notifications' && pathname !== '/ws/live-logs') {
    return { ok: false, status: 404, reason: 'Not Found' };
  }

  if (!token) {
    return { ok: false, status: 401, reason: 'Token missing' };
  }

  const payload = AuthService.decodeToken(token);
  if (!payload || !payload.sub || payload.mfa_pending || payload.isDemo || payload.workspace_pending) {
    return { ok: false, status: 401, reason: 'Invalid token' };
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  if (global._revokedTestTokens && global._revokedTestTokens.has(tokenHash)) {
    return { ok: false, status: 401, reason: 'Session revoked' };
  }

  const session = await UserSession.findOne({ tokenHash }).lean();
  if (!session || new Date() > session.expiry || session.workspace_pending) {
    return { ok: false, status: 401, reason: 'Session revoked or expired' };
  }

  const email = String(payload.sub).toLowerCase();
  const wsUser = await User.findOne(
    { email },
    'role account_status college_id college institutions password_changed_at permissions_changed_at'
  ).lean();

  if (!wsUser || (wsUser.account_status && wsUser.account_status !== 'active')) {
    return { ok: false, status: 401, reason: 'Account inactive or suspended' };
  }
  if (wsUser.password_changed_at && payload.iat && payload.iat * 1000 < new Date(wsUser.password_changed_at).getTime() - 1000) {
    return { ok: false, status: 401, reason: 'Session invalidated due to password change' };
  }
  if (wsUser.permissions_changed_at && payload.iat && payload.iat * 1000 < new Date(wsUser.permissions_changed_at).getTime() - 1000) {
    return { ok: false, status: 401, reason: 'Session invalidated due to permission change' };
  }

  let userRole = String(session.active_role || payload.role || wsUser.role || 'student').toLowerCase();
  let wsCollegeId = session.college_id || payload.college_id || null;

  if (session.workspace_id || payload.workspace_id) {
    const targetWsId = session.workspace_id || payload.workspace_id;
    const resolved = await resolveUserWorkspaces(wsUser);
    const matched = resolved.workspaces.find((w) => w.id === targetWsId);
    if (!matched) {
      return { ok: false, status: 403, reason: 'Workspace membership inactive or revoked' };
    }
    userRole = matched.role;
    wsCollegeId = matched.institution?.id || null;
  }

  if (pathname === '/ws/live-logs') {
    if (!LIVE_LOGS_ROLES.has(userRole)) {
      return { ok: false, status: 403, reason: 'Admin authorization required' };
    }
    if (!wsCollegeId) {
      wsCollegeId = await resolveCanonicalCollegeId({ college_id: wsCollegeId || wsUser.college_id, college: wsUser.college });
    }
    if (userRole !== 'super_admin' && !wsCollegeId) {
      return { ok: false, status: 403, reason: 'Institution scope required' };
    }
    return {
      ok: true,
      pathname,
      channelKey: '__live_logs__',
      userEmail: email,
      userRole,
      collegeId: wsCollegeId || null,
      isSuperAdmin: userRole === 'super_admin',
    };
  }

  return {
    ok: true,
    pathname,
    channelKey: payload.sub,
    userEmail: email,
    userRole,
    collegeId: wsCollegeId || null,
    isSuperAdmin: userRole === 'super_admin',
  };
}

module.exports = { authenticateWebSocketUpgrade };
