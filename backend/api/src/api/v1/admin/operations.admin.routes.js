'use strict';

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const crypto = require('crypto');

const Announcement = require('../../../models/Announcement');
const NotificationDelivery = require('../../../models/NotificationDelivery');
const CampusDevice = require('../../../models/CampusDevice');
const BiometricProfile = require('../../../models/BiometricProfile');
const User = require('../../../models/User');
const UserSession = require('../../../models/UserSession');
const College = require('../../../models/College');
const SystemAuditLog = require('../../../models/SystemAuditLog');
const AttendanceAuditLog = require('../../../models/AttendanceAuditLog');
const Attendance = require('../../../models/Attendance');
const Leave = require('../../../models/Leave');
const AttendanceDispute = require('../../../models/AttendanceDispute');
const SecurityLog = require('../../../models/SecurityLog');
const Session = require('../../../models/Session');
const ReportJob = require('../../../models/ReportJob');
const DataGovernanceRequest = require('../../../models/DataGovernanceRequest');
const AIActionConfirmation = require('../../../models/AIActionConfirmation');
const AIUsageRecord = require('../../../models/AIUsageRecord');

const { authenticate, requireRole } = require('../../../middleware/auth');
const { resolveAdminTenant, buildTenantUserFilter, isSameTenant } = require('../../../utils/tenantScope');
const { PERMISSIONS, ROLE_PERMISSIONS } = require('../../../shared/security/rbac');
const auditService = require('../../../services/auditService');
const notificationService = require('../../../services/notificationService');
const { evaluateDependencies } = require('../../../modules/admin/dependency.service');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../../../modules/admin/interconnection.service');
const reportInternalError = require('../../../utils/httpError');

const ADMIN_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
const WRITE_ROLES = ['admin', 'super_admin', 'principal'];

const PLATFORM_PROTECTED_PERMISSIONS = new Set([
  PERMISSIONS.COLLEGES_MANAGE,
  PERMISSIONS.SYSTEM_CONFIG,
]);

