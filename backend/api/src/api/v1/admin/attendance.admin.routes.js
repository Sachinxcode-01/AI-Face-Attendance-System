'use strict';

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');

const User = require('../../../models/User');
const Session = require('../../../models/Session');
const Attendance = require('../../../models/Attendance');
const AttendanceAuditLog = require('../../../models/AttendanceAuditLog');
const AttendanceDispute = require('../../../models/AttendanceDispute');
const Leave = require('../../../models/Leave');
const College = require('../../../models/College');

const { authenticate, requireRole } = require('../../../middleware/auth');
const { resolveAdminTenant, buildTenantUserFilter, isSameTenant } = require('../../../utils/tenantScope');
const auditService = require('../../../services/auditService');
const notificationService = require('../../../services/notificationService');
const { notifyAuthorizedGuardians } = require('../../../services/guardianService');
const cache = require('../../../utils/cache');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../../../modules/admin/interconnection.service');
const reportInternalError = require('../../../utils/httpError');

const ADMIN_ROLES = ['admin', 'super_admin', 'principal', 'management', 'hod'];
const WRITE_ROLES = ['admin', 'super_admin', 'principal'];

// ─── GET /attendance (Institution-wide Attendance Ledger) ─────────────
router.get('/attendance', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const skip = (page - 1) * limit;

    const userFilter = buildTenantUserFilter(tenant, { role: 'student' });
    if (req.query.department) userFilter.department = String(req.query.department).trim();
    if (req.query.course) userFilter.course = String(req.query.course).trim();
    if (req.query.section) userFilter.section = String(req.query.section).trim();
    if (req.query.semester) userFilter.semester = String(req.query.semester).trim();
    if (req.query.q) {
      const esc = String(req.query.q).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(esc, 'i');
      userFilter.$and = userFilter.$and || [];
      userFilter.$and.push({ $or: [{ full_name: re }, { email: re }, { student_id: re }, { usn: re }] });
    }

    const students = await User.find(userFilter, 'email full_name student_id usn department section semester').lean();
    const studentMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));
    const studentEmails = students.map((s) => s.email.toLowerCase());

    const attFilter = studentEmails.length > 0
      ? { student_email: { $in: studentEmails } }
      : (tenant.isSuperAdmin && !tenant.collegeId && !req.query.q && !req.query.department ? {} : { _id: null });

    if (req.query.subject) {
      const esc = String(req.query.subject).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      attFilter.subject = new RegExp(esc, 'i');
    }
    if (req.query.status && req.query.status !== 'all') attFilter.status = String(req.query.status);
    if (req.query.verified_by && req.query.verified_by !== 'all') attFilter.verified_by = String(req.query.verified_by);
    if (req.query.start_date || req.query.end_date) {
      attFilter.timestamp = {};
      if (req.query.start_date) {
        const s = new Date(String(req.query.start_date));
        if (!Number.isNaN(s.getTime())) attFilter.timestamp.$gte = s;
      }
      if (req.query.end_date) {
        const e = new Date(String(req.query.end_date));
        if (!Number.isNaN(e.getTime())) attFilter.timestamp.$lte = e;
      }
      if (Object.keys(attFilter.timestamp).length === 0) delete attFilter.timestamp;
    }

    const [total, records] = await Promise.all([
      Attendance.countDocuments(attFilter),
      Attendance.find(attFilter).sort({ timestamp: -1 }).skip(skip).limit(limit).lean(),
    ]);

    res.json({
      success: true,
      total,
      page,
      limit,
      records: records.map((r) => {
        const st = studentMap.get(String(r.student_email || '').toLowerCase());
        return {
          id: r._id.toString(),
          student_email: r.student_email,
          student_name: st?.full_name || r.student_email,
          student_id: st?.student_id || st?.usn || '',
          department: st?.department || '',
          section: st?.section || '',
          semester: r.semester || st?.semester || '',
          session_id: r.session_id,
          subject: r.subject || 'Class Session',
          status: r.status,
          verified_by: r.verified_by,
          confidence: r.confidence ?? null,
          is_finalised: Boolean(r.is_finalised),
          previous_status: r.previous_status || null,
          reason: r.reason || '',
          marked_by: r.marked_by || null,
          edit_history: r.edit_history || [],
          timestamp: r.timestamp,
        };
      }),
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:List');
  }
});

