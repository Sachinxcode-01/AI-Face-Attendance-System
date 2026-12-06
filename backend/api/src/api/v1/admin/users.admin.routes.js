'use strict';

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const crypto = require('crypto');

const User = require('../../../models/User');
const UserSession = require('../../../models/UserSession');
const Invitation = require('../../../models/Invitation');
const Subject = require('../../../models/Subject');
const Section = require('../../../models/Section');
const Session = require('../../../models/Session');
const Attendance = require('../../../models/Attendance');
const Leave = require('../../../models/Leave');
const AttendanceDispute = require('../../../models/AttendanceDispute');
const SystemAuditLog = require('../../../models/SystemAuditLog');
const GuardianRelationship = require('../../../models/GuardianRelationship');
const GuardianInvitation = require('../../../models/GuardianInvitation');

const { authenticate, requireRole } = require('../../../middleware/auth');
const { resolveAdminTenant, buildTenantUserFilter, isSameTenant } = require('../../../utils/tenantScope');
const { ROLE_HIERARCHY } = require('../../../shared/security/rbac');
const auditService = require('../../../services/auditService');
const EmailService = require('../../../services/emailService');
const guardianService = require('../../../services/guardianService');
const { getStudentAttendanceSummary } = require('../../../services/studentAttendanceService');
const { evaluateDependencies } = require('../../../modules/admin/dependency.service');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../../../modules/admin/interconnection.service');
const usersModule = require('../../../modules/users');
const academicsModule = require('../../../modules/academics');
const reportInternalError = require('../../../utils/httpError');

const ADMIN_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
const WRITE_ROLES = ['admin', 'super_admin', 'principal'];

// ─── GET /dependencies/:type/:id ──────────────────────────────────────
router.get('/dependencies/:type/:id', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await academicsModule.inspectAcademicDependencies(req.params.type, req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid resource ID.' });
    if (deps.unsupportedType) return res.status(400).json({ detail: 'Unsupported resource type.' });
    if (!deps.found) return res.status(404).json({ detail: 'Resource not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden: Cross-institution access denied.' });
    res.json({ success: true, ...deps });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Dependencies');
  }
});

// ─── Enterprise User Centre Endpoints (Literals BEFORE :id routes!) ───
router.get('/users/import/template', authenticate, requireRole(ADMIN_ROLES), (req, res) => {
  const tpl = usersModule.getImportTemplate(req.query.type || 'student');
  res.setHeader('Content-disposition', `attachment; filename=${tpl.filename}`);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.send(tpl.content);
});

router.post('/users/import/preview', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { users, csv_text, column_map, default_role } = req.body || {};
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.previewImport({
      users,
      csvText: csv_text,
      columnMap: column_map,
      defaultRole: default_role || 'student',
      tenant,
      callerRole: req.userRole,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:ImportPreview');
  }
});

router.post('/users/import/confirm', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { users, csv_text, column_map, default_role, send_invites } = req.body || {};
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.confirmImport({
      users,
      csvText: csv_text,
      columnMap: column_map,
      defaultRole: default_role || 'student',
      issueInvites: Boolean(send_invites),
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:ImportConfirm');
  }
});

router.get('/users/export', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const out = await usersModule.exportUsers({
      tenant,
      actorEmail: req.userEmail,
      actorRole: req.userRole,
      filters: req.query,
      format: req.query.format || 'csv',
      ip: req.ip,
    });
    res.setHeader('Content-disposition', `attachment; filename=${out.filename}`);
    res.set('Content-Type', out.mime);
    res.send(out.content);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:ExportGet');
  }
});

router.post('/users/export', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { filters = {}, user_ids = null, format = 'csv' } = req.body || {};
    const tenant = await resolveAdminTenant(req);
    const out = await usersModule.exportUsers({
      tenant,
      actorEmail: req.userEmail,
      actorRole: req.userRole,
      filters,
      userIds: user_ids,
      format,
      ip: req.ip,
    });
    res.setHeader('Content-disposition', `attachment; filename=${out.filename}`);
    res.set('Content-Type', out.mime);
    res.send(out.content);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:ExportPost');
  }
});

