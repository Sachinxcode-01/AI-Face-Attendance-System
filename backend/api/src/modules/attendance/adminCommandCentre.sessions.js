'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../../models/User');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const AttendanceDispute = require('../../models/AttendanceDispute');
const Leave = require('../../models/Leave');
const AttendanceAnomaly = require('../../models/AttendanceAnomaly');
const AttendanceReconciliation = require('../../models/AttendanceReconciliation');
const AttendanceFinalisationLock = require('../../models/AttendanceFinalisationLock');
const AttendanceAuditLog = require('../../models/AttendanceAuditLog');
const ScheduledOccurrence = require('../../models/ScheduledOccurrence');
const Department = require('../../models/Department');

const { tallyRecords } = require('./attendance.calculator');
const { evaluateFacultySessionAuthority } = require('../faculty/faculty.authorization');
const { transitionSessionState, computeRemainingSeconds } = require('../../services/teacherService');
const { issueAttendanceQrToken } = require('../../utils/attendanceQr');
const auditService = require('../../services/auditService');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../admin/interconnection.service');
const { emitStreamEvent } = require('./attendance.events');
const {
  ok,
  fail,
  escapeRegex,
  resolveTenantPolicy,
  requireTenantCollegeId,
  buildSessionTenantFilter,
  getSessionForTenant,
  resolveEligibleStudentsForSession,
  getEffectiveSessionStatus,
} = require('./adminCommandCentre.helpers');