function csvCell(val) {
  let s = val === null || val === undefined ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return '"' + s.replace(/"/g, '""') + '"';
}

// ─── Announcements Lifecycle ──────────────────────────────────────────
router.patch('/announcements/:id', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid announcement ID.' });
    const tenant = await resolveAdminTenant(req);
    const ann = await Announcement.findById(id);
    if (!ann) return res.status(404).json({ detail: 'Announcement not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && ann.college_id && ann.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });

    if (typeof req.body.title === 'string' && req.body.title.trim()) ann.title = req.body.title.trim();
    if (typeof (req.body.message || req.body.body) === 'string' && String(req.body.message || req.body.body).trim()) {
      ann.message = String(req.body.message || req.body.body).trim();
    }
    if (typeof req.body.pinned === 'boolean') ann.pinned = req.body.pinned;
    if (['all', 'student', 'teacher', 'parent'].includes(req.body.target_role)) ann.target_role = req.body.target_role;
    ann.updated_at = new Date();
    await ann.save();
    res.json({ success: true, announcement: { ...ann.toObject(), body: ann.message, id: ann._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:UpdateAnnouncement');
  }
});

router.post('/announcements/:id/:action', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    const { id, action } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid announcement ID.' });
    if (!['publish', 'cancel', 'archive', 'pin', 'unpin'].includes(action)) {
      return res.status(400).json({ detail: 'Unsupported announcement action.' });
    }
    const tenant = await resolveAdminTenant(req);
    const ann = await Announcement.findById(id);
    if (!ann) return res.status(404).json({ detail: 'Announcement not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && ann.college_id && ann.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });

    if (action === 'publish') {
      ann.status = 'published';
      ann.published_at = new Date();
    } else if (action === 'cancel') {
      ann.status = 'cancelled';
      ann.cancelled_at = new Date();
    } else if (action === 'archive') {
      ann.status = 'archived';
    } else if (action === 'pin') {
      ann.pinned = true;
    } else if (action === 'unpin') {
      ann.pinned = false;
    }
    ann.updated_at = new Date();
    await ann.save();
    res.json({ success: true, announcement: { ...ann.toObject(), body: ann.message, id: ann._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:AnnouncementAction');
  }
});

router.delete('/announcements/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid announcement ID.' });
    const tenant = await resolveAdminTenant(req);
    const ann = await Announcement.findById(id).lean();
    if (!ann) return res.status(404).json({ detail: 'Announcement not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && ann.college_id && ann.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    if (ann.status === 'published') {
      return res.status(409).json({ detail: 'Published announcements cannot be deleted to preserve delivery history. Archive instead.' });
    }
    await Announcement.findByIdAndDelete(id);
    res.json({ success: true });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:DeleteAnnouncement');
  }
});

// ─── Notification Delivery Tracking & Policy ──────────────────────────
router.get('/notifications/deliveries', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const emails = await User.find(buildTenantUserFilter(tenant), 'email').distinct('email');
    const filter = tenant.isSuperAdmin && !tenant.collegeId ? {} : { user_email: { $in: emails } };
    if (req.query.status && req.query.status !== 'all') filter.status = String(req.query.status).toUpperCase();
    const deliveries = await NotificationDelivery.find(filter).sort({ created_at: -1 }).limit(100).lean();
    res.json({
      success: true,
      deliveries: deliveries.map((d) => ({ ...d, id: d._id.toString(), _id: undefined })),
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:NotificationDeliveries');
  }
});

router.post('/notifications/deliveries/:id/retry', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid delivery ID.' });
    const delivery = await NotificationDelivery.findById(id);
    if (!delivery) return res.status(404).json({ detail: 'Delivery record not found.' });
    delivery.status = 'QUEUED';
    delivery.error_message = null;
    await delivery.save();
    res.json({ success: true, delivery: { ...delivery.toObject(), id: delivery._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:RetryDelivery');
  }
});

router.put('/notifications/policy', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    if (!tenant.collegeId) return res.status(400).json({ detail: 'Institution required.' });
    const setFields = {};
    for (const k of ['email_enabled', 'push_enabled', 'in_app_enabled', 'sms_enabled']) {
      if (typeof req.body[k] === 'boolean') setFields[`notification_policy.${k}`] = req.body[k];
    }
    const updated = await College.findByIdAndUpdate(tenant.collegeId, { $set: setFields }, { returnDocument: 'after' }).lean();
    res.json({ success: true, notification_policy: updated.notification_policy });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:UpdateNotificationPolicy');
  }
});

// ─── Campus Devices Lifecycle & Real Connectivity Check ───────────────
router.post('/devices/:id/approve', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid device ID.' });
    const tenant = await resolveAdminTenant(req);
    const dev = await CampusDevice.findById(id);
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && dev.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    dev.status = 'active';
    dev.approved_by = req.userEmail;
    dev.approved_at = new Date();
    await dev.save();
    res.json({ success: true, device: { ...dev.toObject(), id: dev._id.toString(), credential_hash: undefined } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ApproveDevice');
  }
});

router.get('/devices/:id/connectivity', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid device ID.' });
    const tenant = await resolveAdminTenant(req);
    const dev = await CampusDevice.findById(id).select('-credential_hash').lean();
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && dev.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });

    const lastHbMs = dev.last_heartbeat ? new Date(dev.last_heartbeat).getTime() : null;
    const ageSeconds = lastHbMs ? Math.round((Date.now() - lastHbMs) / 1000) : null;
    const online = dev.status === 'active' && ageSeconds !== null && ageSeconds < 300;
    res.json({
      success: true,
      device_id: dev.device_id,
      status: dev.status,
      online,
      last_heartbeat: dev.last_heartbeat,
      heartbeat_age_seconds: ageSeconds,
      telemetry_available: lastHbMs !== null,
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:DeviceConnectivity');
  }
});

router.post('/devices/:id/revoke', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid device ID.' });
    const tenant = await resolveAdminTenant(req);
    const dev = await CampusDevice.findById(id);
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && dev.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    dev.status = 'revoked';
    dev.credential_hash = '';
    dev.revoked_at = new Date();
    dev.disabled_reason = String(req.body?.reason || 'Credentials revoked by admin').slice(0, 300);
    await dev.save();
    await auditService.log('CAMPUS_DEVICE_REVOKED', req.userEmail, req.userRole, { device_id: dev.device_id, college_id: tenant.collegeId }, req.ip, { module: 'DEVICE', entityId: id, collegeId: tenant.collegeId });
    emitAdminDomainEvent(DOMAIN_EVENTS.DEVICE_STATUS_CHANGED, { collegeId: tenant.collegeId, actorEmail: req.userEmail, resourceType: 'device', resourceId: dev.device_id, summary: { status: 'revoked' } });
    res.json({ success: true, id, status: 'revoked' });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:RevokeDevice');
  }
});