router.post('/users/bulk-update', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { user_ids, department, course, section, semester, academic_year, campus } = req.body || {};
    if (!Array.isArray(user_ids) || user_ids.length === 0) {
      return res.status(400).json({ detail: 'user_ids array is required.' });
    }
    const validIds = user_ids.filter((x) => mongoose.Types.ObjectId.isValid(x));
    const tenant = await resolveAdminTenant(req);
    const filter = buildTenantUserFilter(tenant, {
      _id: { $in: validIds },
      ...(req.userRole !== 'super_admin' ? { role: { $ne: 'super_admin' } } : {}),
    });
    const setFields = {};
    if (typeof department === 'string' && department.trim()) setFields.department = department.trim();
    if (typeof course === 'string' && course.trim()) setFields.course = course.trim();
    if (typeof section === 'string' && section.trim()) setFields.section = section.trim();
    if (semester !== undefined && String(semester).trim()) setFields.semester = String(semester).trim();
    if (typeof academic_year === 'string' && academic_year.trim()) setFields.academic_year = academic_year.trim();
    if (typeof campus === 'string' && campus.trim()) setFields.campus = campus.trim();
    if (Object.keys(setFields).length === 0) {
      return res.status(400).json({ detail: 'No valid update fields specified.' });
    }
    const result = await User.updateMany(filter, { $set: setFields, $inc: { version: 1 } });
    await auditService.log('USERS_BULK_UPDATED', req.userEmail, req.userRole, {
      modified_count: result.modifiedCount,
      updates: setFields,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ADMIN', collegeId: tenant.collegeId });
    res.json({ success: true, modified_count: result.modifiedCount });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:BulkUpdate');
  }
});

router.post('/users/bulk-archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { user_ids, reason } = req.body || {};
    if (!Array.isArray(user_ids) || user_ids.length === 0) {
      return res.status(400).json({ detail: 'user_ids array is required.' });
    }
    const tenant = await resolveAdminTenant(req);
    const outcomes = [];
    for (const id of user_ids) {
      const r = await usersModule.transitionMembershipStatus({
        id, targetStatus: 'archived', reason: reason || 'Bulk archival', tenant, actorEmail: req.userEmail, callerRole: req.userRole, ip: req.ip,
      });
      outcomes.push({ id, ok: r.status === 200, status: r.status, detail: r.body?.detail });
    }
    const modifiedCount = outcomes.filter((o) => o.ok).length;
    res.json({ success: modifiedCount === outcomes.length, partial_success: modifiedCount > 0 && modifiedCount < outcomes.length, modified_count: modifiedCount, outcomes });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:BulkArchive');
  }
});

router.post('/users/bulk-restore', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { user_ids, reason } = req.body || {};
    if (!Array.isArray(user_ids) || user_ids.length === 0) {
      return res.status(400).json({ detail: 'user_ids array is required.' });
    }
    const tenant = await resolveAdminTenant(req);
    const outcomes = [];
    for (const id of user_ids) {
      const r = await usersModule.transitionMembershipStatus({
        id, targetStatus: 'active', reason: reason || 'Bulk restoration', tenant, actorEmail: req.userEmail, callerRole: req.userRole, ip: req.ip,
      });
      outcomes.push({ id, ok: r.status === 200, status: r.status, detail: r.body?.detail });
    }
    const modifiedCount = outcomes.filter((o) => o.ok).length;
    res.json({ success: modifiedCount === outcomes.length, partial_success: modifiedCount > 0 && modifiedCount < outcomes.length, modified_count: modifiedCount, outcomes });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:BulkRestore');
  }
});

// ─── GET /users/:id, PATCH /users/:id, GET /users/:id/dependencies ────
router.get('/users/:id', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.getUserDetail({ id: req.params.id, tenant, callerRole: req.userRole });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:GetOne');
  }
});

router.patch('/users/:id', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod']), async (req, res) => {
  try {
    if (req.body?.assigned_subjects !== undefined || req.body?.assigned_sections !== undefined) {
      return res.status(400).json({ detail: 'Faculty subject and section assignments must use the dedicated /teachers/:id/assign endpoint.' });
    }
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.updateUserProfile({
      id: req.params.id,
      body: req.body,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      strictProfileSeparation: true,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:PatchProfile');
  }
});

router.get('/users/:id/dependencies', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const deps = await usersModule.inspectUserDependencies(req.params.id, tenant);
    if (deps.invalidId) return res.status(400).json({ detail: 'Invalid user ID.' });
    if (!deps.found) return res.status(404).json({ detail: 'User not found.' });
    if (deps.forbidden) return res.status(403).json({ detail: 'Forbidden: Cross-institution access denied.' });
    res.json({ success: true, ...deps });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:UserDependencies');
  }
});

router.post('/users/:id/recovery-request', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.initiatePasswordRecovery({
      id: req.params.id,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Recovery');
  }
});

router.post('/users/:id/suspend', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.transitionMembershipStatus({
      id: req.params.id,
      targetStatus: 'suspended',
      reason: req.body?.reason || 'Suspended by administrator',
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Suspend');
  }
});

