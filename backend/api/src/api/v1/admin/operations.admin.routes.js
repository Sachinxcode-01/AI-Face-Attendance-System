'use strict';

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const crypto = require('crypto');

const Announcement = require('../../../models/Announcement');
const Notification = require('../../../models/Notification');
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
const EmailService = require('../../../services/emailService');
const reportInternalError = require('../../../utils/httpError');

const ADMIN_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
const WRITE_ROLES = ['admin', 'super_admin', 'principal'];
const rolePermLocks = new Map();

async function requireResolvedTenant(req, res) {
  const tenant = await resolveAdminTenant(req);
  if (!tenant.isSuperAdmin && !tenant.collegeId) {
    res.status(403).json({ detail: 'Institution assignment is required for administrative access.' });
    return null;
  }
  return tenant;
}

async function withRolePermLock(key, fn) {
  const prev = rolePermLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  rolePermLocks.set(key, current);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (rolePermLocks.get(key) === current) rolePermLocks.delete(key);
  }
}

function escapeHtml(val) {
  return String(val === null || val === undefined ? '' : val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const emails = await User.find(buildTenantUserFilter(tenant), 'email').distinct('email');
    const filter = tenant.isSuperAdmin && !tenant.collegeId && !tenant.collegeName ? {} : { user_email: { $in: emails } };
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const delivery = await NotificationDelivery.findById(id);
    if (!delivery) return res.status(404).json({ detail: 'Delivery record not found.' });

    const [notif, targetUser] = await Promise.all([
      Notification.findById(delivery.notification_id).lean(),
      User.findOne({ email: String(delivery.user_email || '').toLowerCase() }, 'email college college_id').lean(),
    ]);

    if (!tenant.isSuperAdmin) {
      const ownsViaUser = targetUser ? isSameTenant(tenant, targetUser) : false;
      const ownsViaNotif = Boolean(
        notif && ((notif.college_id && notif.college_id === tenant.collegeId) || notif.extra_data?.college_id === tenant.collegeId)
      );
      if (!ownsViaUser && !ownsViaNotif) {
        return res.status(403).json({ detail: 'Forbidden.' });
      }
    }

    if (!notif) {
      delivery.status = 'FAILED';
      delivery.error_message = 'Original notification no longer exists.';
      await delivery.save();
      return res.status(404).json({ detail: 'Original notification not found.' });
    }

    if (delivery.channel === 'EMAIL') {
      const subject = `SmartFace Alert: ${notif.title}`;
      const textBody = `${notif.title}\n\n${notif.message}\n\nPriority: ${notif.priority || 'Info'}\nCategory: ${notif.type || 'general'}`;
      const sendRes = await EmailService.sendEmail(delivery.user_email, subject, textBody, null);
      if (sendRes?.success) {
        delivery.status = 'SENT';
        delivery.delivered_at = new Date();
        delivery.error_message = null;
      } else {
        delivery.status = 'FAILED';
        delivery.error_message = String(sendRes?.message || 'Email retry delivery failed').slice(0, 500);
      }
      await delivery.save();
      if (delivery.status === 'FAILED') {
        return res.status(502).json({
          success: false,
          detail: delivery.error_message,
          delivery: { ...delivery.toObject(), id: delivery._id.toString() },
        });
      }
      return res.json({ success: true, delivery: { ...delivery.toObject(), id: delivery._id.toString() } });
    }

    if (delivery.channel === 'IN_APP') {
      const notifPayload = { ...notif, id: notif._id.toString(), _id: undefined };
      await notificationService.sendPersonalMessage(delivery.user_email, notifPayload);
      delivery.status = 'DELIVERED';
      delivery.delivered_at = new Date();
      delivery.error_message = null;
      await delivery.save();
      return res.json({ success: true, delivery: { ...delivery.toObject(), id: delivery._id.toString() } });
    }

    delivery.status = 'FAILED';
    delivery.error_message = `Retry not supported for channel ${delivery.channel}.`;
    await delivery.save();
    return res.status(501).json({
      success: false,
      detail: delivery.error_message,
      delivery: { ...delivery.toObject(), id: delivery._id.toString() },
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:RetryDelivery');
  }
});

router.put('/notifications/policy', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const dev = await CampusDevice.findById(id);
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && (!dev.college_id || dev.college_id !== tenant.collegeId)) return res.status(403).json({ detail: 'Forbidden.' });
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const dev = await CampusDevice.findById(id).select('-credential_hash').lean();
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && (!dev.college_id || dev.college_id !== tenant.collegeId)) return res.status(403).json({ detail: 'Forbidden.' });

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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const dev = await CampusDevice.findById(id);
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && (!dev.college_id || dev.college_id !== tenant.collegeId)) return res.status(403).json({ detail: 'Forbidden.' });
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const dev = await CampusDevice.findById(id);
    if (!dev) return res.status(404).json({ detail: 'Device not found.' });
    if (!tenant.isSuperAdmin && (!dev.college_id || dev.college_id !== tenant.collegeId)) return res.status(403).json({ detail: 'Forbidden.' });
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const initialTarget = await User.findById(id);
    if (!initialTarget) return res.status(404).json({ detail: 'User not found.' });
    if (!isSameTenant(tenant, initialTarget)) return res.status(403).json({ detail: 'Forbidden.' });
    if (initialTarget.email.toLowerCase() === req.userEmail.toLowerCase()) {
      return res.status(403).json({ detail: 'Forbidden: Self-escalation or self-permission modification is blocked.' });
    }

    const { role, permissions_override, custom_role, department_scope, campus_scope } = req.body || {};
    const callerPerms = new Set(ROLE_PERMISSIONS[req.userRole] || []);

    if (role !== undefined) {
      const nextRole = String(role).trim().toLowerCase();
      if (!tenant.isSuperAdmin && ['super_admin', 'admin'].includes(nextRole) && initialTarget.role !== nextRole) {
        return res.status(403).json({ detail: 'Forbidden: Institutional admins cannot grant admin or super_admin roles.' });
      }
    }

    if (Array.isArray(permissions_override)) {
      const forbidden = permissions_override.filter((p) => PLATFORM_PROTECTED_PERMISSIONS.has(p) || (!tenant.isSuperAdmin && !callerPerms.has(p)));
      if (forbidden.length > 0) {
        return res.status(403).json({ detail: `Forbidden: Cannot grant unauthorised permission(s): ${forbidden.join(', ')}` });
      }
    }

    let resolvedCustomRoleName;
    if (custom_role !== undefined) {
      if (custom_role) {
        const cleanCustomRole = String(custom_role).trim().toLowerCase();
        const roleCollege = tenant.collegeDoc || (initialTarget.college_id ? await College.findById(initialTarget.college_id).lean() : null);
        const matchedRole = (roleCollege?.custom_roles || []).find(
          (r) => String(r.name || '').toLowerCase() === cleanCustomRole && r.status !== 'archived'
        );
        if (!matchedRole) {
          return res.status(400).json({ detail: 'Unknown or inactive custom_role for this institution.' });
        }
        if (!tenant.isSuperAdmin && ['super_admin', 'admin'].includes(String(matchedRole.base_role || '').toLowerCase())) {
          return res.status(403).json({ detail: 'Forbidden: Cannot assign an admin custom role.' });
        }
        const rolePerms = Array.isArray(matchedRole.permissions) ? matchedRole.permissions.map(String) : [];
        const forbiddenRolePerms = rolePerms.filter((p) => PLATFORM_PROTECTED_PERMISSIONS.has(p) || (!tenant.isSuperAdmin && !callerPerms.has(p)));
        if (forbiddenRolePerms.length > 0) {
          return res.status(403).json({ detail: `Forbidden: custom_role delegates unauthorised permission(s): ${forbiddenRolePerms.join(', ')}` });
        }
        resolvedCustomRoleName = matchedRole.name;
      } else {
        resolvedCustomRoleName = null;
      }
    }

    const lockKey = tenant.collegeId || (initialTarget.college_id ? String(initialTarget.college_id) : 'global');
    const result = await withRolePermLock(lockKey, async () => {
      const target = await User.findById(id);
      if (!target) return { status: 404, body: { detail: 'User not found.' } };
      if (!isSameTenant(tenant, target)) return { status: 403, body: { detail: 'Forbidden.' } };

      if (role !== undefined) {
        const nextRole = String(role).trim().toLowerCase();
        if (!tenant.isSuperAdmin && ['super_admin', 'admin'].includes(nextRole) && target.role !== nextRole) {
          return { status: 403, body: { detail: 'Forbidden: Institutional admins cannot grant admin or super_admin roles.' } };
        }
        if (target.role === 'admin' && nextRole !== 'admin') {
          const otherAdmins = await User.countDocuments(buildTenantUserFilter(tenant, { role: 'admin', account_status: 'active', _id: { $ne: target._id } }));
          if (otherAdmins === 0) {
            return { status: 409, body: { detail: 'Cannot remove or demote the institution\'s final active administrator.' } };
          }
        }
        target.role = nextRole;
      }

      if (Array.isArray(permissions_override)) {
        target.permissions_override = [...new Set(permissions_override.map(String))];
      }
      if (custom_role !== undefined) target.custom_role = resolvedCustomRoleName;
      if (department_scope !== undefined) target.department_scope = department_scope ? String(department_scope) : null;
      if (campus_scope !== undefined) target.campus_scope = campus_scope ? String(campus_scope) : null;
      target.version = (target.version || 1) + 1;
      await target.save();
      return { status: 200, target };
    });

    if (result.status !== 200) {
      return res.status(result.status).json(result.body);
    }
    const { target } = result;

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

    res.json({ success: true, user_id: id, role: target.role, permissions_override: target.permissions_override, custom_role: target.custom_role });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:UpdateUserPerms');
  }
});