async function getCommandDashboard(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const policy = resolveTenantPolicy(tenant);
  const studentFilter = { role: 'student', account_status: { $ne: 'archived' } };
  if (tenant.collegeId) studentFilter.college_id = tenant.collegeId;
  if (query.department) studentFilter.department = String(query.department).trim();
  if (query.section) studentFilter.section = String(query.section).trim();
  if (query.semester) studentFilter.semester = String(query.semester).trim();
  if (query.academic_year) studentFilter.academic_year = String(query.academic_year).trim();

  const students = await User.find(studentFilter, 'email department section semester').lean();
  const studentEmails = students.map((s) => s.email.toLowerCase());
  const studentByEmail = new Map(students.map((s) => [s.email.toLowerCase(), s]));

  const sessionFilter = await buildSessionTenantFilter(tenant);
  if (query.department) sessionFilter.department = String(query.department).trim();
  if (query.section) sessionFilter.section = String(query.section).trim();

  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);

  const attFilter = {
    is_voided: { $ne: true },
    ...(studentEmails.length > 0 ? { student_email: { $in: studentEmails } } : { _id: null }),
  };
  if (query.start_date || query.end_date) {
    attFilter.timestamp = {};
    if (query.start_date) {
      const s = new Date(String(query.start_date));
      if (!Number.isNaN(s.getTime())) attFilter.timestamp.$gte = s;
    }
    if (query.end_date) {
      const e = new Date(String(query.end_date));
      if (!Number.isNaN(e.getTime())) attFilter.timestamp.$lte = e;
    }
    if (Object.keys(attFilter.timestamp).length === 0) delete attFilter.timestamp;
  }

  const [
    allSessions,
    allRecords,
    openAnomalies,
    pendingReconciliations,
    openDisputes,
    pendingLeaves,
    activeLocks,
  ] = await Promise.all([
    Session.find(sessionFilter).sort({ start_time: -1 }).limit(300).lean(),
    Attendance.find(attFilter, 'student_email session_id status verified_by source subject department timestamp is_finalised is_voided').lean(),
    AttendanceAnomaly.countDocuments({ ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}), status: { $in: ['open', 'acknowledged'] } }),
    AttendanceReconciliation.countDocuments({ ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}), status: { $in: ['pending', 'in_review'] } }),
    AttendanceDispute.countDocuments({ ...(studentEmails.length ? { student_email: { $in: studentEmails } } : { _id: null }), status: { $in: ['Pending', 'Under Review', 'Clarification', 'Escalated'] } }),
    Leave.countDocuments({ ...(studentEmails.length ? { user_id: { $in: studentEmails } } : { _id: null }), status: { $in: ['Pending', 'Clarification'] } }),
    AttendanceFinalisationLock.countDocuments({ ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}), status: 'finalised' }),
  ]);

  let activeSessions = 0;
  let scheduledReadySessions = 0;
  let awaitingReviewSessions = 0;
  let finalisedSessions = 0;
  let todaySessions = 0;
  const cancelledSessionIds = new Set();

  for (const s of allSessions) {
    const st = getEffectiveSessionStatus(s);
    if (['active', 'paused', 'resumed'].includes(st)) activeSessions++;
    if (['scheduled', 'ready'].includes(st)) scheduledReadySessions++;
    if (['closed', 'under_review'].includes(st)) awaitingReviewSessions++;
    if (st === 'finalised') finalisedSessions++;
    if (st === 'cancelled') cancelledSessionIds.add(s._id.toString());
    if (s.start_time && new Date(s.start_time) >= todayStart && st !== 'cancelled') todaySessions++;
  }

  const validRecords = allRecords.filter((r) => !r.session_id || !cancelledSessionIds.has(String(r.session_id)));
  const todayRecords = validRecords.filter((r) => r.timestamp && new Date(r.timestamp) >= todayStart);

  const overallTally = tallyRecords(validRecords, policy);
  const todayTally = tallyRecords(todayRecords, policy);

  const byStudent = new Map();
  const byDept = new Map();
  const bySource = { face: 0, qr: 0, manual: 0, bulk: 0, kiosk: 0, import: 0, correction: 0 };

  for (const r of validRecords) {
    const em = String(r.student_email || '').toLowerCase();
    if (!byStudent.has(em)) byStudent.set(em, []);
    byStudent.get(em).push(r);

    const st = studentByEmail.get(em);
    const dept = st?.department || r.department || 'Unassigned';
    if (!byDept.has(dept)) byDept.set(dept, []);
    byDept.get(dept).push(r);

    const src = String(r.source || r.verified_by || 'manual').toLowerCase();
    if (Object.prototype.hasOwnProperty.call(bySource, src)) bySource[src]++;
    else bySource.manual++;
  }

  let shortageCount = 0;
  let criticalShortageCount = 0;
  for (const recs of byStudent.values()) {
    const t = tallyRecords(recs, policy);
    if (t.percentage !== null && t.percentage < policy.minPercentage) {
      shortageCount++;
      if (t.percentage < Math.max(0, policy.minPercentage - 10)) criticalShortageCount++;
    }
  }

  const departmentBreakdown = [...byDept.entries()].map(([dept, recs]) => {
    const t = tallyRecords(recs, policy);
    return {
      department: dept,
      conducted: t.conducted,
      attended: t.attended,
      missed: t.missed,
      rate_pct: t.percentage,
    };
  }).sort((a, b) => (a.rate_pct ?? 100) - (b.rate_pct ?? 100));

  return ok({
    policy,
    kpis: {
      total_students: students.length,
      active_sessions: activeSessions,
      scheduled_ready_sessions: scheduledReadySessions,
      awaiting_review_sessions: awaitingReviewSessions,
      finalised_sessions: finalisedSessions,
      today_sessions: todaySessions,
      today_marked_records: todayRecords.length,
      today_attended: todayTally.attended,
      today_conducted: todayTally.conducted,
      today_missed: todayTally.missed,
      today_late: todayTally.late,
      today_excused: todayTally.excused,
      today_leave: todayTally.leave,
      today_rate_pct: todayTally.percentage,
      overall_attended: overallTally.attended,
      overall_conducted: overallTally.conducted,
      overall_rate_pct: overallTally.percentage,
      shortage_students_count: shortageCount,
      critical_shortage_count: criticalShortageCount,
      open_anomalies_count: openAnomalies,
      pending_reconciliations_count: pendingReconciliations,
      open_disputes_count: openDisputes,
      pending_leaves_count: pendingLeaves,
      active_locks_count: activeLocks,
    },
    by_source: bySource,
    department_breakdown: departmentBreakdown,
    synced_at: new Date().toISOString(),
  });
}