router.post('/users/:id/reactivate', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.transitionMembershipStatus({
      id: req.params.id,
      targetStatus: 'active',
      reason: req.body?.reason || 'Reactivated by administrator',
      academicOverride: req.body?.academic_override || null,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Reactivate');
  }
});

router.get('/users/:id/sessions', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.listUserSessions({ id: req.params.id, tenant });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:ListSessions');
  }
});

router.post('/users/:id/revoke-session', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.revokeUserSessions({
      id: req.params.id,
      sessionId: req.body?.session_id || null,
      reason: req.body?.reason || 'Revoked by administrator',
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:RevokeSession');
  }
});

router.post('/users/:id/assign-role', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.assignOrRevokeRole({
      id: req.params.id,
      mode: 'assign',
      body: req.body,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:AssignRole');
  }
});

router.post('/users/:id/revoke-role', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.assignOrRevokeRole({
      id: req.params.id,
      mode: 'revoke',
      body: req.body,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:RevokeRole');
  }
});

// ─── POST /users/:id/invite & /users/:id/resend-invite ────────────────
async function handleUserInvite(req, res) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid user ID.' });
    const tenant = await resolveAdminTenant(req);
    const user = await User.findById(id);
    if (!user) return res.status(404).json({ detail: 'User not found.' });
    if (!isSameTenant(tenant, user)) return res.status(403).json({ detail: 'Forbidden: Cross-institution access denied.' });

    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const ttlHours = tenant.collegeDoc?.registration_policy?.invitation_expiry_hours || 72;
    const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000);

    await Invitation.updateMany(
      { email: user.email.toLowerCase(), status: 'pending' },
      { $set: { status: 'revoked' } }
    );
    await Invitation.create({
      token_hash: tokenHash,
      email: user.email.toLowerCase(),
      role: user.role === 'super_admin' ? 'admin' : user.role,
      college_id: user.college_id || tenant.collegeId || undefined,
      college_name: user.college || tenant.collegeName || undefined,
      department: user.department || undefined,
      invited_by: req.userEmail,
      status: 'pending',
      expires_at: expiresAt,
    });

    user.invited_at = new Date();
    user.invited_by = req.userEmail;
    await user.save();

    let emailSent = false;
    if (typeof EmailService?.sendInvitationEmail === 'function') {
      emailSent = await EmailService.sendInvitationEmail(user.email, user.full_name, rawToken, tenant.collegeName || 'SmartFace')
        .then((result) => Boolean(result && (typeof result === 'object' ? result.success !== false : result)))
        .catch(() => false);
    }

    await auditService.log('USER_INVITED', req.userEmail, req.userRole, {
      target_email: user.email,
      target_role: user.role,
      email_sent: emailSent,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ADMIN', entityId: id, collegeId: tenant.collegeId });

    res.json({
      success: true,
      email: user.email,
      expires_at: expiresAt.toISOString(),
      email_dispatched: emailSent,
      invitation_token: process.env.NODE_ENV === 'test' ? rawToken : undefined,
      message: `Invitation issued for ${user.email}.`,
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Invite');
  }
}

router.post('/users/:id/invite', authenticate, requireRole(WRITE_ROLES), handleUserInvite);
router.post('/users/:id/resend-invite', authenticate, requireRole(WRITE_ROLES), handleUserInvite);
router.post('/users/:id/resend-invitation', authenticate, requireRole(WRITE_ROLES), handleUserInvite);

// ─── POST /users/:id/archive & /users/:id/restore ─────────────────────
router.post('/users/:id/archive', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.transitionMembershipStatus({
      id: req.params.id,
      targetStatus: 'archived',
      reason: req.body?.reason || 'Archived by administrator',
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Archive');
  }
});

router.post('/users/:id/restore', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const outcome = await usersModule.transitionMembershipStatus({
      id: req.params.id,
      targetStatus: 'active',
      reason: req.body?.reason || 'Restored by administrator',
      academicOverride: req.body?.academic_override || req.body || null,
      tenant,
      actorEmail: req.userEmail,
      callerRole: req.userRole,
      ip: req.ip,
    });
    res.status(outcome.status).json(outcome.body);
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Restore');
  }
});