// ─── POST /attendance/:id/correct (Authorised Admin Correction) ──────
router.post('/attendance/:id/correct', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid attendance ID.' });
    const { status, reason } = req.body || {};
    const validStatuses = ['Present', 'Absent', 'Late', 'Excused', 'Approved leave', 'Medical leave'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ detail: `status must be one of: ${validStatuses.join(', ')}` });
    }
    if (!reason || String(reason).trim().length < 5) {
      return res.status(400).json({ detail: 'A detailed reason (min 5 characters) is required for attendance corrections.' });
    }

    const tenant = await resolveAdminTenant(req);
    const record = await Attendance.findById(id);
    if (!record) return res.status(404).json({ detail: 'Attendance record not found.' });

    const student = await User.findOne({ email: record.student_email.toLowerCase() }, 'college college_id full_name').lean();
    if (!isSameTenant(tenant, student || { college_id: record.college_id })) {
      return res.status(403).json({ detail: 'Forbidden: Cross-institution attendance correction denied.' });
    }
    if (record.is_finalised && !req.body.confirm_finalised_override) {
      return res.status(409).json({ detail: 'Attendance record is finalised. Explicit confirmation is required for an audited override.' });
    }

    const prevStatus = record.status;
    const cleanReason = String(reason).trim().slice(0, 500);
    const now = new Date();
    record.previous_status = prevStatus;
    record.status = status;
    record.verified_by = 'manual';
    record.marked_by = req.userEmail;
    record.reason = cleanReason;
    record.remarks = cleanReason;
    record.updated_at = now;
    record.edit_history = record.edit_history || [];
    record.edit_history.push({
      previous_status: prevStatus,
      updated_status: status,
      actor_email: req.userEmail,
      reason: cleanReason,
      timestamp: now,
    });
    await record.save();

    await AttendanceAuditLog.create({
      actor_email: req.userEmail,
      college_id: tenant.collegeId || record.college_id || undefined,
      role: req.userRole,
      action: 'MANUAL_ATTENDANCE',
      target_resource: `attendance:${id}`,
      details: {
        attendance_id: id,
        session_id: record.session_id,
        student_email: record.student_email,
        previous_status: prevStatus,
        new_status: status,
        reason: cleanReason,
        college_id: tenant.collegeId || record.college_id,
      },
      ip_address: req.ip,
    }).catch(() => { });

    await auditService.log('ATTENDANCE_CORRECTED', req.userEmail, req.userRole, {
      attendance_id: id,
      student_email: record.student_email,
      previous_status: prevStatus,
      new_status: status,
      reason: cleanReason,
      college_id: tenant.collegeId || record.college_id,
    }, req.ip, { module: 'ATTENDANCE', entityId: id, collegeId: tenant.collegeId || record.college_id });

    cache.invalidateAnalyticsForUser(record.student_email);
    emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_CORRECTED, {
      collegeId: tenant.collegeId || record.college_id,
      actorEmail: req.userEmail,
      resourceType: 'attendance',
      resourceId: id,
      summary: { previous_status: prevStatus, new_status: status, subject: record.subject },
      targetEmails: [record.student_email],
    });

    notificationService.createNotification(
      record.student_email,
      'Attendance Record Corrected',
      `${record.subject || 'Class Session'}: status updated from ${prevStatus} to ${status} (${cleanReason}).`,
      'attendance',
      'Info',
      { attendance_id: id, session_id: record.session_id }
    ).catch(() => { });

    notifyAuthorizedGuardians(record.student_email, {
      title: 'Ward Attendance Corrected',
      message: `${student?.full_name || record.student_email}: ${record.subject || 'Class'} updated from ${prevStatus} to ${status}.`,
      type: 'attendance',
      priority: 'Info',
      extraData: { attendance_id: id },
    }).catch(() => { });

    res.json({ success: true, record: { ...record.toObject(), id: record._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:Correct');
  }
});