async function listSessionsAdmin(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const filter = await buildSessionTenantFilter(tenant);
  if (query.status && query.status !== 'all') filter.status = String(query.status).trim();
  if (query.department) filter.department = String(query.department).trim();
  if (query.section) filter.section = String(query.section).trim();
  if (query.semester) filter.semester = String(query.semester).trim();
  if (query.subject) filter.subject = new RegExp(escapeRegex(String(query.subject).trim()), 'i');
  if (query.teacher_id) filter.teacher_id = new RegExp(`^${escapeRegex(String(query.teacher_id).trim())}$`, 'i');
  if (query.q) {
    const re = new RegExp(escapeRegex(String(query.q).trim()), 'i');
    filter.$and = [...(filter.$and || []), { $or: [{ subject: re }, { subject_code: re }, { teacher_id: re }, { section: re }, { room: re }] }];
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 30));
  const skip = (page - 1) * limit;

  const [total, sessions] = await Promise.all([
    Session.countDocuments(filter),
    Session.find(filter).sort({ start_time: -1, scheduled_start: -1, _id: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const sessionIds = sessions.map((s) => s._id.toString());
  const teacherEmails = [...new Set(sessions.map((s) => String(s.teacher_id || '').toLowerCase()).filter(Boolean))];
  const [counts, teachers] = await Promise.all([
    sessionIds.length
      ? Attendance.aggregate([
        { $match: { session_id: { $in: sessionIds }, is_voided: { $ne: true } } },
        {
          $group: {
            _id: '$session_id',
            total: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
            late: { $sum: { $cond: [{ $eq: ['$status', 'Late'] }, 1, 0] } },
            absent: { $sum: { $cond: [{ $eq: ['$status', 'Absent'] }, 1, 0] } },
            face: { $sum: { $cond: [{ $eq: ['$verified_by', 'face'] }, 1, 0] } },
            qr: { $sum: { $cond: [{ $eq: ['$verified_by', 'qr'] }, 1, 0] } },
            manual: { $sum: { $cond: [{ $eq: ['$verified_by', 'manual'] }, 1, 0] } },
          },
        },
      ])
      : [],
    teacherEmails.length ? User.find({ email: { $in: teacherEmails } }, 'email full_name').lean() : [],
  ]);

  const countMap = new Map(counts.map((c) => [c._id, c]));
  const teacherMap = new Map(teachers.map((t) => [t.email.toLowerCase(), t.full_name]));

  return ok({
    total,
    page,
    limit,
    sessions: sessions.map((s) => {
      const idStr = s._id.toString();
      const c = countMap.get(idStr) || { total: 0, present: 0, late: 0, absent: 0, face: 0, qr: 0, manual: 0 };
      const effectiveStatus = getEffectiveSessionStatus(s);
      return {
        id: idStr,
        subject: s.subject,
        subject_code: s.subject_code || '',
        teacher_id: s.teacher_id,
        teacher_name: teacherMap.get(String(s.teacher_id || '').toLowerCase()) || s.teacher_id,
        department: s.department || '',
        section: s.section || '',
        semester: s.semester || '',
        room: s.room || '',
        session_type: s.session_type || 'lecture',
        status: effectiveStatus,
        is_active: Boolean(s.is_active),
        start_time: s.start_time || s.scheduled_start || null,
        expires_at: s.expires_at || null,
        closed_at: s.closed_at || null,
        finalised_at: s.finalised_at || null,
        finalised_by: s.finalised_by || null,
        remaining_seconds: computeRemainingSeconds(s),
        attendance_count: c.total,
        present_count: c.present,
        late_count: c.late,
        absent_count: c.absent,
        method_counts: { face: c.face, qr: c.qr, manual: c.manual },
        telemetry: s.telemetry || { duplicate_attempts: 0, failed_verifications: 0, pending_verifications: 0 },
      };
    }),
  });
}

async function getLiveMonitor(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const filter = await buildSessionTenantFilter(tenant, {
    $or: [
      { is_active: true },
      { status: { $in: ['scheduled', 'ready', 'active', 'paused', 'resumed', 'under_review'] } },
    ],
  });
  if (query.department) filter.department = String(query.department).trim();
  if (query.section) filter.section = String(query.section).trim();

  const liveSessions = await Session.find(filter).sort({ start_time: -1, scheduled_start: 1 }).limit(50).lean();
  const sessionIds = liveSessions.map((s) => s._id.toString());
  const teacherEmails = [...new Set(liveSessions.map((s) => String(s.teacher_id || '').toLowerCase()).filter(Boolean))];

  const [counts, teachers] = await Promise.all([
    sessionIds.length
      ? Attendance.aggregate([
        { $match: { session_id: { $in: sessionIds }, is_voided: { $ne: true } } },
        {
          $group: {
            _id: '$session_id',
            marked: { $sum: 1 },
            present: { $sum: { $cond: [{ $eq: ['$status', 'Present'] }, 1, 0] } },
            late: { $sum: { $cond: [{ $eq: ['$status', 'Late'] }, 1, 0] } },
            absent: { $sum: { $cond: [{ $eq: ['$status', 'Absent'] }, 1, 0] } },
            excused: { $sum: { $cond: [{ $in: ['$status', ['Excused', 'Excused absence']] }, 1, 0] } },
            face: { $sum: { $cond: [{ $eq: ['$verified_by', 'face'] }, 1, 0] } },
            qr: { $sum: { $cond: [{ $eq: ['$verified_by', 'qr'] }, 1, 0] } },
            manual: { $sum: { $cond: [{ $eq: ['$verified_by', 'manual'] }, 1, 0] } },
          },
        },
      ])
      : [],
    teacherEmails.length ? User.find({ email: { $in: teacherEmails } }, 'email full_name').lean() : [],
  ]);

  const countMap = new Map(counts.map((c) => [c._id, c]));
  const teacherMap = new Map(teachers.map((t) => [t.email.toLowerCase(), t.full_name]));

  const items = [];
  for (const s of liveSessions) {
    const idStr = s._id.toString();
    const roster = await resolveEligibleStudentsForSession(tenant, s);
    const eligibleCount = roster.filter((r) => r.eligible).length;
    const c = countMap.get(idStr) || { marked: 0, present: 0, late: 0, absent: 0, excused: 0, face: 0, qr: 0, manual: 0 };
    items.push({
      id: idStr,
      subject: s.subject,
      subject_code: s.subject_code || '',
      teacher_id: s.teacher_id,
      teacher_name: teacherMap.get(String(s.teacher_id || '').toLowerCase()) || s.teacher_id,
      department: s.department || '',
      section: s.section || '',
      semester: s.semester || '',
      room: s.room || '',
      status: getEffectiveSessionStatus(s),
      is_active: Boolean(s.is_active),
      start_time: s.start_time || s.scheduled_start || null,
      expires_at: s.expires_at || null,
      remaining_seconds: computeRemainingSeconds(s),
      eligible_count: eligibleCount,
      marked_count: c.marked,
      unrecorded_count: Math.max(0, eligibleCount - c.marked),
      present_count: c.present,
      late_count: c.late,
      absent_count: c.absent,
      excused_count: c.excused,
      method_counts: { face: c.face, qr: c.qr, manual: c.manual },
      telemetry: s.telemetry || { duplicate_attempts: 0, failed_verifications: 0, pending_verifications: 0 },
    });
  }

  return ok({ live_sessions: items, synced_at: new Date().toISOString() });
}

async function createAdminSession(tenant, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const teacherEmail = String(body.teacher_email || body.teacher_id || '').trim().toLowerCase();
  const subject = String(body.subject || '').trim();
  if (!teacherEmail || !subject) {
    return fail('teacher_email and subject are required.');
  }

  const teacherUser = await User.findOne(
    {
      email: new RegExp(`^${escapeRegex(teacherEmail)}$`, 'i'),
      role: { $in: ['teacher', 'faculty', 'hod', 'principal', 'admin', 'super_admin'] },
      account_status: { $ne: 'archived' },
    },
    'email full_name role account_status college_id college department academic_year'
  ).lean();
  if (!teacherUser) return fail('Target faculty/instructor account not found.', 404);
  if (tenant.collegeId && teacherUser.college_id && String(teacherUser.college_id) !== String(tenant.collegeId)) {
    return fail('Forbidden: Target faculty belongs to another institution.', 403);
  }

  const collegeId = tenant.collegeId || teacherUser.college_id;
  if (body.override_faculty_authority !== true) {
    const authRes = await evaluateFacultySessionAuthority({
      teacherUser,
      subject,
      section: body.section ? String(body.section).trim() : undefined,
    });
    if (!authRes.allowed) {
      return fail(authRes.detail, authRes.status || 403);
    }
  } else if (!body.override_reason || String(body.override_reason).trim().length < 5) {
    return fail('override_reason (min 5 chars) is required when overriding faculty authority.');
  }

  let occDoc = null;
  if (body.occurrence_id) {
    if (!mongoose.Types.ObjectId.isValid(body.occurrence_id)) return fail('Invalid occurrence_id.');
    occDoc = await ScheduledOccurrence.findById(body.occurrence_id).lean();
    if (!occDoc) return fail('Scheduled occurrence not found.', 404);
    const existingOccSession = await Session.findOne({
      occurrence_id: occDoc._id,
      status: { $in: ['scheduled', 'ready', 'active', 'paused', 'resumed', 'under_review', 'finalised'] },
    }).lean();
    if (existingOccSession) {
      return fail('A session already exists for this timetable occurrence.', 409, { existing_session_id: existingOccSession._id.toString() });
    }
  }

  const requestedStatus = ['scheduled', 'ready', 'active'].includes(String(body.status || 'active').toLowerCase())
    ? String(body.status || 'active').toLowerCase()
    : 'active';

  if (requestedStatus === 'active') {
    const dup = await Session.findOne({ teacher_id: teacherUser.email.toLowerCase(), subject, is_active: true }).lean();
    if (dup) {
      return fail('An active session already exists for this faculty and subject.', 409, { existing_session_id: dup._id.toString() });
    }
  }

  const now = new Date();
  const durationMinutes = Math.min(240, Math.max(10, parseInt(body.duration_minutes || 60, 10) || 60));
  const methods = Array.isArray(body.verification_methods) && body.verification_methods.length > 0
    ? body.verification_methods
    : ['qr', 'face', 'manual'];

  let sessionDoc;
  try {
    sessionDoc = await Session.create({
      teacher_id: teacherUser.email.toLowerCase(),
      college_id: collegeId || undefined,
      department: body.department ? String(body.department).trim() : (occDoc?.department_id ? undefined : teacherUser.department),
      department_id: body.department_id || occDoc?.department_id || null,
      programme_id: body.programme_id || occDoc?.programme_id || null,
      section: body.section ? String(body.section).trim() : undefined,
      section_id: body.section_id || occDoc?.section_id || null,
      semester: body.semester ? String(body.semester).trim() : undefined,
      subject,
      subject_code: body.subject_code ? String(body.subject_code).trim() : undefined,
      subject_id: body.subject_id || occDoc?.subject_id || null,
      academic_year: body.academic_year || teacherUser.academic_year || undefined,
      academic_year_id: body.academic_year_id || null,
      academic_term_id: body.academic_term_id || null,
      room: body.room ? String(body.room).trim() : (occDoc?.room || undefined),
      session_type: ['lecture', 'lab', 'tutorial', 'seminar', 'makeup'].includes(body.session_type) ? body.session_type : 'lecture',
      occurrence_id: occDoc?._id || null,
      timetable_version_id: occDoc?.timetable_version_id || null,
      duration: `${durationMinutes} min`,
      duration_minutes: durationMinutes,
      late_threshold_minutes: Math.min(60, Math.max(1, parseInt(body.late_threshold_minutes || 15, 10) || 15)),
      verification_methods: methods,
      status: requestedStatus,
      is_active: requestedStatus === 'active',
      scheduled_start: body.scheduled_start ? new Date(body.scheduled_start) : now,
      start_time: requestedStatus === 'active' ? now : undefined,
      expires_at: requestedStatus === 'active' ? new Date(now.getTime() + durationMinutes * 60000) : undefined,
      qr_code: `SF-ADM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      created_by_email: actor.email,
      created_by_role: actor.role,
    });
  } catch (createErr) {
    if (createErr?.code === 11000) {
      return fail('Duplicate active/scheduled session conflict.', 409);
    }
    throw createErr;
  }

  const dynamicQr = requestedStatus === 'active' && methods.includes('qr')
    ? issueAttendanceQrToken(sessionDoc)
    : null;

  await AttendanceAuditLog.create({
    actor_email: actor.email,
    college_id: collegeId,
    role: actor.role,
    action: 'SESSION_CREATED',
    target_resource: `session:${sessionDoc._id.toString()}`,
    details: { subject, teacher_email: teacherUser.email, status: requestedStatus, created_by_admin: true },
    ip_address: actor.ip || '127.0.0.1',
  }).catch(() => {});

  const eventName = requestedStatus === 'active' ? DOMAIN_EVENTS.SESSION_STARTED : DOMAIN_EVENTS.TIMETABLE_UPDATED;
  emitAdminDomainEvent(eventName, {
    collegeId,
    actorEmail: actor.email,
    resourceType: 'session',
    resourceId: sessionDoc._id.toString(),
    summary: { subject, status: requestedStatus, section: sessionDoc.section },
    targetEmails: [teacherUser.email],
  });
  emitStreamEvent(collegeId, { event: eventName, session_id: sessionDoc._id.toString(), subject, status: requestedStatus });

  return ok({
    session: {
      id: sessionDoc._id.toString(),
      subject: sessionDoc.subject,
      teacher_id: sessionDoc.teacher_id,
      status: sessionDoc.status,
      is_active: sessionDoc.is_active,
      section: sessionDoc.section || '',
      start_time: sessionDoc.start_time || null,
      ...(dynamicQr ? { qr_token: dynamicQr.token, qr_expires_at: dynamicQr.expires_at } : {}),
    },
  }, 201);
}

async function interveneSession(tenant, sessionId, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const { err: lookupErr, session } = await getSessionForTenant(tenant, sessionId);
  if (lookupErr) return lookupErr;

  const action = String(body.action || '').trim().toLowerCase();
  const reason = String(body.reason || '').trim();
  if (!action) return fail('action is required.');
  if (!reason || reason.length < 3) return fail('An audit reason (min 3 characters) is required for session intervention.');

  const result = await transitionSessionState({
    sessionId,
    actorEmail: actor.email,
    actorRole: actor.role,
    action,
    reason,
    extendMinutes: body.extend_minutes,
    autoMarkAbsent: Boolean(body.auto_mark_absent),
    reqIp: actor.ip || '127.0.0.1',
  });

  if (result.errorStatus) {
    return fail(result.detail, result.errorStatus);
  }

  const nextStatus = result.status;
  if (nextStatus === 'finalised') {
    const collegeId = session.college_id || tenant.collegeId || 'default';
    const lockedCount = await Attendance.countDocuments({ session_id: sessionId, is_voided: { $ne: true } });
    await Attendance.updateMany(
      { session_id: sessionId },
      { $set: { is_finalised: true, finalised_at: new Date(), finalised_by: actor.email } }
    );
    await AttendanceFinalisationLock.create({
      college_id: collegeId,
      scope: 'session',
      scope_ref_id: sessionId,
      department: session.department || null,
      section: session.section || null,
      subject: session.subject || null,
      status: 'finalised',
      locked_session_count: 1,
      locked_record_count: lockedCount,
      locked_by: actor.email,
      locked_at: new Date(),
      reason,
    }).catch(() => {});
  }

  const evtMap = {
    active: DOMAIN_EVENTS.SESSION_STARTED,
    paused: DOMAIN_EVENTS.SESSION_PAUSED,
    resumed: DOMAIN_EVENTS.SESSION_RESUMED,
    closed: DOMAIN_EVENTS.SESSION_CLOSED,
    cancelled: DOMAIN_EVENTS.SESSION_CLOSED,
    finalised: DOMAIN_EVENTS.ATTENDANCE_FINALISED,
    archived: DOMAIN_EVENTS.SESSION_ARCHIVED,
  };
  const domainEvent = evtMap[nextStatus] || DOMAIN_EVENTS.SESSION_CLOSED;
  const collegeId = session.college_id || tenant.collegeId || null;
  emitAdminDomainEvent(domainEvent, {
    collegeId,
    actorEmail: actor.email,
    resourceType: 'session',
    resourceId: sessionId,
    summary: { subject: session.subject, status: nextStatus, reason },
    targetEmails: session.teacher_id ? [session.teacher_id] : [],
  });
  emitStreamEvent(collegeId, { event: domainEvent, session_id: sessionId, status: nextStatus, subject: session.subject });

  await auditService.log(`ADMIN_SESSION_${action.toUpperCase()}`, actor.email, actor.role, {
    session_id: sessionId,
    previous_status: result.previous_status,
    next_status: nextStatus,
    reason,
    college_id: collegeId,
  }, actor.ip || '127.0.0.1', { module: 'ATTENDANCE', entityId: sessionId, collegeId });

  return ok(result);
}

async function getSessionEligibleRoster(tenant, sessionId) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const { err: lookupErr, session } = await getSessionForTenant(tenant, sessionId);
  if (lookupErr) return lookupErr;

  const [eligibleList, records] = await Promise.all([
    resolveEligibleStudentsForSession(tenant, session),
    Attendance.find({ session_id: sessionId, is_voided: { $ne: true } }).lean(),
  ]);

  const recordByEmail = new Map(records.map((r) => [String(r.student_email || '').toLowerCase(), r]));
  const roster = [];
  const seenEmails = new Set();

  for (const item of eligibleList) {
    const email = item.student.email.toLowerCase();
    seenEmails.add(email);
    const rec = recordByEmail.get(email);
    roster.push({
      student_email: email,
      full_name: item.student.full_name,
      student_id: item.student.student_id || item.student.usn || '',
      roll_number: item.student.roll_number || '',
      department: item.student.department || '',
      section: item.student.section || '',
      semester: item.student.semester || '',
      eligible: item.eligible,
      eligibility_reason: item.eligibility_reason,
      attendance_id: rec ? rec._id.toString() : null,
      status: rec ? rec.status : 'Unrecorded',
      verified_by: rec ? rec.verified_by : null,
      source: rec ? (rec.source || rec.verified_by) : null,
      is_finalised: Boolean(rec?.is_finalised),
      timestamp: rec ? rec.timestamp : null,
    });
  }

  // Include any legacy/override records not in the active eligible cohort
  const extraEmails = records.map((r) => String(r.student_email || '').toLowerCase()).filter((e) => !seenEmails.has(e));
  if (extraEmails.length > 0) {
    const extras = await User.find({ email: { $in: extraEmails } }, 'email full_name student_id usn roll_number department section semester').lean();
    const extraMap = new Map(extras.map((u) => [u.email.toLowerCase(), u]));
    for (const email of extraEmails) {
      const rec = recordByEmail.get(email);
      const u = extraMap.get(email);
      roster.push({
        student_email: email,
        full_name: u?.full_name || email,
        student_id: u?.student_id || u?.usn || '',
        roll_number: u?.roll_number || '',
        department: u?.department || '',
        section: u?.section || '',
        semester: u?.semester || '',
        eligible: false,
        eligibility_reason: 'Recorded outside current active cohort',
        attendance_id: rec._id.toString(),
        status: rec.status,
        verified_by: rec.verified_by,
        source: rec.source || rec.verified_by,
        is_finalised: Boolean(rec.is_finalised),
        timestamp: rec.timestamp,
      });
    }
  }

  const summary = {
    total_roster: roster.length,
    eligible_count: roster.filter((r) => r.eligible).length,
    recorded_count: roster.filter((r) => r.status !== 'Unrecorded').length,
    unrecorded_count: roster.filter((r) => r.eligible && r.status === 'Unrecorded').length,
    present_count: roster.filter((r) => r.status === 'Present').length,
    late_count: roster.filter((r) => r.status === 'Late').length,
    absent_count: roster.filter((r) => r.status === 'Absent').length,
    excused_count: roster.filter((r) => ['Excused', 'Excused absence'].includes(r.status)).length,
  };

  return ok({
    session: {
      id: session._id.toString(),
      subject: session.subject,
      section: session.section || '',
      semester: session.semester || '',
      department: session.department || '',
      teacher_id: session.teacher_id,
      status: getEffectiveSessionStatus(session),
      is_active: Boolean(session.is_active),
      start_time: session.start_time || null,
    },
    roster,
    summary,
  });
}

module.exports = {
  getCommandDashboard,
  listSessionsAdmin,
  getLiveMonitor,
  createAdminSession,
  interveneSession,
  getSessionEligibleRoster,
};