router.post('/devices/:id/archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid device ID.' });
    const tenant = await resolveAdminTenant(req);
    const dev = await CampusDevice.findById(id);
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && dev.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    dev.status = 'archived';
    dev.disabled_at = new Date();
    await dev.save();
    res.json({ success: true, id, status: 'archived' });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ArchiveDevice');
  }
});

// ─── Biometric Profile Status Governance (No raw embeddings) ──────────
router.post('/biometrics/:userId/:action', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { userId, action } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) return res.status(400).json({ detail: 'Invalid user ID.' });
    if (!['suspend', 'reenable', 'revoke'].includes(action)) return res.status(400).json({ detail: 'Invalid biometric action.' });
    const tenant = await resolveAdminTenant(req);
    const targetUser = await User.findById(userId);
    if (!targetUser) return res.status(404).json({ detail: 'User not found.' });
    if (!isSameTenant(tenant, targetUser)) return res.status(403).json({ detail: 'Forbidden.' });

    const profile = await BiometricProfile.findOne({ user_email: targetUser.email.toLowerCase() });
    if (!profile) return res.status(404).json({ detail: 'No biometric profile found for this user.' });

    if (action === 'suspend') {
      profile.status = 'suspended';
      profile.suspended_reason = String(req.body?.reason || 'Suspended by administrator').slice(0, 300);
      profile.suspended_by = req.userEmail;
      profile.suspended_at = new Date();
    } else if (action === 'reenable') {
      if (profile.status === 'revoked') return res.status(409).json({ detail: 'Revoked biometric profiles require user re-enrolment with fresh consent.' });
      if (!profile.consent_given) return res.status(400).json({ detail: 'Cannot enable biometrics without recorded user consent.' });
      profile.status = 'active';
      profile.suspended_reason = null;
    } else if (action === 'revoke') {
      profile.status = 'revoked';
      profile.consent_given = false;
      targetUser.biometric_registered = false;
      await targetUser.save();
    }
    profile.updated_at = new Date();
    await profile.save();

    await auditService.log(`BIOMETRIC_${action.toUpperCase()}`, req.userEmail, req.userRole, {
      target_email: targetUser.email,
      status: profile.status,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'GOVERNANCE', entityId: userId, collegeId: tenant.collegeId });

    res.json({ success: true, user_id: userId, status: profile.status, enrolled: targetUser.biometric_registered });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:BiometricAction');
  }
});

// ─── Role & Permission Matrix (Anti-Escalation & Last-Admin Guard) ────
router.get('/roles', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const availablePermissions = Object.values(PERMISSIONS).filter((p) => tenant.isSuperAdmin || !PLATFORM_PROTECTED_PERMISSIONS.has(p));
    const systemRoles = Object.entries(ROLE_PERMISSIONS)
      .filter(([r]) => tenant.isSuperAdmin || r !== 'super_admin')
      .map(([role, permissions]) => ({
        name: role,
        is_system: true,
        permissions: permissions.filter((p) => tenant.isSuperAdmin || !PLATFORM_PROTECTED_PERMISSIONS.has(p)),
      }));
    const customRoles = (tenant.collegeDoc?.custom_roles || []).map((r) => ({ ...r, id: r._id?.toString(), is_system: false }));
    res.json({
      success: true,
      available_permissions: availablePermissions,
      system_roles: systemRoles,
      custom_roles: customRoles,
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:Roles');
  }
});

