'use strict';

const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  PRINCIPAL: 'principal',
  HOD: 'hod',
  MANAGEMENT: 'management',
  TEACHER: 'teacher',
  PARENT: 'parent',
  STAFF: 'staff',
  STUDENT: 'student',
});

const ROLE_HIERARCHY = Object.freeze({
  [ROLES.SUPER_ADMIN]: 100,
  [ROLES.ADMIN]: 80,
  [ROLES.PRINCIPAL]: 70,
  [ROLES.MANAGEMENT]: 60,
  [ROLES.HOD]: 50,
  [ROLES.TEACHER]: 30,
  [ROLES.PARENT]: 20,
  [ROLES.STAFF]: 15,
  [ROLES.STUDENT]: 10,
});

const PERMISSIONS = Object.freeze({
  ATTENDANCE_READ_SELF: 'attendance:read_self',
  ATTENDANCE_READ_WARD: 'attendance:read_ward',
  ATTENDANCE_READ_DEPARTMENT: 'attendance:read_department',
  ATTENDANCE_READ_ALL: 'attendance:read_all',
  ATTENDANCE_MARK_FACE: 'attendance:mark_face',
  ATTENDANCE_MARK_QR: 'attendance:mark_qr',
  ATTENDANCE_MARK_MANUAL: 'attendance:mark_manual',
  ATTENDANCE_AUDIT: 'attendance:audit',
  SESSIONS_CREATE: 'sessions:create',
  SESSIONS_STOP: 'sessions:stop',
  SESSIONS_READ: 'sessions:read',
  LEAVE_APPLY: 'leave:apply',
  LEAVE_APPROVE: 'leave:approve',
  LEAVE_READ_SELF: 'leave:read_self',
  LEAVE_READ_ALL: 'leave:read_all',
  ANALYTICS_READ_STUDENT: 'analytics:read_student',
  ANALYTICS_READ_INSTITUTIONAL: 'analytics:read_institutional',
  ANALYTICS_EXPORT: 'analytics:export',
  ACCURACY_MONITOR: 'accuracy:monitor',
  USERS_READ: 'users:read',
  USERS_MANAGE: 'users:manage',
  USERS_BULK: 'users:bulk',
  BIOMETRIC_ENROLL: 'biometric:enroll',
  BIOMETRIC_MANAGE: 'biometric:manage',
  NOTIFICATION_READ: 'notification:read',
  NOTIFICATION_BROADCAST: 'notification:broadcast',
  COLLEGES_MANAGE: 'colleges:manage',
  SYSTEM_CONFIG: 'system:config',
  SYSTEM_HEALTH: 'system:health',
  SECURITY_AUDIT: 'security:audit',
  AI_STATUS_READ: 'ai:status_read',
  AI_TRAIN: 'ai:train',
  ACADEMICS_READ: 'academics:read',
  CAMPUSES_MANAGE: 'campuses:manage',
  DEPARTMENTS_MANAGE: 'departments:manage',
  PROGRAMMES_MANAGE: 'programmes:manage',
  CURRICULA_PUBLISH: 'curricula:publish',
  SUBJECTS_MANAGE: 'subjects:manage',
  TERMS_CLOSE: 'academic_terms:close',
  CALENDAR_PUBLISH: 'calendar:publish',
  ACADEMICS_IMPORT: 'academics:import',
  ACADEMICS_EXPORT: 'academics:export',
  ACADEMICS_DELETE: 'academics:delete',
});

// Map legacy dot-notation permission strings to canonical colon-notation permissions
const LEGACY_PERMISSION_ALIASES = Object.freeze({
  'attendance.read': PERMISSIONS.ATTENDANCE_READ_ALL,
  'attendance.read.own': PERMISSIONS.ATTENDANCE_READ_SELF,
  'attendance.write': PERMISSIONS.ATTENDANCE_MARK_MANUAL,
  'attendance.write.face': PERMISSIONS.ATTENDANCE_MARK_FACE,
  'attendance.write.qr': PERMISSIONS.ATTENDANCE_MARK_QR,
  'attendance.manage': PERMISSIONS.ATTENDANCE_AUDIT,
  'session.read': PERMISSIONS.SESSIONS_READ,
  'session.create': PERMISSIONS.SESSIONS_CREATE,
  'session.manage': PERMISSIONS.SESSIONS_STOP,
  'leave.apply': PERMISSIONS.LEAVE_APPLY,
  'leave.read.own': PERMISSIONS.LEAVE_READ_SELF,
  'leave.read.ward': PERMISSIONS.ATTENDANCE_READ_WARD,
  'leave.approve': PERMISSIONS.LEAVE_APPROVE,
  'leave.manage': PERMISSIONS.LEAVE_READ_ALL,
  'analytics.view.own': PERMISSIONS.ANALYTICS_READ_STUDENT,
  'analytics.view.class': PERMISSIONS.ANALYTICS_READ_INSTITUTIONAL,
  'analytics.view.system': PERMISSIONS.ANALYTICS_READ_INSTITUTIONAL,
  'analytics.export': PERMISSIONS.ANALYTICS_EXPORT,
  'user.read': PERMISSIONS.USERS_READ,
  'user.manage': PERMISSIONS.USERS_MANAGE,
  'biometric.enroll': PERMISSIONS.BIOMETRIC_ENROLL,
  'biometric.manage': PERMISSIONS.BIOMETRIC_MANAGE,
  'notification.read': PERMISSIONS.NOTIFICATION_READ,
  'notification.broadcast': PERMISSIONS.NOTIFICATION_BROADCAST,
  'ai.status.read': PERMISSIONS.AI_STATUS_READ,
  'ai.train': PERMISSIONS.AI_TRAIN,
});