// ─── Audit Trail CSV Export (Read-only, append-only) ──────────────────
router.get('/audit-logs/export', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const sysFilter = tenant.isSuperAdmin && !tenant.collegeId ? {} : { 'details.college_id': tenant.collegeId };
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const filter = tenant.isSuperAdmin && !tenant.collegeId ? {} : { college_id: tenant.collegeId };
    const jobs = await ReportJob.find(filter).select('-rows').sort({ created_at: -1 }).limit(50).lean();
    res.json({ success: true, jobs: jobs.map((j) => ({ ...j, id: j._id.toString(), _id: undefined })) });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ListReports');
  }
});

router.post('/reports/generate', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const category = String(req.body?.category || 'student_attendance');
    const IMPLEMENTED_REPORT_CATEGORIES = new Set([
      'student_attendance',
      'attendance_shortage',
      'approved_leave',
      'attendance_disputes',
      'security_incidents',
      'device_activity',
      'audit_records',
      'academic_enrolment',
    ]);
    if (!IMPLEMENTED_REPORT_CATEGORIES.has(category)) {
      return res.status(400).json({ detail: `Unsupported or unimplemented report category: ${category}` });
    }
    const format = ['csv', 'excel', 'html', 'json'].includes(req.body?.format) ? req.body.format : 'csv';
    const filters = req.body?.filters && typeof req.body.filters === 'object' ? req.body.filters : {};

    const studentFilterExtra = { role: 'student' };
    if (filters.department && String(filters.department).trim() && filters.department !== 'all') {
      studentFilterExtra.department = String(filters.department).trim();
    }
    if (filters.course && String(filters.course).trim() && filters.course !== 'all') {
      studentFilterExtra.course = String(filters.course).trim();
    }
    if (filters.section && String(filters.section).trim() && filters.section !== 'all') {
      studentFilterExtra.section = String(filters.section).trim();
    }
    if (filters.semester && String(filters.semester).trim() && filters.semester !== 'all') {
      studentFilterExtra.semester = String(filters.semester).trim();
    }

    const fromDate = (filters.start_date || filters.from) ? new Date(String(filters.start_date || filters.from)) : null;
    const toDate = (filters.end_date || filters.to) ? new Date(String(filters.end_date || filters.to)) : null;
    if ((fromDate && Number.isNaN(fromDate.getTime())) || (toDate && Number.isNaN(toDate.getTime()))) {
      return res.status(400).json({ detail: 'Invalid report date filter.' });
    }
    if (toDate) toDate.setHours(23, 59, 59, 999);
    const dateRangeQuery = {};
    if (fromDate) dateRangeQuery.$gte = fromDate;
    if (toDate) dateRangeQuery.$lte = toDate;
    const hasDateRange = Boolean(fromDate || toDate);

    let headers = [];
    let rows = [];
    const students = await User.find(buildTenantUserFilter(tenant, studentFilterExtra), 'email full_name student_id department course semester section account_status').lean();
    const studentEmails = students.map((s) => s.email.toLowerCase());

    if (category === 'student_attendance' || category === 'attendance_shortage') {
      const attMatch = { student_email: { $in: studentEmails } };
      if (hasDateRange) attMatch.timestamp = dateRangeQuery;
      if (filters.subject && String(filters.subject).trim() && filters.subject !== 'all') {
        attMatch.subject = String(filters.subject).trim();
      }
      const agg = studentEmails.length
        ? await Attendance.aggregate([
            { $match: attMatch },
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
      const leaveQuery = { ...(studentEmails.length ? { user_id: { $in: studentEmails } } : { _id: null }), status: 'Approved' };
      if (hasDateRange) leaveQuery.created_at = dateRangeQuery;
      const leaves = await Leave.find(leaveQuery).lean();
      headers = ['Student', 'Category', 'Start Date', 'End Date', 'Reason', 'Reviewed By'];
      rows = leaves.map((l) => [l.user_id, l.category || 'Academic', l.start_date, l.end_date, l.reason, l.reviewed_by || '']);
    } else if (category === 'attendance_disputes') {
      const disputeQuery = studentEmails.length ? { student_email: { $in: studentEmails } } : { _id: null };
      if (hasDateRange) disputeQuery.created_at = dateRangeQuery;
      if (filters.subject && String(filters.subject).trim() && filters.subject !== 'all') {
        disputeQuery.subject = String(filters.subject).trim();
      }
      const disputes = await AttendanceDispute.find(disputeQuery).lean();
      headers = ['Student', 'Subject', 'Requested Status', 'Status', 'Reason', 'Resolved By'];
      rows = disputes.map((d) => [d.student_email, d.subject || '', d.requested_status, d.status, d.reason, d.resolved_by || '']);
    } else if (category === 'security_incidents') {
      const secQuery = tenant.collegeId ? { college_id: tenant.collegeId } : {};
      if (hasDateRange) secQuery.timestamp = dateRangeQuery;
      const sec = await SecurityLog.find(secQuery).sort({ timestamp: -1 }).limit(200).lean();
      headers = ['Timestamp', 'Location', 'Type', 'Severity', 'Status', 'Assigned To'];
      rows = sec.map((s) => [s.timestamp ? new Date(s.timestamp).toISOString() : '', s.location, s.type, s.severity, s.status, s.assigned_to || '']);
    } else if (category === 'device_activity') {
      const devQuery = tenant.collegeId ? { college_id: tenant.collegeId } : {};
      if (filters.campus && String(filters.campus).trim() && filters.campus !== 'all') devQuery.campus = String(filters.campus).trim();
      const devs = await CampusDevice.find(devQuery).lean();
      headers = ['Device ID', 'Name', 'Type', 'Campus', 'Room', 'Status', 'Last Heartbeat'];
      rows = devs.map((d) => [d.device_id, d.name, d.device_type, d.campus, d.classroom || '', d.status, d.last_heartbeat ? new Date(d.last_heartbeat).toISOString() : 'Never']);
    } else if (category === 'audit_records') {
      const auditQuery = tenant.collegeId ? { 'details.college_id': tenant.collegeId } : {};
      if (hasDateRange) auditQuery.created_at = dateRangeQuery;
      const logs = await SystemAuditLog.find(auditQuery).sort({ created_at: -1 }).limit(500).lean();
      headers = ['Timestamp', 'Module', 'Action', 'Actor', 'Role', 'Entity ID'];
      rows = logs.map((l) => [l.created_at ? new Date(l.created_at).toISOString() : '', l.module || '', l.action || '', l.actor_email || '', l.role || '', l.entity_id || '']);
    } else if (category === 'academic_enrolment') {
      headers = ['Student Name', 'Email', 'Reg ID', 'Department', 'Course', 'Section', 'Semester', 'Status'];
      rows = students.map((s) => [s.full_name, s.email, s.student_id || '', s.department || '', s.course || '', s.section || '', s.semester || '', s.account_status || 'active']);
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
      rows,
      summary: { total_rows: rows.length, generated_at: new Date().toISOString() },
      completed_at: new Date(),
    });

    await auditService.log('REPORT_GENERATED', req.userEmail, req.userRole, { report_id: job._id.toString(), category, format, record_count: rows.length, college_id: tenant.collegeId }, req.ip, { module: 'REPORT', entityId: job._id.toString(), collegeId: tenant.collegeId });
    res.status(201).json({ success: true, job: { ...job.toObject(), id: job._id.toString(), rows: (job.rows || []).slice(0, 25) } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:GenerateReport');
  }
});

router.get('/reports/jobs/:id/download', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid report ID.' });
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const job = await ReportJob.findById(id).lean();
    if (!job) return res.status(404).json({ detail: 'Report not found.' });
    if (!tenant.isSuperAdmin && (!job.college_id || job.college_id !== tenant.collegeId)) return res.status(403).json({ detail: 'Forbidden.' });

    const fmt = String(req.query.format || job.format || 'csv').toLowerCase();
    if (fmt === 'json') return res.json({ success: true, report: job });
    const safeCat = String(job.category || 'report').replace(/[^a-z0-9_-]/gi, '_');
    if (fmt === 'html') {
      const th = (job.headers || []).map((h) => `<th>${escapeHtml(h)}</th>`).join('');
      const bodyRows = (job.rows || [])
        .map((r) => `<tr>${(Array.isArray(r) ? r : []).map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
        .join('');
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(job.category)}</title><style>body{font-family:system-ui,sans-serif;padding:24px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:6px 10px;text-align:left;font-size:13px}th{background:#f3f4f6}</style></head><body><h1>${escapeHtml(job.category)}</h1><table><thead><tr>${th}</tr></thead><tbody>${bodyRows}</tbody></table></body></html>`;
      res.setHeader('Content-disposition', `attachment; filename=${safeCat}_${id}.html`);
      res.set('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }
    const sep = fmt === 'excel' ? '\t' : ',';
    const ext = fmt === 'excel' ? 'xls' : 'csv';
    const lines = [(job.headers || []).map(csvCell).join(sep)];
    for (const r of job.rows || []) {
      lines.push((Array.isArray(r) ? r : []).map(csvCell).join(sep));
    }
    res.setHeader('Content-disposition', `attachment; filename=${safeCat}_${id}.${ext}`);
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const job = await ReportJob.findById(id).lean();
    if (!job) return res.status(404).json({ detail: 'Report not found.' });
    if (!tenant.isSuperAdmin && (!job.college_id || job.college_id !== tenant.collegeId)) return res.status(403).json({ detail: 'Forbidden.' });
    await ReportJob.findByIdAndDelete(id);
    res.json({ success: true });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:DeleteReport');
  }
});

// ─── Data Governance Requests ─────────────────────────────────────────
router.get('/governance/requests', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
    const filter = tenant.isSuperAdmin && !tenant.collegeId ? {} : { college_id: tenant.collegeId };
    const requests = await DataGovernanceRequest.find(filter).sort({ created_at: -1 }).limit(100).lean();
    res.json({ success: true, requests: requests.map((r) => ({ ...r, id: r._id.toString(), _id: undefined })) });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ListGovRequests');
  }
});