router.post('/roles', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    if (!tenant.collegeId) return res.status(400).json({ detail: 'Institution required.' });
    const { name, description, base_role, permissions, department_scope, campus_scope } = req.body || {};
    if (!name || typeof name !== 'string' || !name.trim()) return res.status(400).json({ detail: 'Role name is required.' });
    const cleanName = name.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
    if (['super_admin', 'admin'].includes(cleanName)) return res.status(403).json({ detail: 'Cannot overwrite protected built-in roles.' });

    const callerPerms = new Set(ROLE_PERMISSIONS[req.userRole] || []);
    const requestedPerms = Array.isArray(permissions) ? permissions.map(String) : [];
    const forbidden = requestedPerms.filter((p) => PLATFORM_PROTECTED_PERMISSIONS.has(p) || (!tenant.isSuperAdmin && !callerPerms.has(p)));
    if (forbidden.length > 0) {
      return res.status(403).json({ detail: `Forbidden: Cannot delegate unauthorised or platform permissions (${forbidden.join(', ')}).` });
    }

    const roleObj = {
      name: cleanName,
      description: String(description || '').slice(0, 300),
      base_role: ['principal', 'management', 'hod', 'teacher'].includes(base_role) ? base_role : 'management',
      permissions: [...new Set(requestedPerms)],
      department_scope: department_scope || null,
      campus_scope: campus_scope || null,
      status: 'active',
      created_by: req.userEmail,
      updated_at: new Date(),
    };
    const updated = await College.findByIdAndUpdate(tenant.collegeId, { $push: { custom_roles: roleObj } }, { returnDocument: 'after' }).lean();
    await auditService.log('CUSTOM_ROLE_CREATED', req.userEmail, req.userRole, { name: cleanName, permissions: roleObj.permissions, college_id: tenant.collegeId }, req.ip, { module: 'SECURITY', collegeId: tenant.collegeId });
    res.status(201).json({ success: true, custom_roles: updated.custom_roles });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:CreateRole');
  }
});

router.post('/users/:id/permissions', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid user ID.' });
    const tenant = await resolveAdminTenant(req);
    const target = await User.findById(id);
    if (!target) return res.status(404).json({ detail: 'User not found.' });
    if (!isSameTenant(tenant, target)) return res.status(403).json({ detail: 'Forbidden.' });
    if (target.email.toLowerCase() === req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'Forbidden: Self-escalation or self-permission modification is blocked.' });
    }

    const { role, permissions_override, custom_role, department_scope, campus_scope } = req.body || {};
    if (role !== undefined) {
      const nextRole = String(role).trim().toLowerCase();
      if (!tenant.isSuperAdmin && ['super_admin', 'admin'].includes(nextRole) && target.role !== nextRole) {
        return res.status(403).json({ detail: 'Forbidden: Institutional admins cannot grant admin or super_admin roles.' });
      }
      if (target.role === 'admin' && nextRole !== 'admin') {
        const otherAdmins = await User.countDocuments(buildTenantUserFilter(tenant, { role: 'admin', account_status: 'active', _id: { $ne: target._id } }));
        if (otherAdmins === 0) {
          return res.status(409).json({ detail: 'Cannot remove or demote the institution\'s final active administrator.' });
        }
      }
      target.role = nextRole;
    }

    if (Array.isArray(permissions_override)) {
      const callerPerms = new Set(ROLE_PERMISSIONS[req.userRole] || []);
      const forbidden = permissions_override.filter((p) => PLATFORM_PROTECTED_PERMISSIONS.has(p) || (!tenant.isSuperAdmin && !callerPerms.has(p)));
      if (forbidden.length > 0) {
        return res.status(403).json({ detail: `Forbidden: Cannot grant unauthorised permission(s): ${forbidden.join(', ')}` });
      }
      target.permissions_override = [...new Set(permissions_override.map(String))];
    }
    if (custom_role !== undefined) target.custom_role = custom_role ? String(custom_role) : null;
    if (department_scope !== undefined) target.department_scope = department_scope ? String(department_scope) : null;
    if (campus_scope !== undefined) target.campus_scope = campus_scope ? String(campus_scope) : null;
    target.version = (target.version || 1) + 1;
    await target.save();

    await auditService.log('USER_PERMISSIONS_UPDATED', req.userEmail, req.userRole, {
      target_email: target.email,
      role: target.role,
      permissions_override: target.permissions_override,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'SECURITY', entityId: id, collegeId: tenant.collegeId });

    emitAdminDomainEvent('permission.changed', {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: 'user_permissions',
      resourceId: id,
      summary: { role: target.role, revokeSessions: true },
      targetEmails: [target.email],
    });

    res.json({ success: true, user_id: id, role: target.role, permissions_override: target.permissions_override });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:UpdateUserPerms');
  }
});