const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.STUDENT]: [
    PERMISSIONS.ATTENDANCE_READ_SELF,
    PERMISSIONS.ATTENDANCE_MARK_FACE,
    PERMISSIONS.ATTENDANCE_MARK_QR,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.LEAVE_READ_SELF,
    PERMISSIONS.ANALYTICS_READ_STUDENT,
    PERMISSIONS.BIOMETRIC_ENROLL,
    PERMISSIONS.NOTIFICATION_READ,
  ],
  [ROLES.PARENT]: [
    PERMISSIONS.ATTENDANCE_READ_WARD,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.LEAVE_APPLY,
    PERMISSIONS.LEAVE_READ_SELF,
    PERMISSIONS.ANALYTICS_READ_STUDENT,
    PERMISSIONS.NOTIFICATION_READ,
  ],
  [ROLES.STAFF]: [
    PERMISSIONS.ATTENDANCE_READ_SELF,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.NOTIFICATION_READ,
  ],
  [ROLES.TEACHER]: [
    PERMISSIONS.ATTENDANCE_READ_SELF,
    PERMISSIONS.ATTENDANCE_READ_DEPARTMENT,
    PERMISSIONS.ATTENDANCE_MARK_MANUAL,
    PERMISSIONS.SESSIONS_CREATE,
    PERMISSIONS.SESSIONS_STOP,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.LEAVE_APPROVE,
    PERMISSIONS.LEAVE_READ_ALL,
    PERMISSIONS.ANALYTICS_READ_INSTITUTIONAL,
    PERMISSIONS.ANALYTICS_EXPORT,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.NOTIFICATION_BROADCAST,
  ],
  [ROLES.HOD]: [
    PERMISSIONS.ATTENDANCE_READ_DEPARTMENT,
    PERMISSIONS.ATTENDANCE_MARK_MANUAL,
    PERMISSIONS.SESSIONS_CREATE,
    PERMISSIONS.SESSIONS_STOP,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.LEAVE_APPROVE,
    PERMISSIONS.LEAVE_READ_ALL,
    PERMISSIONS.ANALYTICS_READ_INSTITUTIONAL,
    PERMISSIONS.ANALYTICS_EXPORT,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_MANAGE,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.NOTIFICATION_BROADCAST,
    PERMISSIONS.ACADEMICS_READ,
    PERMISSIONS.SUBJECTS_MANAGE,
  ],
  [ROLES.PRINCIPAL]: [
    PERMISSIONS.ATTENDANCE_READ_ALL,
    PERMISSIONS.SESSIONS_CREATE,
    PERMISSIONS.SESSIONS_STOP,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.LEAVE_APPROVE,
    PERMISSIONS.LEAVE_READ_ALL,
    PERMISSIONS.ANALYTICS_READ_INSTITUTIONAL,
    PERMISSIONS.ANALYTICS_EXPORT,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_MANAGE,
    PERMISSIONS.USERS_BULK,
    PERMISSIONS.SECURITY_AUDIT,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.NOTIFICATION_BROADCAST,
    PERMISSIONS.ACADEMICS_READ,
    PERMISSIONS.CAMPUSES_MANAGE,
    PERMISSIONS.DEPARTMENTS_MANAGE,
    PERMISSIONS.PROGRAMMES_MANAGE,
    PERMISSIONS.CURRICULA_PUBLISH,
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.TERMS_CLOSE,
    PERMISSIONS.CALENDAR_PUBLISH,
    PERMISSIONS.ACADEMICS_IMPORT,
    PERMISSIONS.ACADEMICS_EXPORT,
    PERMISSIONS.ACADEMICS_DELETE,
  ],
  [ROLES.MANAGEMENT]: [
    PERMISSIONS.ATTENDANCE_READ_ALL,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.LEAVE_READ_ALL,
    PERMISSIONS.ANALYTICS_READ_INSTITUTIONAL,
    PERMISSIONS.ANALYTICS_EXPORT,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.SYSTEM_HEALTH,
    PERMISSIONS.SECURITY_AUDIT,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.ACADEMICS_READ,
  ],
  [ROLES.ADMIN]: [
    PERMISSIONS.ATTENDANCE_READ_ALL,
    PERMISSIONS.ATTENDANCE_MARK_MANUAL,
    PERMISSIONS.ATTENDANCE_AUDIT,
    PERMISSIONS.SESSIONS_CREATE,
    PERMISSIONS.SESSIONS_STOP,
    PERMISSIONS.SESSIONS_READ,
    PERMISSIONS.LEAVE_APPROVE,
    PERMISSIONS.LEAVE_READ_ALL,
    PERMISSIONS.ANALYTICS_READ_INSTITUTIONAL,
    PERMISSIONS.ANALYTICS_EXPORT,
    PERMISSIONS.ACCURACY_MONITOR,
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_MANAGE,
    PERMISSIONS.USERS_BULK,
    PERMISSIONS.BIOMETRIC_ENROLL,
    PERMISSIONS.BIOMETRIC_MANAGE,
    PERMISSIONS.NOTIFICATION_READ,
    PERMISSIONS.NOTIFICATION_BROADCAST,
    PERMISSIONS.SYSTEM_CONFIG,
    PERMISSIONS.SYSTEM_HEALTH,
    PERMISSIONS.SECURITY_AUDIT,
    PERMISSIONS.AI_STATUS_READ,
    PERMISSIONS.AI_TRAIN,
    PERMISSIONS.ACADEMICS_READ,
    PERMISSIONS.CAMPUSES_MANAGE,
    PERMISSIONS.DEPARTMENTS_MANAGE,
    PERMISSIONS.PROGRAMMES_MANAGE,
    PERMISSIONS.CURRICULA_PUBLISH,
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.TERMS_CLOSE,
    PERMISSIONS.CALENDAR_PUBLISH,
    PERMISSIONS.ACADEMICS_IMPORT,
    PERMISSIONS.ACADEMICS_EXPORT,
    PERMISSIONS.ACADEMICS_DELETE,
  ],
  [ROLES.SUPER_ADMIN]: Object.values(PERMISSIONS),
});

