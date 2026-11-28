'use strict';

const crypto = require('crypto');

const PRIVILEGED_ROLES = new Set(['super_admin', 'admin', 'principal', 'management', 'hod']);
const PUBLIC_SELF_REGISTER_ROLES = new Set(['student', 'parent']);

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function validatePasswordPolicy(password, email = '') {
  if (!password || typeof password !== 'string' || password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be at most 128 characters long.';
  }
  if (password.length < 12) {
    const hasUpper = /[A-Z]/.test(password);
    const hasLower = /[a-z]/.test(password);
    const hasDigit = /[0-9]/.test(password);
    const hasSpecial = /[^A-Za-z0-9]/.test(password);
    if (!hasUpper || !hasLower || !hasDigit || !hasSpecial) {
      return 'Passwords under 12 characters must contain uppercase, lowercase, numbers, and special characters.';
    }
  }
  const emailPrefix = String(email || '').split('@')[0].toLowerCase();
  const weakPatterns = ['password', '123456', 'qwerty', 'smartface'];
  if (emailPrefix && emailPrefix.length >= 3) weakPatterns.push(emailPrefix);
  const lower = password.toLowerCase();
  if (weakPatterns.some((p) => lower.includes(p))) {
    return 'Weak or common password pattern detected. Please use a stronger password.';
  }
  return null;
}

function getAllowedPortalOrigins() {
  const raw = [
    process.env.PORTAL_URL,
    process.env.CLIENT_URL,
    process.env.CORS_ORIGIN,
    process.env.CORS_ORIGINS,
    'http://localhost:3001',
    'http://localhost:3000',
    'https://ai-face-attendance-system-portal.vercel.app',
  ].filter(Boolean).join(',');
  return raw.split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
}

function resolveSafePortalRedirect(candidateUrl) {
  const allowed = getAllowedPortalOrigins();
  const fallback = allowed[0] || 'http://localhost:3001';
  if (!candidateUrl || typeof candidateUrl !== 'string') return fallback;
  try {
    const parsed = new URL(candidateUrl);
    if (allowed.includes(parsed.origin)) return parsed.origin;
  } catch (_) { }
  return fallback;
}

function isPrivilegedRole(role) {
  return PRIVILEGED_ROLES.has(String(role || '').toLowerCase());
}

module.exports = {
  PRIVILEGED_ROLES,
  PUBLIC_SELF_REGISTER_ROLES,
  timingSafeEqualStr,
  validatePasswordPolicy,
  getAllowedPortalOrigins,
  resolveSafePortalRedirect,
  isPrivilegedRole,
};