// ─── Audit Trail CSV Export (Read-only, append-only) ──────────────────
router.get('/audit-logs/export', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const sysFilter = !tenant.isSuperAdmin && tenant.collegeId ? { 'details.college_id': tenant.collegeId } : {};
    const logs = await SystemAuditLog.find(sysFilter).sort({ created_at: -1 }).limit(1000).lean();

    const headers = ['Timestamp', 'Module', 'Action', 'Actor', 'Role', 'Entity ID', 'IP Address'];
    const lines = [headers.map(csvCell).join(',')];
    for (const l of logs) {
      lines.push([
        l.created_at ? new Date(l.created_at).toISOString() : '',
        l.module,
        l.action,
        l.actor_email,
        l.role,
        l.entity_id || '',
        l.ip_address || '',
      ].map(csvCell).join(','));
    }
    res.setHeader('Content-disposition', `attachment; filename=audit_trail_${new Date().toISOString().slice(0, 10)}.csv`);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.send(lines.join('\n'));
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ExportAuditLogs');
  }
});

// ─── Institutional Report Management Centre ───────────────────────────
router.get('/reports/jobs', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = tenant.collegeId ? { college_id: tenant.collegeId } : {};
    const jobs = await ReportJob.find(filter).select('-rows').sort({ created_at: -1 }).limit(50).lean();
    res.json({ success: true, jobs: jobs.map((j) => ({ ...j, id: j._id.toString(), _id: undefined })) });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ListReports');
  }
});

router.post('/reports/generate', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    if (!tenant.collegeId && !tenant.isSuperAdmin) return res.status(400).json({ detail: 'Institution required.' });
    const category = String(req.body?.category || 'student_attendance');
    const format = ['csv', 'excel', 'html', 'json'].includes(req.body?.format) ? req.body.format : 'csv';
    const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};

    let headers = [];
    let rows = [];
    const students = await User.find(buildTenantUserFilter(tenant, { role: 'student' }), 'email full_name student_id department semester section').lean();
    const studentEmails = students.map((s) => s.email.toLowerCase());

    if (category === 'student_attendance' || category === 'attendance_shortage') {
      const agg = studentEmails.length
        ? await Attendance.aggregate([
            { $match: { student_email: { $in: studentEmails } } },
            { $group: { _id: '$student_email', total: { $sum: 1 }, present: { $sum: { $cond: [{ $in: ['$status', ['Present', 'Late', 'Excused']] }, 1, 0] } } } },
          ])
        : [];
      const map = new Map(agg.map((a) => [a._id, a]));
      const threshold = tenant.collegeDoc?.attendance_policy?.min_percentage ?? 75;
      headers = ['Student Name', 'Email', 'Reg ID', 'Department', 'Attended', 'Conducted', 'Percentage'];
      for (const s of students) {
        const m = map.get(s.email.toLowerCase()) || { total: 0, present: 0 };
        const pct = m.total > 0 ? Math.round((m.present / m.total) * 1000) / 10 : 0;
        if (category === 'attendance_shortage' && (m.total === 0 || pct >= threshold)) continue;
        rows.push([s.full_name, s.email, s.student_id || '', s.department || '', m.present, m.total, `${pct}%`]);
      }
    } else if (category === 'approved_leave') {
      const leaves = await Leave.find({ ...(studentEmails.length ? { user_id: { $in: studentEmails } } : { _id: null }), status: 'Approved' }).lean();
      headers = ['Student', 'Category', 'Start Date', 'End Date', 'Reason', 'Reviewed By'];
      rows = leaves.map((l) => [l.user_id, l.category || 'Academic', l.start_date, l.end_date, l.reason, l.reviewed_by || '']);
    } else if (category === 'attendance_disputes') {
      const disputes = await AttendanceDispute.find(studentEmails.length ? { student_email: { $in: studentEmails } } : { _id: null }).lean();
      headers = ['Student', 'Subject', 'Requested Status', 'Status', 'Reason', 'Resolved By'];
      rows = disputes.map((d) => [d.student_email, d.subject || '', d.requested_status, d.status, d.reason, d.resolved_by || '']);
    } else if (category === 'security_incidents') {
      const sec = await SecurityLog.find(tenant.collegeId ? { college_id: tenant.collegeId } : {}).sort({ timestamp: -1 }).limit(200).lean();
      headers = ['Timestamp', 'Location', 'Type', 'Severity', 'Status', 'Assigned To'];
      rows = sec.map((s) => [s.timestamp ? new Date(s.timestamp).toISOString() : '', s.location, s.type, s.severity, s.status, s.assigned_to || '']);
    } else if (category === 'device_activity') {
      const devs = await CampusDevice.find(tenant.collegeId ? { college_id: tenant.collegeId } : {}).lean();
      headers = ['Device ID', 'Name', 'Type', 'Campus', 'Room', 'Status', 'Last Heartbeat'];
      rows = devs.map((d) => [d.device_id, d.name, d.device_type, d.campus, d.classroom || '', d.status, d.last_heartbeat ? new Date(d.last_heartbeat).toISOString() : 'Never']);
    } else {
      headers = ['Metric', 'Value'];
      rows = [['Students', students.length], ['Category', category]];
    }

    const job = await ReportJob.create({
      college_id: tenant.collegeId || 'global',
      requested_by: req.userEmail,
      category,
      format,
      filters,
      status: 'completed',
      record_count: rows.length,
      headers,
      rows: rows.slice(0, 500),
      summary: { total_rows: rows.length, generated_at: new Date().toISOString() },
      completed_at: new Date(),
    });

    await auditService.log('REPORT_GENERATED', req.userEmail, req.userRole, { report_id: job._id.toString(), category, format, record_count: rows.length, college_id: tenant.collegeId }, req.ip, { module: 'REPORT', entityId: job._id.toString(), collegeId: tenant.collegeId });
    res.status(201).json({ success: true, job: { ...job.toObject(), id: job._id.toString(), rows: job.rows.slice(0, 25) } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:GenerateReport');
  }
});