// ─── POST /users/:id/transfer (Effective-date academic transfer) ───────
router.post('/users/:id/transfer', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid user ID.' });
    const tenant = await resolveAdminTenant(req);
    const user = await User.findById(id);
    if (!user) return res.status(404).json({ detail: 'User not found.' });
    if (!isSameTenant(tenant, user)) return res.status(403).json({ detail: 'Forbidden: Cross-institution transfer denied.' });

    const { department, course, semester, section, academic_year, effective_date, reason } = req.body || {};
    if (effective_date !== undefined && effective_date !== null && String(effective_date).trim() !== '') {
      const rawEff = String(effective_date).trim();
      const todayStr = new Date().toISOString().slice(0, 10);
      let effStr = null;
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawEff)) {
        const parsed = new Date(`${rawEff}T00:00:00.000Z`);
        if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === rawEff) {
          effStr = rawEff;
        }
      } else {
        const parsed = new Date(rawEff);
        if (!Number.isNaN(parsed.getTime())) {
          effStr = parsed.toISOString().slice(0, 10);
        }
      }
      if (!effStr) {
        return res.status(400).json({ detail: 'Invalid effective_date.' });
      }
      if (effStr > todayStr) {
        return res.status(400).json({ detail: 'Future-dated transfers are not supported yet; provide today or an earlier effective_date.' });
      }
    }

    const prev = {
      department: user.department || '',
      course: user.course || '',
      semester: user.semester || '',
      section: user.section || '',
      academic_year: user.academic_year || '',
    };

    if (typeof department === 'string' && department.trim()) user.department = department.trim();
    if (typeof course === 'string' && course.trim()) user.course = course.trim();
    if (semester !== undefined && String(semester).trim()) user.semester = String(semester).trim();
    if (typeof section === 'string' && section.trim()) user.section = section.trim();
    if (typeof academic_year === 'string' && academic_year.trim()) user.academic_year = academic_year.trim();
    user.version = (user.version || 1) + 1;
    await user.save();

    // Historical Attendance records remain untouched under their original subject/semester/session metadata.
    await auditService.log('STUDENT_TRANSFERRED', req.userEmail, req.userRole, {
      target_email: user.email,
      previous: prev,
      next: {
        department: user.department,
        course: user.course,
        semester: user.semester,
        section: user.section,
        academic_year: user.academic_year,
      },
      effective_date: effective_date || new Date().toISOString().slice(0, 10),
      reason: String(reason || 'Administrative academic transfer').slice(0, 300),
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ACADEMIC', entityId: id, collegeId: tenant.collegeId });

    emitAdminDomainEvent('student.transferred', {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: user.role,
      resourceId: id,
      summary: { previous: prev, department: user.department, semester: user.semester, section: user.section },
      targetEmails: [user.email],
    });

    res.json({
      success: true,
      message: 'Academic assignment transferred while preserving historical attendance records.',
      user: {
        id: user._id.toString(),
        email: user.email,
        department: user.department,
        course: user.course,
        semester: user.semester,
        section: user.section,
        academic_year: user.academic_year,
        version: user.version,
      },
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Transfer');
  }
});

// ─── GET /users/:id/activity ──────────────────────────────────────────
router.get('/users/:id/activity', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid user ID.' });
    const tenant = await resolveAdminTenant(req);
    const user = await User.findById(id).select('-password -mfa.totp_secret_encrypted -mfa.recovery_code_hashes').lean();
    if (!user) return res.status(404).json({ detail: 'User not found.' });
    if (!isSameTenant(tenant, user)) return res.status(403).json({ detail: 'Forbidden: Cross-institution access denied.' });

    const callerRole = String(req.userRole || '').toLowerCase();
    if (callerRole === 'hod') {
      const staff = await User.findOne({ email: req.userEmail }, 'department').lean();
      if (!staff?.department || user.department?.toLowerCase() !== staff.department.toLowerCase()) {
        return res.status(403).json({ detail: 'Forbidden: HOD cannot view activity outside their department.' });
      }
    }

    const canViewAuditEvents = ['admin', 'super_admin', 'principal'].includes(callerRole);
    const email = user.email.toLowerCase();
    const [attendanceSummary, leaves, disputes, auditEvents, guardianLinks, teacherSessions] = await Promise.all([
      user.role === 'student' ? getStudentAttendanceSummary(email).catch(() => null) : Promise.resolve(null),
      Leave.find({ user_id: email }).sort({ created_at: -1 }).limit(15).lean(),
      AttendanceDispute.find({ student_email: email }).sort({ created_at: -1 }).limit(15).lean(),
      canViewAuditEvents
        ? SystemAuditLog.find({ $or: [{ entity_id: id }, { actor_email: email }, { 'details.target_email': email }] })
            .select('action module actor_email entity_id description created_at')
            .sort({ created_at: -1 })
            .limit(20)
            .lean()
        : Promise.resolve([]),
      GuardianRelationship.find({ $or: [{ student_email: email }, { parent_email: email }] }).lean(),
      ['teacher', 'hod'].includes(user.role)
        ? Session.find({ teacher_id: email })
            .select('subject subject_code section semester academic_year room status is_active start_time closed_at duration_minutes')
            .sort({ start_time: -1 })
            .limit(15)
            .lean()
        : Promise.resolve([]),
    ]);

    res.json({
      success: true,
      user: { ...user, id: user._id.toString(), _id: undefined },
      attendance_summary: attendanceSummary
        ? {
            overall_attendance: attendanceSummary.overall_attendance,
            total_present: attendanceSummary.total_present,
            total_conducted: attendanceSummary.total_conducted,
            standing: attendanceSummary.standing,
          }
        : null,
      leaves: leaves.map((l) => ({ ...l, id: l._id.toString(), _id: undefined })),
      disputes: disputes.map((d) => ({ ...d, id: d._id.toString(), _id: undefined })),
      audit_events: auditEvents.map((a) => ({ ...a, id: a._id.toString(), _id: undefined })),
      guardian_links: guardianLinks.map((g) => ({ ...g, id: g._id.toString(), _id: undefined })),
      sessions: teacherSessions.map((s) => ({ ...s, id: s._id.toString(), _id: undefined })),
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:Activity');
  }
});

// ─── Bulk Status & Bulk Section Assignment & Promotion Preview ──────────
router.post('/users/bulk-status', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { user_ids, status, reason } = req.body || {};
    if (!Array.isArray(user_ids) || user_ids.length === 0) {
      return res.status(400).json({ detail: 'user_ids array is required.' });
    }
    if (!['active', 'suspended', 'archived'].includes(String(status || '').toLowerCase())) {
      return res.status(400).json({ detail: 'status must be active, suspended, or archived.' });
    }
    const targetStatus = String(status).toLowerCase();
    const validIds = user_ids.filter((x) => mongoose.Types.ObjectId.isValid(x));
    const tenant = await resolveAdminTenant(req);
    const filter = buildTenantUserFilter(tenant, {
      _id: { $in: validIds },
      email: { $ne: req.userEmail.toLowerCase() },
      role: { $nin: req.userRole === 'super_admin' ? [] : ['admin', 'super_admin'] },
    });

    const targets = await User.find(filter, 'email full_name role').lean();
    const emails = targets.map((t) => t.email.toLowerCase());
    if (targetStatus === 'archived' && emails.length > 0) {
      const activeSessions = await Session.find(
        { teacher_id: { $in: emails }, is_active: true },
        'teacher_id subject'
      ).lean();
      if (activeSessions.length > 0) {
        const blockedEmails = [...new Set(activeSessions.map((s) => String(s.teacher_id || '').toLowerCase()))];
        const blockedUsers = targets
          .filter((t) => blockedEmails.includes(t.email.toLowerCase()))
          .map((t) => ({ id: t._id.toString(), email: t.email, full_name: t.full_name, role: t.role }));
        return res.status(409).json({
          detail: `Close active teaching/attendance sessions before archiving: ${blockedEmails.join(', ')}`,
          blocked_users: blockedUsers,
          blocked_emails: blockedEmails,
        });
      }
    }

    const result = await User.updateMany(filter, {
      $set: {
        account_status: targetStatus,
        ...(targetStatus === 'archived' ? { archived_at: new Date(), archived_by: req.userEmail } : {}),
        ...(targetStatus === 'suspended' ? { suspended_reason: String(reason || '').slice(0, 300) } : {}),
        ...(targetStatus === 'active' ? { archived_at: null, archived_by: null, suspended_reason: null } : {}),
      },
      $inc: { version: 1 },
    });
    if ((targetStatus === 'suspended' || targetStatus === 'archived') && emails.length > 0) {
      await UserSession.deleteMany({ userId: { $in: emails } });
    }

    await auditService.log('USERS_BULK_STATUS_UPDATED', req.userEmail, req.userRole, {
      status: targetStatus,
      modified_count: result.modifiedCount,
      reason: reason || '',
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ADMIN', collegeId: tenant.collegeId });

    res.json({ success: true, modified_count: result.modifiedCount, status: targetStatus });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:BulkStatus');
  }
});

router.post('/users/bulk-assign', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { student_ids, department, course, semester, section, academic_year } = req.body || {};
    if (!Array.isArray(student_ids) || student_ids.length === 0) {
      return res.status(400).json({ detail: 'student_ids array is required.' });
    }
    const validIds = student_ids.filter((x) => mongoose.Types.ObjectId.isValid(x));
    const tenant = await resolveAdminTenant(req);
    const update = {};
    if (typeof department === 'string' && department.trim()) update.department = department.trim();
    if (typeof course === 'string' && course.trim()) update.course = course.trim();
    if (semester !== undefined && String(semester).trim()) update.semester = String(semester).trim();
    if (typeof section === 'string' && section.trim()) update.section = section.trim();
    if (typeof academic_year === 'string' && academic_year.trim()) update.academic_year = academic_year.trim();
    if (Object.keys(update).length === 0) return res.status(400).json({ detail: 'No assignment updates provided.' });

    const filter = buildTenantUserFilter(tenant, { _id: { $in: validIds }, role: 'student' });
    const students = await User.find(filter, 'email').lean();
    const result = await User.updateMany(filter, { $set: update, $inc: { version: 1 } });

    await auditService.log('STUDENTS_BULK_ASSIGNED', req.userEmail, req.userRole, {
      modified_count: result.modifiedCount,
      update,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ACADEMIC', collegeId: tenant.collegeId });

    emitAdminDomainEvent('student.transferred', {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: 'student_batch',
      resourceId: null,
      summary: update,
      targetEmails: students.map((s) => s.email),
    });

    res.json({ success: true, modified_count: result.modifiedCount });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:BulkAssign');
  }
});

router.post('/students/promote/preview', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { student_ids, target_semester, target_section, target_academic_year } = req.body || {};
    if (!Array.isArray(student_ids) || student_ids.length === 0) {
      return res.status(400).json({ detail: 'student_ids array is required.' });
    }
    const validIds = student_ids.filter((x) => mongoose.Types.ObjectId.isValid(x));
    const tenant = await resolveAdminTenant(req);
    const students = await User.find(
      buildTenantUserFilter(tenant, { _id: { $in: validIds }, role: 'student' }),
      'email full_name student_id semester section academic_year account_status'
    ).lean();

    const preview = students.map((s) => ({
      id: s._id.toString(),
      email: s.email,
      full_name: s.full_name,
      student_id: s.student_id || '',
      current_semester: s.semester || '—',
      target_semester: target_semester || s.semester || '—',
      current_section: s.section || '—',
      target_section: target_section || s.section || '—',
      target_academic_year: target_academic_year || s.academic_year || '—',
      eligible: (s.account_status || 'active') === 'active',
      reason: (s.account_status || 'active') === 'active' ? 'Eligible for progression' : `Account is ${s.account_status}`,
    }));

    res.json({
      success: true,
      total: preview.length,
      eligible_count: preview.filter((p) => p.eligible).length,
      ineligible_count: preview.filter((p) => !p.eligible).length,
      preview,
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:PromotePreview');
  }
});

// ─── Teacher Assignment & Workload ────────────────────────────────────
router.post('/teachers/:id/assign', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid teacher ID.' });
    const tenant = await resolveAdminTenant(req);
    const teacher = await User.findById(id);
    if (!teacher || !['teacher', 'hod'].includes(teacher.role)) {
      return res.status(404).json({ detail: 'Faculty member not found.' });
    }
    if (!isSameTenant(tenant, teacher)) return res.status(403).json({ detail: 'Forbidden: Cross-institution access denied.' });
    if (teacher.account_status !== 'active') {
      return res.status(409).json({ detail: 'Cannot assign subjects or sections to a suspended or archived faculty member.' });
    }

    const { department, assigned_subjects, assigned_sections } = req.body || {};
    const normalizedSubjects = Array.isArray(assigned_subjects)
      ? [...new Set(assigned_subjects.map((s) => String(s).trim()).filter(Boolean))]
      : null;
    const normalizedSections = Array.isArray(assigned_sections)
      ? [...new Set(assigned_sections.map((s) => String(s).trim()).filter(Boolean))]
      : null;
    const targetCollegeId = tenant.collegeId || (teacher.college_id ? String(teacher.college_id) : null);

    if (normalizedSubjects && normalizedSubjects.length > 0 && targetCollegeId) {
      const inactiveSubjects = await Subject.find({
        college_id: targetCollegeId,
        name: { $in: normalizedSubjects },
        status: { $ne: 'active' },
      }, 'name status').lean();
      if (inactiveSubjects.length > 0) {
        return res.status(400).json({ detail: `Cannot assign inactive/archived subject(s): ${inactiveSubjects.map((s) => s.name).join(', ')}` });
      }
    }
    if (normalizedSections && normalizedSections.length > 0 && targetCollegeId) {
      const Department = require('../../../models/Department');
      const Course = require('../../../models/Course');
      const deptIds = await Department.find({ college_id: targetCollegeId }).distinct('_id');
      const courseIds = deptIds.length > 0 ? await Course.find({ department_id: { $in: deptIds } }).distinct('_id') : [];
      if (courseIds.length > 0) {
        const matchedSections = await Section.find({
          course_id: { $in: courseIds },
          name: { $in: normalizedSections },
        }, 'name status').lean();
        const activeNames = new Set(matchedSections.filter((s) => s.status === 'active').map((s) => s.name));
        const inactiveNames = [...new Set(matchedSections.filter((s) => s.status !== 'active' && !activeNames.has(s.name)).map((s) => s.name))];
        if (inactiveNames.length > 0) {
          return res.status(400).json({ detail: `Cannot assign inactive/archived section(s): ${inactiveNames.join(', ')}` });
        }
      }
    }

    if (typeof department === 'string' && department.trim()) teacher.department = department.trim();
    if (normalizedSubjects) teacher.assigned_subjects = normalizedSubjects;
    if (normalizedSections) teacher.assigned_sections = normalizedSections;
    teacher.version = (teacher.version || 1) + 1;
    await teacher.save();

    await auditService.log('FACULTY_ASSIGNED', req.userEmail, req.userRole, {
      teacher_email: teacher.email,
      department: teacher.department,
      assigned_subjects: teacher.assigned_subjects,
      assigned_sections: teacher.assigned_sections,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ACADEMIC', entityId: id, collegeId: tenant.collegeId });

    emitAdminDomainEvent('teacher.assignment_changed', {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: 'teacher',
      resourceId: id,
      summary: {
        department: teacher.department,
        assigned_subjects: teacher.assigned_subjects,
        assigned_sections: teacher.assigned_sections,
      },
      targetEmails: [teacher.email],
    });

    res.json({
      success: true,
      teacher: {
        id: teacher._id.toString(),
        email: teacher.email,
        department: teacher.department,
        assigned_subjects: teacher.assigned_subjects,
        assigned_sections: teacher.assigned_sections,
      },
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:AssignTeacher');
  }
});

router.get('/teachers/:id/workload', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid teacher ID.' });
    const tenant = await resolveAdminTenant(req);
    const teacher = await User.findById(id).lean();
    if (!teacher) return res.status(404).json({ detail: 'Faculty member not found.' });
    if (!isSameTenant(tenant, teacher)) return res.status(403).json({ detail: 'Forbidden.' });

    const email = teacher.email.toLowerCase();
    const Timetable = require('../../../models/Timetable');
    const [slots, totalSessions, activeSessions] = await Promise.all([
      Timetable.find({ teacher_email: email, status: { $ne: 'archived' } }).lean(),
      Session.countDocuments({ teacher_id: email, status: { $nin: ['scheduled', 'ready', 'cancelled'] } }),
      Session.countDocuments({ teacher_id: email, is_active: true }),
    ]);

    res.json({
      success: true,
      teacher_email: email,
      assigned_subjects: teacher.assigned_subjects || [],
      assigned_sections: teacher.assigned_sections || [],
      weekly_slots: slots.length,
      total_sessions_conducted: totalSessions,
      active_sessions: activeSessions,
      slots: slots.map((s) => ({ ...s, id: s._id.toString(), _id: undefined })),
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:TeacherWorkload');
  }
});

// ─── Guardian Relationships & Invitations ─────────────────────────────
router.get('/parents/relationships', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const filter = tenant.isSuperAdmin && !tenant.collegeId ? {} : (tenant.collegeId ? { college_id: tenant.collegeId } : { _id: null });
    if (req.query.status && req.query.status !== 'all') filter.status = String(req.query.status);
    const invFilter = tenant.isSuperAdmin && !tenant.collegeId
      ? { status: 'active' }
      : (tenant.collegeId ? { college_id: tenant.collegeId, status: 'active' } : { _id: null });
    const [relationships, invitations] = await Promise.all([
      GuardianRelationship.find(filter).sort({ updated_at: -1 }).limit(150).lean(),
      GuardianInvitation.find(invFilter).sort({ created_at: -1 }).limit(50).lean(),
    ]);
    res.json({
      success: true,
      relationships: relationships.map((r) => ({ ...r, id: r._id.toString(), _id: undefined })),
      invitations: invitations.map((i) => ({ ...i, id: i._id.toString(), _id: undefined, token_hash: undefined })),
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:GuardianRelationships');
  }
});

router.post('/parents/invite', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { student_email, parent_email, relationship_type } = req.body || {};
    if (!student_email) return res.status(400).json({ detail: 'student_email is required.' });
    const tenant = await resolveAdminTenant(req);
    const student = await User.findOne({ email: String(student_email).trim().toLowerCase(), role: 'student' }).lean();
    if (!student) return res.status(404).json({ detail: 'Student not found.' });
    if (!isSameTenant(tenant, student)) return res.status(403).json({ detail: 'Forbidden: Cross-institution access denied.' });

    const invitation = await guardianService.createInvitation({
      studentEmail: student.email,
      createdBy: req.userEmail,
      createdByRole: req.userRole,
      intendedParentEmail: parent_email || null,
      relationshipType: relationship_type || 'legal_guardian',
    });

    await auditService.log('GUARDIAN_INVITED', req.userEmail, req.userRole, {
      student_email: student.email,
      intended_parent_email: parent_email || null,
      college_id: tenant.collegeId,
    }, req.ip, { module: 'ADMIN', entityId: invitation.invitation_id, collegeId: tenant.collegeId });

    res.status(201).json({ success: true, invitation });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:InviteParent');
  }
});

router.patch('/parents/relationships/:id', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid relationship ID.' });
    const tenant = await resolveAdminTenant(req);
    const rel = await GuardianRelationship.findById(id);
    if (!rel) return res.status(404).json({ detail: 'Guardian relationship not found.' });
    if (!tenant.isSuperAdmin) {
      if (!tenant.collegeId) {
        return res.status(403).json({ detail: 'Forbidden: Cross-institution relationship access denied.' });
      }
      if (rel.college_id) {
        if (String(rel.college_id) !== tenant.collegeId) {
          return res.status(403).json({ detail: 'Forbidden: Cross-institution relationship access denied.' });
        }
      } else {
        const [student, parent] = await Promise.all([
          User.findOne({ email: rel.student_email }, 'college college_id').lean(),
          User.findOne({ email: rel.parent_email }, 'college college_id').lean(),
        ]);
        if (!student || !parent || !isSameTenant(tenant, student) || !isSameTenant(tenant, parent)) {
          return res.status(403).json({ detail: 'Forbidden: Cross-institution relationship access denied.' });
        }
      }
    }

    const { action, permissions, reason } = req.body || {};
    const now = new Date();
    const validActions = ['approve', 'reject', 'suspend', 'restore', 'revoke', 'update_permissions'];
    if (action && !validActions.includes(action)) {
      return res.status(400).json({ detail: `action must be one of: ${validActions.join(', ')}` });
    }

    if (action === 'approve' || action === 'restore') {
      rel.status = 'active';
      rel.approved_by = req.userEmail;
      rel.approved_at = now;
      rel.consent_granted = true;
      rel.consent_granted_at = rel.consent_granted_at || now;
      await User.updateOne(
        { email: rel.parent_email, role: 'parent' },
        { $addToSet: { children: rel.student_email } }
      );
    } else if (action === 'reject' || action === 'revoke' || action === 'suspend') {
      rel.status = action === 'reject' ? 'rejected' : (action === 'suspend' ? 'suspended' : 'revoked');
      rel.revoked_by = req.userEmail;
      rel.revoked_at = now;
      rel.revocation_reason = reason ? String(reason).slice(0, 300) : `Marked ${rel.status} by admin`;
      await User.updateOne(
        { email: rel.parent_email, role: 'parent' },
        {
          $pull: {
            children: rel.student_email,
            linked_children: { email: rel.student_email },
          },
        }
      );
    }

    if (permissions && typeof permissions === 'object') {
      rel.permissions = { ...rel.permissions, ...permissions };
    }
    rel.updated_at = now;
    rel.audit_trail.push({
      action: action || 'permissions_updated',
      actor: req.userEmail,
      role: req.userRole,
      note: reason ? String(reason).slice(0, 300) : `Updated by ${req.userEmail}`,
      timestamp: now,
    });
    await rel.save();

    emitAdminDomainEvent(DOMAIN_EVENTS.GUARDIAN_REVOKED, {
      collegeId: tenant.collegeId || rel.college_id,
      actorEmail: req.userEmail,
      resourceType: 'guardian_relationship',
      resourceId: id,
      summary: { action: action || 'updated', status: rel.status, student_email: rel.student_email },
      targetEmails: [rel.parent_email, rel.student_email],
    });

    await auditService.log('GUARDIAN_RELATIONSHIP_UPDATED', req.userEmail, req.userRole, {
      relationship_id: id,
      parent_email: rel.parent_email,
      student_email: rel.student_email,
      status: rel.status,
      action: action || 'update_permissions',
      college_id: tenant.collegeId || rel.college_id,
    }, req.ip, { module: 'ADMIN', entityId: id, collegeId: tenant.collegeId || rel.college_id });

    res.json({ success: true, relationship: { ...rel.toObject(), id: rel._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminUsers:UpdateRelationship');
  }
});

module.exports = router;
