'use strict';

const crypto = require('crypto');
const url = require('url');
const AuthService = require('../../services/authService');
const User = require('../../models/User');
const UserSession = require('../../models/UserSession');
const { resolveCanonicalCollegeId } = require('../../services/teacherService');

const LIVE_LOGS_ROLES = new Set(['admin', 'super_admin', 'hod', 'principal', 'management']);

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
  if (!payload || !payload.sub) {
    return { ok: false, status: 401, reason: 'Invalid token' };
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const session = await UserSession.findOne({ tokenHash }).lean();

  if (!session || new Date() > session.expiry) {
    return { ok: false, status: 401, reason: 'Session revoked or expired' };
  }

  const userRole = String(payload.role || 'student').toLowerCase();

  if (pathname === '/ws/live-logs') {
    if (!LIVE_LOGS_ROLES.has(userRole)) {
      return { ok: false, status: 403, reason: 'Admin authorization required' };
    }
    const wsUser = await User.findOne(
      { email: String(payload.sub || '').toLowerCase() },
      'college_id college'
    ).lean();
    const wsCollegeId = await resolveCanonicalCollegeId(wsUser);
    if (userRole !== 'super_admin' && !wsCollegeId) {
      return { ok: false, status: 403, reason: 'Institution scope required' };
    }
    return {
      ok: true,
      pathname,
      channelKey: '__live_logs__',
      userEmail: String(payload.sub).toLowerCase(),
      userRole,
      collegeId: wsCollegeId || null,
      isSuperAdmin: userRole === 'super_admin',
    };
  }

  return {
    ok: true,
    pathname,
    channelKey: payload.sub,
    userEmail: String(payload.sub).toLowerCase(),
    userRole,
    collegeId: null,
    isSuperAdmin: userRole === 'super_admin',
  };
}

module.exports = { authenticateWebSocketUpgrade };