router.get('/reports/jobs/:id/download', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid report ID.' });
    const tenant = await resolveAdminTenant(req);
    const job = await ReportJob.findById(id).lean();
    if (!job) return res.status(404).json({ detail: 'Report not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && job.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });

    const fmt = String(req.query.format || job.format || 'csv').toLowerCase();
    if (fmt === 'json') return res.json({ success: true, report: job });
    const sep = fmt === 'excel' ? '\t' : ',';
    const ext = fmt === 'excel' ? 'xls' : 'csv';
    const lines = [(job.headers || []).map(csvCell).join(sep)];
    for (const r of job.rows || []) {
      lines.push((Array.isArray(r) ? r : []).map(csvCell).join(sep));
    }
    res.setHeader('Content-disposition', `attachment; filename=${job.category}_${id}.${ext}`);
    res.set('Content-Type', fmt === 'excel' ? 'application/vnd.ms-excel' : 'text/csv; charset=utf-8');
    res.send(lines.join('\n'));
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:DownloadReport');
  }
});

router.delete('/reports/jobs/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid report ID.' });
    const tenant = await resolveAdminTenant(req);
    const job = await ReportJob.findById(id).lean();
    if (!job) return res.status(404).json({ detail: 'Report not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && job.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });
    await ReportJob.findByIdAndDelete(id);
    res.json({ success: true });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:DeleteReport');
  }
});

// ─── Data Governance Requests ─────────────────────────────────────────
router.get('/governance/requests', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = tenant.collegeId ? { college_id: tenant.collegeId } : {};
    const requests = await DataGovernanceRequest.find(filter).sort({ created_at: -1 }).limit(100).lean();
    res.json({ success: true, requests: requests.map((r) => ({ ...r, id: r._id.toString(), _id: undefined })) });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ListGovRequests');
  }
});