function normalizePermission(permission) {
  if (!permission) return '';
  return Object.prototype.hasOwnProperty.call(LEGACY_PERMISSION_ALIASES, permission)
    ? LEGACY_PERMISSION_ALIASES[permission]
    : permission;
}

function hasPermission(role, permission) {
  if (!role || !permission) return false;
  const normalizedRole = String(role).toLowerCase().trim();
  const canonical = normalizePermission(permission);
  const perms = ROLE_PERMISSIONS[normalizedRole];
  return Array.isArray(perms) && perms.includes(canonical);
}

function hasAnyPermission(role, permissions = []) {
  if (!role || !Array.isArray(permissions)) return false;
  return permissions.some((p) => hasPermission(role, p));
}

function hasAllPermissions(role, permissions = []) {
  if (!role || !Array.isArray(permissions)) return false;
  return permissions.every((p) => hasPermission(role, p));
}

function hasRoleAtLeast(role, minimumRole) {
  const userLevel = ROLE_HIERARCHY[String(role || '').toLowerCase().trim()] || 0;
  const minLevel = ROLE_HIERARCHY[String(minimumRole || '').toLowerCase().trim()] || 0;
  return userLevel >= minLevel && minLevel > 0;
}

function requirePermission(requiredPermission) {
  return (req, res, next) => {
    const role = req.userRole;
    if (!role) {
      return res.status(401).json({ detail: 'Authentication required' });
    }
    if (!hasPermission(role, requiredPermission)) {
      return res.status(403).json({
        detail: `Access forbidden: missing required permission [${requiredPermission}]`,
      });
    }
    next();
  };
}

function requireAnyPermission(requiredPermissions = []) {
  return (req, res, next) => {
    const role = req.userRole;
    if (!role) {
      return res.status(401).json({ detail: 'Authentication required' });
    }
    if (!hasAnyPermission(role, requiredPermissions)) {
      return res.status(403).json({
        detail: 'Access forbidden: insufficient role permissions',
      });
    }
    next();
  };
}

module.exports = {
  ROLES,
  ROLE_HIERARCHY,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  normalizePermission,
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
  hasRoleAtLeast,
  requirePermission,
  requireAnyPermission,
};
