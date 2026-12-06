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
const { tallyRecords } = require('../../../services/attendanceCalculator');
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

    const hasStudentFilter = Boolean(
      req.query.q || req.query.department || req.query.course || req.query.section || req.query.semester
    );
    const attFilter = studentEmails.length > 0
      ? { student_email: { $in: studentEmails } }
      : (tenant.isSuperAdmin && !tenant.collegeId && !hasStudentFilter ? {} : { _id: null });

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
    const recordOwner = record.college_id ? { college_id: record.college_id } : student;
    if (!isSameTenant(tenant, recordOwner)) {
      return res.status(403).json({ detail: 'Forbidden: Cross-institution attendance correction denied.' });
    }
    const overrideConfirmed = req.body?.confirm_finalised_override === true;
    if (record.is_finalised && !overrideConfirmed) {
      return res.status(409).json({ detail: 'Attendance record is finalised. Explicit confirmation is required for an audited override.' });
    }

    const prevStatus = record.status;
    const cleanReason = String(reason).trim().slice(0, 500);
    const now = new Date();
    const editEntry = {
      previous_status: prevStatus,
      updated_status: status,
      actor_email: req.userEmail,
      reason: cleanReason,
      timestamp: now,
    };

    const writeFilter = overrideConfirmed ? { _id: id } : { _id: id, is_finalised: { $ne: true } };
    const savedRecord = await Attendance.findOneAndUpdate(
      writeFilter,
      {
        $set: {
          previous_status: prevStatus,
          status,
          verified_by: 'manual',
          marked_by: req.userEmail,
          reason: cleanReason,
          remarks: cleanReason,
          updated_at: now,
        },
        $push: { edit_history: editEntry },
      },
      { returnDocument: 'after' }
    );
    if (!savedRecord) {
      return res.status(409).json({ detail: 'Attendance record was finalised concurrently. Review the locked record and confirm override to retry.' });
    }

    await AttendanceAuditLog.create({
      actor_email: req.userEmail,
      college_id: tenant.collegeId || savedRecord.college_id || undefined,
      role: req.userRole,
      action: 'MANUAL_ATTENDANCE',
      target_resource: `attendance:${id}`,
      details: {
        attendance_id: id,
        session_id: savedRecord.session_id,
        student_email: savedRecord.student_email,
        previous_status: prevStatus,
        new_status: status,
        reason: cleanReason,
        college_id: tenant.collegeId || savedRecord.college_id,
      },
      ip_address: req.ip,
    }).catch(() => { });

    await auditService.log('ATTENDANCE_CORRECTED', req.userEmail, req.userRole, {
      attendance_id: id,
      student_email: savedRecord.student_email,
      previous_status: prevStatus,
      new_status: status,
      reason: cleanReason,
      college_id: tenant.collegeId || savedRecord.college_id,
    }, req.ip, { module: 'ATTENDANCE', entityId: id, collegeId: tenant.collegeId || savedRecord.college_id });

    cache.invalidateAnalyticsForUser(savedRecord.student_email);
    emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_CORRECTED, {
      collegeId: tenant.collegeId || savedRecord.college_id,
      actorEmail: req.userEmail,
      resourceType: 'attendance',
      resourceId: id,
      summary: { previous_status: prevStatus, new_status: status, subject: savedRecord.subject },
      targetEmails: [savedRecord.student_email],
    });

    notificationService.createNotification(
      savedRecord.student_email,
      'Attendance Record Corrected',
      `${savedRecord.subject || 'Class Session'}: status updated from ${prevStatus} to ${status} (${cleanReason}).`,
      'attendance',
      'Info',
      { attendance_id: id, session_id: savedRecord.session_id }
    ).catch(() => { });

    notifyAuthorizedGuardians(savedRecord.student_email, {
      title: 'Ward Attendance Corrected',
      message: `${student?.full_name || savedRecord.student_email}: ${savedRecord.subject || 'Class'} updated from ${prevStatus} to ${status}.`,
      type: 'attendance',
      priority: 'Info',
      extraData: { attendance_id: id },
    }).catch(() => { });

    res.json({ success: true, record: { ...savedRecord.toObject(), id: savedRecord._id.toString() } });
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
    if (!isSameTenant(tenant, sess.college_id ? { college_id: sess.college_id } : teacher)) return res.status(403).json({ detail: 'Forbidden.' });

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
    if (!isSameTenant(tenant, sess.college_id ? { college_id: sess.college_id } : teacher)) return res.status(403).json({ detail: 'Forbidden.' });

    const reason = String(req.body?.reason || 'Administrative finalisation').trim();
    const now = new Date();
    const prevState = {
      is_active: sess.is_active,
      status: sess.status,
      finalised_at: sess.finalised_at,
      finalised_by: sess.finalised_by,
      closed_at: sess.closed_at,
    };

    let useTxn = true;
    const dbSession = await mongoose.startSession().catch(() => null);
    if (dbSession) {
      try {
        await dbSession.withTransaction(async () => {
          await Session.updateOne(
            { _id: id },
            {
              $set: {
                is_active: false,
                status: 'finalised',
                finalised_at: now,
                finalised_by: req.userEmail,
                closed_at: sess.closed_at || now,
              },
            },
            { session: dbSession }
          );
          await Attendance.updateMany({ session_id: id }, { $set: { is_finalised: true } }, { session: dbSession });
        });
      } catch (txnErr) {
        if (txnErr?.code === 20 || String(txnErr?.message || '').includes('Transaction numbers')) {
          useTxn = false;
        } else {
          throw txnErr;
        }
      } finally {
        await dbSession.endSession().catch(() => {});
      }
    } else {
      useTxn = false;
    }

    if (!useTxn) {
      await Attendance.updateMany({ session_id: id }, { $set: { is_finalised: true } });
      try {
        await Session.updateOne(
          { _id: id },
          {
            $set: {
              is_active: false,
              status: 'finalised',
              finalised_at: now,
              finalised_by: req.userEmail,
              closed_at: sess.closed_at || now,
            },
          }
        );
      } catch (saveErr) {
        await Session.updateOne({ _id: id }, { $set: prevState }).catch(() => {});
        throw saveErr;
      }
    }

    await auditService.log('SESSION_FINALISED', req.userEmail, req.userRole, { session_id: id, reason, college_id: tenant.collegeId || sess.college_id }, req.ip, { module: 'ATTENDANCE', entityId: id, collegeId: tenant.collegeId || sess.college_id });
    emitAdminDomainEvent(DOMAIN_EVENTS.ATTENDANCE_FINALISED, {
      collegeId: tenant.collegeId || sess.college_id,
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
    if (!isSameTenant(tenant, sess.college_id ? { college_id: sess.college_id } : teacher)) return res.status(403).json({ detail: 'Forbidden.' });
    if (sess.status === 'finalised') return res.status(409).json({ detail: 'Cannot cancel an already finalised session.' });

    sess.is_active = false;
    sess.status = 'cancelled';
    sess.cancelled_at = new Date();
    sess.cancellation_reason = reason;
    await sess.save();

    const affectedStudents = await Attendance.find({ session_id: id }).distinct('student_email');
    for (const email of affectedStudents) {
      if (email) cache.invalidateAnalyticsForUser(email);
    }

    await auditService.log('SESSION_CANCELLED', req.userEmail, req.userRole, { session_id: id, reason, college_id: tenant.collegeId || sess.college_id }, req.ip, { module: 'ATTENDANCE', entityId: id, collegeId: tenant.collegeId || sess.college_id });
    emitAdminDomainEvent(DOMAIN_EVENTS.SESSION_CLOSED, {
      collegeId: tenant.collegeId || sess.college_id,
      actorEmail: req.userEmail,
      resourceType: 'session',
      resourceId: id,
      summary: { status: 'cancelled', reason },
      targetEmails: [...new Set([sess.teacher_id, ...affectedStudents].filter(Boolean))],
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
    const currentRaw = tenant.collegeDoc?.attendance_policy || {};
    const currentMin = currentRaw.min_percentage ?? 75;
    const proposedMin = Number(req.body?.min_percentage ?? 75);
    if (Number.isNaN(proposedMin) || proposedMin < 0 || proposedMin > 100) {
      return res.status(400).json({ detail: 'min_percentage must be between 0 and 100.' });
    }

    const currentPolicy = {
      minPercentage: currentMin,
      lateCountsAsPresent: currentRaw.late_counts_as_present !== false,
      excusedCountsAsPresent: currentRaw.excused_counts_as_present !== false,
      approvedLeaveCountsAsPresent: Boolean(currentRaw.approved_leave_counts_as_present),
    };
    const proposedPolicy = {
      minPercentage: proposedMin,
      lateCountsAsPresent: typeof req.body?.late_counts_as_present === 'boolean' ? req.body.late_counts_as_present : currentPolicy.lateCountsAsPresent,
      excusedCountsAsPresent: typeof req.body?.excused_counts_as_present === 'boolean' ? req.body.excused_counts_as_present : currentPolicy.excusedCountsAsPresent,
      approvedLeaveCountsAsPresent: typeof req.body?.approved_leave_counts_as_present === 'boolean' ? req.body.approved_leave_counts_as_present : currentPolicy.approvedLeaveCountsAsPresent,
    };

    const students = await User.find(buildTenantUserFilter(tenant, { role: 'student' }), 'email').lean();
    const emails = students.map((s) => s.email.toLowerCase());
    const [records, cancelledSessionIds] = emails.length
      ? await Promise.all([
          Attendance.find({ student_email: { $in: emails } }, 'student_email session_id status').lean(),
          Session.find({
            ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}),
            status: 'cancelled',
          }).distinct('_id'),
        ])
      : [[], []];

    const cancelledSet = new Set(cancelledSessionIds.map((sid) => sid.toString()));
    const byStudent = new Map();
    for (const r of records) {
      if (r.session_id && cancelledSet.has(String(r.session_id))) continue;
      const email = String(r.student_email || '').toLowerCase();
      if (!byStudent.has(email)) byStudent.set(email, []);
      byStudent.get(email).push(r);
    }

    let currentlyShort = 0;
    let proposedShort = 0;
    for (const studentRecords of byStudent.values()) {
      const currTally = tallyRecords(studentRecords, currentPolicy);
      const propTally = tallyRecords(studentRecords, proposedPolicy);
      const currPct = currTally.percentage ?? 100;
      const propPct = propTally.percentage ?? 100;
      if (currPct < currentMin) currentlyShort++;
      if (propPct < proposedMin) proposedShort++;
    }

    res.json({
      success: true,
      current_min_percentage: currentMin,
      proposed_min_percentage: proposedMin,
      evaluated_students: byStudent.size,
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
    if (!isSameTenant(tenant, leave.college_id ? { college_id: leave.college_id } : stu)) return res.status(403).json({ detail: 'Forbidden.' });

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
    const existingLeave = await Leave.findById(id).lean();
    if (!existingLeave) return res.status(404).json({ detail: 'Leave request not found.' });
    const stu = await User.findOne({ email: existingLeave.user_id }, 'college college_id').lean();
    if (!isSameTenant(tenant, existingLeave.college_id ? { college_id: existingLeave.college_id } : stu)) return res.status(403).json({ detail: 'Forbidden.' });
    if (!['Approved', 'Rejected'].includes(existingLeave.status)) {
      return res.status(409).json({ detail: `Cannot reverse leave in "${existingLeave.status}" status.` });
    }

    const prev = existingLeave.status;
    const cleanRemarks = String(remarks).trim();
    const now = new Date();
    const leave = await Leave.findOneAndUpdate(
      { _id: id, status: { $in: ['Approved', 'Rejected'] } },
      {
        $set: {
          status,
          remarks: cleanRemarks,
          reviewed_by: req.userEmail,
          reviewed_at: now,
          updated_at: now,
        },
        $push: {
          status_history: {
            status,
            actor: req.userEmail,
            note: `Decision reversed from ${prev}: ${cleanRemarks}`,
            timestamp: now,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!leave) {
      return res.status(409).json({ detail: 'Leave status changed concurrently and cannot be reversed.' });
    }

    cache.invalidateAnalyticsForUser(leave.user_id);
    await auditService.log('LEAVE_DECISION_REVERSED', req.userEmail, req.userRole, { leave_id: id, previous_status: prev, new_status: status, remarks: leave.remarks, college_id: tenant.collegeId || leave.college_id }, req.ip, { module: 'LEAVE', entityId: id, collegeId: tenant.collegeId || leave.college_id });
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

    const reviewerUser = await User.findOne(
      { email: reviewer, role: { $in: ['teacher', 'hod', 'principal', 'admin', 'super_admin'] }, account_status: { $ne: 'archived' } },
      'email role college college_id'
    ).lean();
    if (!reviewerUser) {
      return res.status(400).json({ detail: `Reviewer "${reviewer}" was not found or is not an active authorized staff member.` });
    }
    if (reviewerUser.role !== 'super_admin' && dispute.college_id && String(reviewerUser.college_id || '') !== String(dispute.college_id)) {
      return res.status(403).json({ detail: 'Forbidden: Assigned reviewer must belong to the same institution.' });
    }
    if (!isSameTenant(tenant, reviewerUser)) {
      return res.status(403).json({ detail: 'Forbidden: Assigned reviewer belongs to another institution.' });
    }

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
