'use strict';

const mongoose = require('mongoose');
const crypto = require('crypto');

const User = require('../../models/User');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const AcademicHold = require('../../models/AcademicHold');
const SubjectRegistration = require('../../models/SubjectRegistration');
const Section = require('../../models/Section');
const AttendanceAuditLog = require('../../models/AttendanceAuditLog');

const { DEFAULT_POLICY } = require('./attendance.calculator');
const { emitStreamEvent } = require('./attendance.events');
const { normalizeManualStatus, getEffectiveSessionStatus } = require('../../services/teacherService');
const { evaluateAttendanceEligibility } = require('../enrolment/enrolment.eligibility');
const auditService = require('../../services/auditService');
const notificationService = require('../../services/notificationService');
const { notifyAuthorizedGuardians } = require('../../services/guardianService');
const { emitAdminDomainEvent, DOMAIN_EVENTS } = require('../admin/interconnection.service');
const cache = require('../../utils/cache');

const ok = (body, status = 200) => ({ status, body: { success: true, ...body } });
const fail = (detail, status = 400, extra = {}) => ({ status, body: { success: false, detail, ...extra } });

function escapeRegex(val) {
  return String(val || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function csvCell(val) {
  let s = val === null || val === undefined ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return '"' + s.replace(/"/g, '""') + '"';
}

function resolveTenantPolicy(tenant) {
  const p = tenant?.collegeDoc?.attendance_policy || {};
  return {
    minPercentage: typeof p.min_percentage === 'number' ? p.min_percentage : DEFAULT_POLICY.minPercentage,
    approvedLeaveCountsAsPresent: Boolean(p.approved_leave_counts_as_present),
    excusedCountsAsPresent: p.excused_counts_as_present !== undefined ? Boolean(p.excused_counts_as_present) : DEFAULT_POLICY.excusedCountsAsPresent,
    lateCountsAsPresent: p.late_counts_as_present !== undefined ? Boolean(p.late_counts_as_present) : DEFAULT_POLICY.lateCountsAsPresent,
    disputeDeadlineDays: typeof p.dispute_deadline_days === 'number' ? p.dispute_deadline_days : 14,
    halfDayWeight: typeof p.half_day_weight === 'number' ? p.half_day_weight : 0.5,
    academicYear: p.academic_year || '2026-2027',
    currentSemester: p.current_semester || 'Current Semester',
  };
}

function requireTenantCollegeId(tenant) {
  if (!tenant.isSuperAdmin && !tenant.collegeId) {
    return fail('Institution assignment is required for administrative attendance operations.', 403);
  }
  return null;
}

async function buildSessionTenantFilter(tenant, extra = {}) {
  const base = { ...extra };
  if (tenant.collegeId) {
    const teacherEmails = await User.find(
      { college_id: tenant.collegeId, role: { $in: ['teacher', 'faculty', 'hod', 'principal', 'admin'] } },
      'email'
    ).distinct('email');
    base.$or = [
      { college_id: tenant.collegeId },
      ...(teacherEmails.length > 0 ? [{ college_id: { $in: [null, ''] }, teacher_id: { $in: teacherEmails } }] : []),
    ];
  } else if (!tenant.isSuperAdmin) {
    base._id = null;
  }
  return base;
}

async function getSessionForTenant(tenant, sessionId) {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    return { err: fail('Invalid session ID.', 400) };
  }
  const sess = await Session.findById(sessionId);
  if (!sess) return { err: fail('Session not found.', 404) };
  if (tenant.collegeId && sess.college_id && String(sess.college_id) !== String(tenant.collegeId)) {
    return { err: fail('Forbidden: Cross-institution session access denied.', 403) };
  }
  if (tenant.collegeId && !sess.college_id) {
    const teacher = await User.findOne({ email: String(sess.teacher_id || '').toLowerCase() }, 'college_id').lean();
    if (!teacher || String(teacher.college_id || '') !== String(tenant.collegeId)) {
      return { err: fail('Forbidden: Cross-institution session access denied.', 403) };
    }
  }
  return { session: sess };
}

async function resolveEligibleStudentsForSession(tenant, sessionDoc) {
  const collegeId = sessionDoc.college_id || tenant.collegeId;
  const studentFilter = { role: 'student', account_status: { $ne: 'archived' } };
  if (collegeId) studentFilter.college_id = collegeId;
  if (sessionDoc.department) studentFilter.department = sessionDoc.department;

  const candidates = await User.find(
    studentFilter,
    'email full_name student_id usn roll_number department course semester section academic_year college_id account_status'
  ).sort({ full_name: 1 }).lean();

  if (candidates.length === 0) return [];

  const candidateIds = candidates.map((c) => c._id);
  const [enrolments, holds] = await Promise.all([
    AcademicEnrolment.find({ student_user_id: { $in: candidateIds } }).lean(),
    AcademicHold.find({ student_user_id: { $in: candidateIds }, status: 'active', blocked_operations: 'attendance' }).lean(),
  ]);

  const activeEnrByStudent = new Map();
  const anyEnrByStudent = new Set();
  const now = new Date();
  for (const e of enrolments) {
    const sid = String(e.student_user_id);
    anyEnrByStudent.add(sid);
    if (e.status === 'active' && (!e.start_date || new Date(e.start_date) <= now) && (!e.end_date || new Date(e.end_date) >= now)) {
      activeEnrByStudent.set(sid, e);
    }
  }

  const holdReasonByStudent = new Map();
  for (const h of holds) {
    const sid = String(h.student_user_id);
    holdReasonByStudent.set(sid, h.reason || 'Active academic hold');
  }

  const activeEnrIds = [...activeEnrByStudent.values()].map((e) => e._id);
  const sectionIds = [...new Set([...activeEnrByStudent.values()].map((e) => e.section_id).filter(Boolean).map(String))];
  const [regs, sections] = await Promise.all([
    activeEnrIds.length ? SubjectRegistration.find({ enrolment_id: { $in: activeEnrIds }, status: 'active' }, 'enrolment_id subject_name subject_code').lean() : [],
    sectionIds.length ? Section.find({ _id: { $in: sectionIds } }, 'name').lean() : [],
  ]);

  const regsByEnr = new Map();
  for (const r of regs) {
    const eid = String(r.enrolment_id);
    if (!regsByEnr.has(eid)) regsByEnr.set(eid, []);
    regsByEnr.get(eid).push(r);
  }
  const sectionNameById = new Map(sections.map((s) => [String(s._id), String(s.name || '').trim()]));

  const sessSection = sessionDoc.section ? String(sessionDoc.section).trim().toUpperCase() : '';
  const sessSemester = sessionDoc.semester ? String(sessionDoc.semester).trim().toUpperCase() : '';
  const sessSubLower = String(sessionDoc.subject || '').trim().toLowerCase();
  const sessSubCodeLower = String(sessionDoc.subject_code || '').trim().toLowerCase();

  const resolved = [];
  for (const st of candidates) {
    const sid = String(st._id);
    let eligible = true;
    let reason = 'Eligible';

    if ((st.account_status || 'active') !== 'active') {
      eligible = false;
      reason = `Account ${st.account_status}`;
    } else if (holdReasonByStudent.has(sid)) {
      eligible = false;
      reason = `Academic hold: ${holdReasonByStudent.get(sid)}`;
    } else if (anyEnrByStudent.has(sid)) {
      const enr = activeEnrByStudent.get(sid);
      if (!enr) {
        eligible = false;
        reason = 'No active academic enrolment';
      } else {
        const enrSecName = enr.section_id ? (sectionNameById.get(String(enr.section_id)) || '').toUpperCase() : String(st.section || '').trim().toUpperCase();
        if (sessSection && enrSecName && enrSecName !== sessSection) {
          continue; // Different section cohort
        }
        const enrRegs = regsByEnr.get(String(enr._id)) || [];
        if (enrRegs.length > 0 && sessSubLower) {
          const matchedSub = enrRegs.some(
            (r) => String(r.subject_name || '').trim().toLowerCase() === sessSubLower ||
              (sessSubCodeLower && String(r.subject_code || '').trim().toLowerCase() === sessSubCodeLower)
          );
          if (!matchedSub) {
            eligible = false;
            reason = `Not registered for ${sessionDoc.subject}`;
          }
        }
      }
    } else {
      // Legacy fallback: filter out non-matching cohort sections/semesters
      const stSec = String(st.section || '').trim().toUpperCase();
      const stSem = String(st.semester || '').trim().toUpperCase();
      if (sessSection && stSec && stSec !== sessSection) continue;
      if (sessSemester && stSem && stSem !== sessSemester) continue;
    }

    resolved.push({ student: st, eligible, eligibility_reason: reason });
  }

  return resolved;
}

async function emitAttendanceSideEffects({
  collegeId,
  actor,
  record,
  prevStatus,
  newStatus,
  reason,
  source = 'manual',
  domainEvent = DOMAIN_EVENTS.ATTENDANCE_CORRECTED,
  auditAction = 'MANUAL_ATTENDANCE',
  notifyStudent = true,
}) {
  const email = String(record.student_email || '').toLowerCase();
  const idStr = record._id ? record._id.toString() : String(record.id || '');
  cache.invalidateAnalyticsForUser(email);

  await AttendanceAuditLog.create({
    actor_email: actor.email,
    college_id: collegeId || record.college_id || undefined,
    role: actor.role,
    action: auditAction,
    target_resource: `attendance:${idStr || record.session_id}`,
    details: {
      attendance_id: idStr || undefined,
      session_id: record.session_id,
      student_email: email,
      previous_status: prevStatus,
      new_status: newStatus,
      source,
      reason,
      college_id: collegeId || record.college_id,
    },
    ip_address: actor.ip || '127.0.0.1',
  }).catch(() => {});

  await auditService.log(auditAction, actor.email, actor.role, {
    attendance_id: idStr || undefined,
    session_id: record.session_id,
    student_email: email,
    previous_status: prevStatus,
    new_status: newStatus,
    source,
    reason,
    college_id: collegeId || record.college_id,
  }, actor.ip || '127.0.0.1', { module: 'ATTENDANCE', entityId: idStr || record.session_id, collegeId: collegeId || record.college_id });

  const payload = {
    collegeId: collegeId || record.college_id || null,
    actorEmail: actor.email,
    resourceType: 'attendance',
    resourceId: idStr || record.session_id,
    summary: { previous_status: prevStatus, new_status: newStatus, subject: record.subject, source },
    targetEmails: [email],
  };
  emitAdminDomainEvent(domainEvent, payload);
  emitStreamEvent(payload.collegeId, { event: domainEvent, ...payload });

  if (notifyStudent) {
    notificationService.createNotification(
      email,
      'Attendance Record Updated',
      `${record.subject || 'Class Session'}: status updated from ${prevStatus} to ${newStatus} (${reason}).`,
      'attendance',
      ['Absent', 'Late'].includes(newStatus) ? 'High' : 'Info',
      { attendance_id: idStr, session_id: record.session_id }
    ).catch(() => {});

    notifyAuthorizedGuardians(email, {
      title: `Ward Attendance: ${newStatus}`,
      message: `${record.subject || 'Class'}: status recorded as ${newStatus} (${reason}).`,
      type: 'attendance',
      priority: ['Absent', 'Late'].includes(newStatus) ? 'High' : 'Info',
      extraData: { attendance_id: idStr, session_id: record.session_id },
    }).catch(() => {});
  }
}

module.exports = {
  ok,
  fail,
  escapeRegex,
  csvCell,
  resolveTenantPolicy,
  requireTenantCollegeId,
  buildSessionTenantFilter,
  getSessionForTenant,
  resolveEligibleStudentsForSession,
  emitAttendanceSideEffects,
  normalizeManualStatus,
  getEffectiveSessionStatus,
  evaluateAttendanceEligibility,
  randomReceipt: (prefix = 'SF-MN') => `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
};