// ─── Session Finalise, Cancel & Roster ────────────────────────────────
router.get('/sessions/:id/roster', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid session ID.' });
    const tenant = await resolveAdminTenant(req);
    const sess = await Session.findById(id).lean();
    if (!sess) return res.status(404).json({ detail: 'Session not found.' });
    const teacher = await User.findOne({ email: String(sess.teacher_id || '').toLowerCase() }, 'college college_id').lean();
    if (!isSameTenant(tenant, teacher || { college_id: sess.college_id })) return res.status(403).json({ detail: 'Forbidden.' });

    const records = await Attendance.find({ session_id: id }).lean();
    const emails = records.map((r) => r.student_email.toLowerCase());
    const students = emails.length ? await User.find({ email: { $in: emails } }, 'email full_name student_id usn').lean() : [];
    const sMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));
    res.json({
      success: true,
      session: { ...sess, id: sess._id.toString(), qr_code: undefined },
      roster: records.map((r) => ({
        id: r._id.toString(),
        student_email: r.student_email,
        full_name: sMap.get(r.student_email.toLowerCase())?.full_name || r.student_email,
        student_id: sMap.get(r.student_email.toLowerCase())?.student_id || '',
        status: r.status,
        verified_by: r.verified_by,
        timestamp: r.timestamp,
        is_finalised: Boolean(r.is_finalised),
      })),
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:SessionRoster');
  }
});

router.post('/sessions/:id/finalise', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid session ID.' });
    const tenant = await resolveAdminTenant(req);
    const sess = await Session.findById(id);
    if (!sess) return res.status(404).json({ detail: 'Session not found.' });
    const teacher = await User.findOne({ email: String(sess.teacher_id || '').toLowerCase() }, 'college college_id').lean();
    if (!isSameTenant(tenant, teacher || { college_id: sess.college_id })) return res.status(403).json({ detail: 'Forbidden.' });

    const reason = String(req.body?.reason || 'Administrative finalisation').trim();
    sess.is_active = false;
    sess.status = 'finalised';
    sess.finalised_at = new Date();
    sess.finalised_by = req.userEmail;
    if (!sess.closed_at) sess.closed_at = new Date();
    await sess.save();

    await Attendance.updateMany({ session_id: id }, { $set: { is_finalised: true } });
    await auditService.log('SESSION_FINALISED', req.userEmail, req.userRole, { session_id: id, reason, college_id: tenant.collegeId }, req.ip, { module: 'ATTENDANCE', entityId: id, collegeId: tenant.collegeId });
    emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_FINALISED, {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: 'session',
      resourceId: id,
      summary: { subject: sess.subject, status: 'finalised' },
      targetEmails: sess.teacher_id ? [sess.teacher_id] : [],
    });

    res.json({ success: true, id, status: 'finalised' });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:FinaliseSession');
  }
});

router.post('/sessions/:id/cancel', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid session ID.' });
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ detail: 'Cancellation reason is required.' });
    const tenant = await resolveAdminTenant(req);
    const sess = await Session.findById(id);
    if (!sess) return res.status(404).json({ detail: 'Session not found.' });
    const teacher = await User.findOne({ email: String(sess.teacher_id || '').toLowerCase() }, 'college college_id').lean();
    if (!isSameTenant(tenant, teacher || { college_id: sess.college_id })) return res.status(403).json({ detail: 'Forbidden.' });
    if (sess.status === 'finalised') return res.status(409).json({ detail: 'Cannot cancel an already finalised session.' });

    sess.is_active = false;
    sess.status = 'cancelled';
    sess.cancelled_at = new Date();
    sess.cancellation_reason = reason;
    await sess.save();

    await auditService.log('SESSION_CANCELLED', req.userEmail, req.userRole, { session_id: id, reason, college_id: tenant.collegeId }, req.ip, { module: 'ATTENDANCE', entityId: id, collegeId: tenant.collegeId });
    emitAdminDomainEvent(DOMAIN_EVENTS.SESSION_CLOSED, {
      collegeId: tenant.collegeId,
      actorEmail: req.userEmail,
      resourceType: 'session',
      resourceId: id,
      summary: { status: 'cancelled', reason },
      targetEmails: sess.teacher_id ? [sess.teacher_id] : [],
    });
    res.json({ success: true, id, status: 'cancelled' });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:CancelSession');
  }
});