router.post('/governance/requests', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;

    const existing = await DataGovernanceRequest.findById(id).lean();
    if (!existing) return res.status(404).json({ detail: 'Governance request not found.' });
    if (!tenant.isSuperAdmin && (!existing.college_id || existing.college_id !== tenant.collegeId)) {
      return res.status(403).json({ detail: 'Forbidden.' });
    }
    if (!['pending', 'failed'].includes(existing.status)) {
      return res.status(409).json({ detail: `Governance request is already ${existing.status} and cannot be re-reviewed.` });
    }

    const reviewNotes = String(notes || '').slice(0, 500);
    const scopeFilter = {
      _id: id,
      status: { $in: ['pending', 'failed'] },
      ...(!tenant.isSuperAdmin ? { college_id: tenant.collegeId } : {}),
    };

    if (decision === 'approved' && existing.request_type === 'biometric_erasure') {
      const claimed = await DataGovernanceRequest.findOneAndUpdate(
        scopeFilter,
        {
          $set: {
            status: 'processing',
            reviewed_by: req.userEmail,
            review_notes: reviewNotes,
            reviewed_at: new Date(),
          },
        },
        { returnDocument: 'after' }
      );
      if (!claimed) {
        return res.status(409).json({ detail: 'Governance request was already claimed or processed concurrently.' });
      }

      try {
        const targetUser = await User.findOne({ email: claimed.target_email }, 'email college college_id').lean();
        const requestScope = { isSuperAdmin: tenant.isSuperAdmin, collegeId: claimed.college_id, collegeName: tenant.collegeName };
        if (!targetUser || !isSameTenant(requestScope, targetUser)) {
          claimed.status = 'failed';
          claimed.review_notes = 'Aborted: target user is no longer affiliated with the request institution.';
          await claimed.save();
          return res.status(409).json({ detail: claimed.review_notes, request: { ...claimed.toObject(), id: claimed._id.toString() } });
        }

        await BiometricProfile.deleteMany({ user_email: claimed.target_email });
        await User.updateOne({ _id: targetUser._id }, { $set: { biometric_registered: false } });
        claimed.status = 'completed';
        claimed.completed_at = new Date();
        await claimed.save();

        await auditService.log('GOVERNANCE_REQUEST_REVIEWED', req.userEmail, req.userRole, { request_id: id, decision, target_email: claimed.target_email, college_id: tenant.collegeId }, req.ip, { module: 'GOVERNANCE', entityId: id, collegeId: tenant.collegeId });
        return res.json({ success: true, request: { ...claimed.toObject(), id: claimed._id.toString() } });
      } catch (execErr) {
        claimed.status = 'failed';
        claimed.review_notes = String(execErr?.message || 'Biometric erasure execution failed').slice(0, 500);
        await claimed.save().catch(() => {});
        return reportInternalError(res, execErr, 'AdminOps:ReviewGovRequest:BiometricErasure');
      }
    }

    const updated = await DataGovernanceRequest.findOneAndUpdate(
      scopeFilter,
      {
        $set: {
          status: decision,
          reviewed_by: req.userEmail,
          review_notes: reviewNotes,
          reviewed_at: new Date(),
        },
      },
      { returnDocument: 'after' }
    );
    if (!updated) {
      return res.status(409).json({ detail: 'Governance request was already processed concurrently.' });
    }
    await auditService.log('GOVERNANCE_REQUEST_REVIEWED', req.userEmail, req.userRole, { request_id: id, decision, target_email: updated.target_email, college_id: tenant.collegeId }, req.ip, { module: 'GOVERNANCE', entityId: id, collegeId: tenant.collegeId });
    res.json({ success: true, request: { ...updated.toObject(), id: updated._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminOps:ReviewGovRequest');
  }
});

// ─── Nexa AI Administration ───────────────────────────────────────────
router.get('/nexa/admin-config', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
    const tenant = await requireResolvedTenant(req, res);
    if (!tenant) return;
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