router.post('/governance/requests', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const { request_type, target_email, reason } = req.body || {};
    if (!request_type || !target_email) return res.status(400).json({ detail: 'request_type and target_email are required.' });
    const target = await User.findOne({ email: String(target_email).trim().toLowerCase() }).lean();
    if (!target) return res.status(404).json({ detail: 'Target user not found.' });
    if (!isSameTenant(tenant, target)) return res.status(403).json({ detail: 'Forbidden.' });

    const deps = await evaluateDependencies('user', target._id.toString(), tenant);
    const doc = await DataGovernanceRequest.create({
      college_id: tenant.collegeId || target.college_id || 'global',
      request_type,
      target_email: target.email.toLowerCase(),
      target_role: target.role,
      requested_by: req.userEmail,
      reason: String(reason || '').slice(0, 500),
      dependency_snapshot: deps.summary || {},
    });
    res.status(201).json({ success: true, request: { ...doc.toObject(), id: doc._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:CreateGovRequest');
  }
});

router.post('/governance/requests/:id/review', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid request ID.' });
    const { decision, notes } = req.body || {};
    if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ detail: 'decision must be approved or rejected.' });
    const tenant = await resolveAdminTenant(req);
    const reqDoc = await DataGovernanceRequest.findById(id);
    if (!reqDoc) return res.status(404).json({ detail: 'Governance request not found.' });
    if (!tenant.isSuperAdmin && tenant.collegeId && reqDoc.college_id !== tenant.collegeId) return res.status(403).json({ detail: 'Forbidden.' });

    reqDoc.status = decision;
    reqDoc.reviewed_by = req.userEmail;
    reqDoc.review_notes = String(notes || '').slice(0, 500);
    reqDoc.reviewed_at = new Date();
    if (decision === 'approved' && reqDoc.request_type === 'biometric_erasure') {
      await BiometricProfile.deleteMany({ user_email: reqDoc.target_email });
      await User.updateOne({ email: reqDoc.target_email }, { $set: { biometric_registered: false } });
      reqDoc.status = 'completed';
      reqDoc.completed_at = new Date();
    }
    await reqDoc.save();
    await auditService.log('GOVERNANCE_REQUEST_REVIEWED', req.userEmail, req.userRole, { request_id: id, decision, target_email: reqDoc.target_email, college_id: tenant.collegeId }, req.ip, { module: 'GOVERNANCE', entityId: id, collegeId: tenant.collegeId });
    res.json({ success: true, request: { ...reqDoc.toObject(), id: reqDoc._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ReviewGovRequest');
  }
});

// ─── Nexa AI Administration ───────────────────────────────────────────
router.get('/nexa/admin-config', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const tenantUsers = await User.find(buildTenantUserFilter(tenant), 'email').distinct('email');
    const [pendingConfirmations, usageCount] = await Promise.all([
      AIActionConfirmation.find({ user_email: { $in: tenantUsers }, status: 'pending' }).sort({ created_at: -1 }).limit(20).lean(),
      AIUsageRecord.countDocuments({ user_email: { $in: tenantUsers } }),
    ]);
    res.json({
      success: true,
      nexa_config: tenant.collegeDoc?.nexa_config || { enabled: true, allowed_tools: [], max_daily_queries_per_user: 50, require_confirmation_for_drafts: true },
      usage_queries: usageCount,
      pending_confirmations: pendingConfirmations.map((c) => ({ ...c, id: c._id.toString(), _id: undefined })),
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:NexaConfig');
  }
});

router.put('/nexa/admin-config', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    if (!tenant.collegeId) return res.status(400).json({ detail: 'Institution required.' });
    const setFields = {};
    if (typeof req.body.enabled === 'boolean') setFields['nexa_config.enabled'] = req.body.enabled;
    if (Array.isArray(req.body.allowed_tools)) setFields['nexa_config.allowed_tools'] = req.body.allowed_tools.map(String);
    if (req.body.max_daily_queries_per_user !== undefined) setFields['nexa_config.max_daily_queries_per_user'] = Math.max(1, Math.min(1000, Number(req.body.max_daily_queries_per_user) || 50));
    if (typeof req.body.require_confirmation_for_drafts === 'boolean') setFields['nexa_config.require_confirmation_for_drafts'] = req.body.require_confirmation_for_drafts;

    const updated = await College.findByIdAndUpdate(tenant.collegeId, { $set: setFields }, { returnDocument: 'after' }).lean();
    await auditService.log('NEXA_POLICY_UPDATED', req.userEmail, req.userRole, { setFields, college_id: tenant.collegeId }, req.ip, { module: 'AI', entityId: tenant.collegeId, collegeId: tenant.collegeId });
    res.json({ success: true, nexa_config: updated.nexa_config });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:UpdateNexaConfig');
  }
});

module.exports = router;