// ─── Policy Impact Preview ────────────────────────────────────────────
router.post('/policy/preview', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    const proposedMin = Number(req.body?.min_percentage ?? 75);
    const currentMin = tenant.collegeDoc?.attendance_policy?.min_percentage ?? 75;
    if (Number.isNaN(proposedMin) || proposedMin < 0 || proposedMin > 100) {
      return res.status(400).json({ detail: 'min_percentage must be between 0 and 100.' });
    }
    const students = await User.find(buildTenantUserFilter(tenant, { role: 'student' }), 'email').lean();
    const emails = students.map((s) => s.email.toLowerCase());
    const agg = emails.length
      ? await Attendance.aggregate([
          { $match: { student_email: { $in: emails } } },
          { $group: { _id: '$student_email', total: { $sum: 1 }, present: { $sum: { $cond: [{ $in: ['$status', ['Present', 'Late', 'Excused']] }, 1, 0] } } } },
        ])
      : [];

    let currentlyShort = 0;
    let proposedShort = 0;
    for (const row of agg) {
      const pct = row.total > 0 ? (row.present / row.total) * 100 : 100;
      if (pct < currentMin) currentlyShort++;
      if (pct < proposedMin) proposedShort++;
    }

    res.json({
      success: true,
      current_min_percentage: currentMin,
      proposed_min_percentage: proposedMin,
      evaluated_students: agg.length,
      currently_shortage_count: currentlyShort,
      proposed_shortage_count: proposedShort,
      delta: proposedShort - currentlyShort,
    });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:PolicyPreview');
  }
});

// ─── Leave Rules, Clarification, Reversal & Dispute Assignment ────────
router.get('/leave/rules', authenticate, requireRole(ADMIN_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    res.json({ success: true, leave_rules: tenant.collegeDoc?.leave_rules || {} });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:GetLeaveRules');
  }
});

router.put('/leave/rules', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const tenant = await resolveAdminTenant(req);
    if (!tenant.collegeId) return res.status(400).json({ detail: 'Institution required.' });
    const setFields = {};
    if (Array.isArray(req.body.categories)) setFields['leave_rules.categories'] = req.body.categories.map((c) => String(c).trim()).filter(Boolean);
    if (req.body.require_document_above_days !== undefined) setFields['leave_rules.require_document_above_days'] = Math.max(0, Number(req.body.require_document_above_days) || 0);
    if (req.body.max_days_per_request !== undefined) setFields['leave_rules.max_days_per_request'] = Math.max(1, Math.min(365, Number(req.body.max_days_per_request) || 90));
    if (['teacher_or_admin', 'teacher_then_hod', 'admin_only'].includes(req.body.approval_chain)) setFields['leave_rules.approval_chain'] = req.body.approval_chain;
    const updated = await College.findByIdAndUpdate(tenant.collegeId, { $set: setFields }, { returnDocument: 'after' }).lean();
    await auditService.log('LEAVE_RULES_UPDATED', req.userEmail, req.userRole, { setFields, college_id: tenant.collegeId }, req.ip, { module: 'LEAVE', entityId: tenant.collegeId, collegeId: tenant.collegeId });
    res.json({ success: true, leave_rules: updated.leave_rules });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:UpdateLeaveRules');
  }
});

router.post('/leave/:id/clarify', authenticate, requireRole(['admin', 'super_admin', 'principal', 'hod', 'teacher']), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid leave ID.' });
    const remarks = String(req.body?.remarks || '').trim();
    if (!remarks) return res.status(400).json({ detail: 'Clarification message is required.' });
    const tenant = await resolveAdminTenant(req);
    const leave = await Leave.findById(id);
    if (!leave) return res.status(404).json({ detail: 'Leave request not found.' });
    const stu = await User.findOne({ email: leave.user_id }, 'college college_id').lean();
    if (!isSameTenant(tenant, stu || { college_id: leave.college_id })) return res.status(403).json({ detail: 'Forbidden.' });

    leave.status = 'Clarification';
    leave.remarks = remarks;
    leave.reviewed_by = req.userEmail;
    leave.updated_at = new Date();
    leave.status_history = leave.status_history || [];
    leave.status_history.push({ status: 'Clarification', actor: req.userEmail, note: remarks, timestamp: new Date() });
    await leave.save();

    notificationService.createNotification(leave.user_id, 'Leave Clarification Requested', remarks, 'leave_status', 'High', { leave_id: id }).catch(() => { });
    res.json({ success: true, leave: { ...leave.toObject(), id: leave._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:LeaveClarify');
  }
});

router.post('/leave/:id/reverse', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid leave ID.' });
    const { status, remarks } = req.body || {};
    if (!['Approved', 'Rejected', 'Pending'].includes(status)) return res.status(400).json({ detail: 'Invalid reversal status.' });
    if (!remarks || String(remarks).trim().length < 5) return res.status(400).json({ detail: 'Reversal reason is required.' });
    const tenant = await resolveAdminTenant(req);
    const leave = await Leave.findById(id);
    if (!leave) return res.status(404).json({ detail: 'Leave request not found.' });
    const stu = await User.findOne({ email: leave.user_id }, 'college college_id').lean();
    if (!isSameTenant(tenant, stu || { college_id: leave.college_id })) return res.status(403).json({ detail: 'Forbidden.' });

    const prev = leave.status;
    leave.status = status;
    leave.remarks = String(remarks).trim();
    leave.reviewed_by = req.userEmail;
    leave.reviewed_at = new Date();
    leave.updated_at = new Date();
    leave.status_history = leave.status_history || [];
    leave.status_history.push({ status, actor: req.userEmail, note: `Decision reversed from ${prev}: ${leave.remarks}`, timestamp: new Date() });
    await leave.save();

    await auditService.log('LEAVE_DECISION_REVERSED', req.userEmail, req.userRole, { leave_id: id, previous_status: prev, new_status: status, remarks: leave.remarks, college_id: tenant.collegeId }, req.ip, { module: 'LEAVE', entityId: id, collegeId: tenant.collegeId });
    res.json({ success: true, leave: { ...leave.toObject(), id: leave._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:LeaveReverse');
  }
});

router.post('/disputes/:id/assign', authenticate, requireRole(WRITE_ROLES), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) return res.status(400).json({ detail: 'Invalid dispute ID.' });
    const reviewer = String(req.body?.reviewer_email || '').trim().toLowerCase();
    if (!reviewer) return res.status(400).json({ detail: 'reviewer_email is required.' });
    const tenant = await resolveAdminTenant(req);
    const dispute = await AttendanceDispute.findById(id);
    if (!dispute) return res.status(404).json({ detail: 'Dispute not found.' });
    if (!isSameTenant(tenant, { college_id: dispute.college_id })) return res.status(403).json({ detail: 'Forbidden.' });

    dispute.escalated_to = reviewer;
    dispute.status = dispute.status === 'Pending' ? 'Under Review' : dispute.status;
    dispute.updated_at = new Date();
    dispute.audit_trail.push({ status: dispute.status, actor: req.userEmail, role: req.userRole, note: `Assigned investigator: ${reviewer}`, timestamp: new Date() });
    await dispute.save();
    res.json({ success: true, dispute: { ...dispute.toObject(), id: dispute._id.toString() } });
  } catch (err) {
    reportInternalError(res, err, 'AdminAttendance:AssignDispute');
  }
});

module.exports = router;
