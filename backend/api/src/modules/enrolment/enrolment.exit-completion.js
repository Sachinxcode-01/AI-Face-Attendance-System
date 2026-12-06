'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const StudentAdmission = require('../../models/StudentAdmission');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const SectionAssignment = require('../../models/SectionAssignment');
const SubjectRegistration = require('../../models/SubjectRegistration');
const AcademicTransfer = require('../../models/AcademicTransfer');
const AcademicProgression = require('../../models/AcademicProgression');
const AcademicHold = require('../../models/AcademicHold');
const ProgrammeCompletion = require('../../models/ProgrammeCompletion');
const StudentIdentifierRecord = require('../../models/StudentIdentifierRecord');
const Section = require('../../models/Section');
const Attendance = require('../../models/Attendance');
const AttendanceDispute = require('../../models/AttendanceDispute');
const Leave = require('../../models/Leave');
const { getStudentAttendanceSummary } = require('../../services/studentAttendanceService');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const {
  resolveCollegeContext,
  assertStudentInTenant,
  serializeDoc,
  csvCell,
  reserveSectionSeat,
  releaseSectionSeat,
  assertOperationNotBlockedByHold,
  syncUserCurrentAcademicSnapshot,
  logEnrolmentAuditAndEvent,
} = require('./enrolment.helpers');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

async function withdrawStudent(tenant, studentUserId, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, studentUserId);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  if (!body.reason || !String(body.reason).trim()) {
    return { status: 400, body: { detail: 'Withdrawal reason is required.' } };
  }

  const activeEnr = await AcademicEnrolment.findOne({
    college_id: ctx.collegeId,
    student_user_id: student._id,
    status: { $in: ['active', 'on_hold', 'temporary_break'] },
  });
  if (!activeEnr) return { status: 409, body: { detail: 'Student has no active enrolment to withdraw.' } };

  if (activeEnr.section_id) await releaseSectionSeat(activeEnr.section_id);
  const effDate = body.effective_date ? new Date(body.effective_date) : new Date();
  await SectionAssignment.updateMany({ enrolment_id: activeEnr._id, status: 'active' }, { $set: { status: 'ended', effective_to: effDate } });
  await SubjectRegistration.updateMany({ enrolment_id: activeEnr._id, status: 'active' }, { $set: { status: 'dropped', dropped_at: effDate, drop_reason: 'Student withdrawal' } });

  activeEnr.status = 'withdrawn';
  activeEnr.end_date = effDate;
  activeEnr.status_reason = String(body.reason).trim().slice(0, 400);
  activeEnr.version = (activeEnr.version || 1) + 1;
  await activeEnr.save();

  // Preserve global User identity cleanly (do NOT delete User); mark institution membership inactive if no active enrolments remain
  if (Array.isArray(student.institutions)) {
    const m = student.institutions.find((inst) => String(inst.college_id) === ctx.collegeIdStr);
    if (m) m.status = 'inactive';
  }
  student.version = (student.version || 1) + 1;
  await student.save();

  await logEnrolmentAuditAndEvent({
    action: 'STUDENT_WITHDRAWN',
    domainEvent: DOMAIN_EVENTS.ENROLMENT_WITHDRAWN,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: activeEnr._id.toString(),
    details: { student_email: student.email, reason: activeEnr.status_reason, effective_date: effDate },
    targetEmails: [student.email],
  });

  return { status: 200, body: { success: true, enrolment: serializeDoc(activeEnr) } };
}

async function manageAcademicBreak(tenant, studentUserId, mode, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, studentUserId);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  if (mode === 'start') {
    const enr = await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: 'active' });
    if (!enr) return { status: 409, body: { detail: 'Active enrolment required to initiate a temporary academic break.' } };
    enr.status = 'temporary_break';
    enr.status_reason = String(body.reason || 'Approved temporary academic break').slice(0, 300);
    enr.version = (enr.version || 1) + 1;
    await enr.save();
    await logEnrolmentAuditAndEvent({
      action: 'ACADEMIC_BREAK_STARTED',
      domainEvent: DOMAIN_EVENTS.ENROLMENT_UPDATED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: enr._id.toString(),
      details: { student_email: student.email, reason: enr.status_reason },
      targetEmails: [student.email],
    });
    return { status: 200, body: { success: true, enrolment: serializeDoc(enr) } };
  }

  const enr = await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: 'temporary_break' });
  if (!enr) return { status: 409, body: { detail: 'No temporary academic break found for this student.' } };
  enr.status = 'active';
  enr.status_reason = String(body.reason || 'Returned from academic break').slice(0, 300);
  enr.version = (enr.version || 1) + 1;
  await enr.save();
  await syncUserCurrentAcademicSnapshot(student._id, ctx.collegeId, enr, { accountStatus: 'active' });
  await logEnrolmentAuditAndEvent({
    action: 'ACADEMIC_BREAK_ENDED',
    domainEvent: DOMAIN_EVENTS.ENROLMENT_ACTIVATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: enr._id.toString(),
    details: { student_email: student.email },
    targetEmails: [student.email],
  });
  return { status: 200, body: { success: true, enrolment: serializeDoc(enr) } };
}

async function readmitStudent(tenant, studentUserId, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, studentUserId);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  const prevWithdrawn = await AcademicEnrolment.findOne({
    college_id: ctx.collegeId,
    student_user_id: student._id,
    status: { $in: ['withdrawn', 'completed', 'archived'] },
  }).sort({ created_at: -1 }).lean();

  if (!prevWithdrawn) {
    return { status: 409, body: { detail: 'No previous withdrawn/completed enrolment history found to re-admit.' } };
  }

  const existingActive = await AcademicEnrolment.findOne({
    college_id: ctx.collegeId,
    student_user_id: student._id,
    status: { $in: ['active', 'on_hold', 'temporary_break'] },
  }).lean();
  if (existingActive) {
    return { status: 409, body: { detail: 'Student already has an active enrolment.' } };
  }

  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id || prevWithdrawn.campus_id,
    department_id: body.department_id || prevWithdrawn.department_id,
    programme_id: body.programme_id || prevWithdrawn.programme_id,
    term_id: body.term_id,
    section_id: body.section_id,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  if (body.section_id) {
    const seat = await reserveSectionSeat(body.section_id, tenant);
    if (!seat.ok) return { status: seat.status, body: { detail: seat.detail } };
  }

  const newEnr = await AcademicEnrolment.create({
    college_id: ctx.collegeId,
    student_user_id: student._id,
    student_email: student.email.toLowerCase(),
    admission_id: prevWithdrawn.admission_id,
    previous_enrolment_id: prevWithdrawn._id,
    enrolment_type: 'readmission',
    campus_id: body.campus_id || prevWithdrawn.campus_id,
    department_id: body.department_id || prevWithdrawn.department_id,
    programme_id: body.programme_id || prevWithdrawn.programme_id,
    curriculum_id: body.curriculum_id || prevWithdrawn.curriculum_id,
    cohort_id: body.cohort_id || prevWithdrawn.cohort_id,
    academic_year: body.academic_year || prevWithdrawn.academic_year,
    term_id: body.term_id || null,
    semester_number: Number(body.semester_number) || prevWithdrawn.semester_number,
    section_id: body.section_id || null,
    start_date: body.start_date ? new Date(body.start_date) : new Date(),
    status: 'active',
    status_reason: String(body.reason || 'Authorised re-admission').slice(0, 300),
    activated_by: actor.email,
    activated_at: new Date(),
    created_by: actor.email,
  });

  if (body.section_id) {
    const sec = await Section.findById(body.section_id, 'name').lean();
    await SectionAssignment.create({
      college_id: ctx.collegeId,
      enrolment_id: newEnr._id,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      section_id: body.section_id,
      section_name: sec?.name || '',
      effective_from: newEnr.start_date,
      assignment_reason: 'Re-admission placement',
      status: 'active',
      assigned_by: actor.email,
    });
  }

  await syncUserCurrentAcademicSnapshot(student._id, ctx.collegeId, newEnr, { accountStatus: 'active' });

  await logEnrolmentAuditAndEvent({
    action: 'STUDENT_READMITTED',
    domainEvent: DOMAIN_EVENTS.STUDENT_READMITTED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: newEnr._id.toString(),
    details: { student_email: student.email, previous_enrolment_id: prevWithdrawn._id.toString(), semester: newEnr.semester_number },
    targetEmails: [student.email],
  });

  return { status: 201, body: { success: true, enrolment: serializeDoc(newEnr) } };
}

async function recordProgrammeCompletion(tenant, body, actor, { markGraduation = false } = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, body.student_user_id);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  const holdCheck = await assertOperationNotBlockedByHold(ctx.collegeId, student._id, markGraduation ? 'graduation' : 'completion');
  if (holdCheck.blocked) return { status: 409, body: { detail: holdCheck.detail, holds: holdCheck.holds } };

  if (!body.verification_evidence || !String(body.verification_evidence).trim()) {
    return { status: 400, body: { detail: 'Authorised academic verification_evidence is required before recording completion or graduation.' } };
  }

  const latestEnr = await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ semester_number: -1, created_at: -1 });
  if (!latestEnr) return { status: 404, body: { detail: 'No academic enrolment found for completion.' } };

  if (markGraduation && !body.confirm_graduation) {
    return { status: 400, body: { detail: 'Explicit graduation confirmation (confirm_graduation=true) is required.' } };
  }

  let comp = await ProgrammeCompletion.findOne({ college_id: ctx.collegeId, student_user_id: student._id, programme_id: latestEnr.programme_id });
  if (!comp) {
    comp = new ProgrammeCompletion({
      college_id: ctx.collegeId,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      programme_id: latestEnr.programme_id,
      curriculum_id: latestEnr.curriculum_id,
      cohort_id: latestEnr.cohort_id,
      final_enrolment_id: latestEnr._id,
      verification_evidence: String(body.verification_evidence).trim().slice(0, 500),
      approved_by: actor.email,
      approved_at: new Date(),
    });
  }

  const now = new Date();
  comp.status = markGraduation ? 'graduated' : 'completed';
  comp.completion_date = comp.completion_date || (body.completion_date ? new Date(body.completion_date) : now);
  comp.verification_evidence = String(body.verification_evidence).trim().slice(0, 500);
  if (markGraduation) {
    comp.graduation_recorded = true;
    comp.graduation_date = body.graduation_date ? new Date(body.graduation_date) : now;
    comp.certificate_reference = body.certificate_reference ? String(body.certificate_reference).trim() : null;
    comp.graduated_by = actor.email;
  }
  await comp.save();

  // End all active enrolments & free seats; preserve historical records untouched
  const openEnrs = await AcademicEnrolment.find({ college_id: ctx.collegeId, student_user_id: student._id, status: { $in: ['active', 'on_hold', 'temporary_break'] } });
  for (const e of openEnrs) {
    if (e.section_id) await releaseSectionSeat(e.section_id);
    await SectionAssignment.updateMany({ enrolment_id: e._id, status: 'active' }, { $set: { status: 'ended', effective_to: now } });
    await SubjectRegistration.updateMany({ enrolment_id: e._id, status: 'active' }, { $set: { status: 'completed' } });
    e.status = 'completed';
    e.end_date = now;
    e.status_reason = markGraduation ? 'Programme graduated' : 'Programme completed';
    await e.save();
  }

  await logEnrolmentAuditAndEvent({
    action: markGraduation ? 'STUDENT_GRADUATION_RECORDED' : 'STUDENT_PROGRAMME_COMPLETED',
    domainEvent: markGraduation ? DOMAIN_EVENTS.STUDENT_GRADUATION_RECORDED : DOMAIN_EVENTS.STUDENT_PROGRAMME_COMPLETED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: comp._id.toString(),
    details: { student_email: student.email, status: comp.status, certificate_reference: comp.certificate_reference },
    targetEmails: [student.email],
  });

  return { status: 200, body: { success: true, completion: serializeDoc(comp) } };
}

async function listCompletions(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const rows = await ProgrammeCompletion.find({ college_id: ctx.collegeId }).sort({ created_at: -1 }).limit(200).lean();
  return { status: 200, body: { success: true, completions: rows.map(serializeDoc) } };
}

async function exportCompletionsCsv(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const rows = await ProgrammeCompletion.find({ college_id: ctx.collegeId }).sort({ created_at: -1 }).lean();
  const headers = ['Student Email', 'Status', 'Completion Date', 'Graduated', 'Graduation Date', 'Certificate Ref', 'Approved By', 'Evidence'];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([
      r.student_email,
      r.status,
      r.completion_date ? new Date(r.completion_date).toISOString().slice(0, 10) : '',
      r.graduation_recorded ? 'Yes' : 'No',
      r.graduation_date ? new Date(r.graduation_date).toISOString().slice(0, 10) : '',
      r.certificate_reference || '',
      r.approved_by,
      r.verification_evidence,
    ].map(csvCell).join(','));
  }
  return { status: 200, csv: lines.join('\n') };
}

// ─── Authoritative Academic Detail, Chronological Timeline, Dashboard, Integrity Scan ──
async function getStudentAcademicHistory(tenant, studentUserId) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, studentUserId);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  const [admissions, enrolments, assignments, registrations, transfers, progressions, holds, identifiers, completion, attSummary] = await Promise.all([
    StudentAdmission.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ created_at: -1 }).lean(),
    AcademicEnrolment.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ start_date: -1, created_at: -1 }).lean(),
    SectionAssignment.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ effective_from: -1 }).lean(),
    SubjectRegistration.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ created_at: -1 }).lean(),
    AcademicTransfer.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ created_at: -1 }).lean(),
    AcademicProgression.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ created_at: -1 }).lean(),
    AcademicHold.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ created_at: -1 }).lean(),
    StudentIdentifierRecord.find({ college_id: ctx.collegeId, student_user_id: student._id }).sort({ assigned_at: -1 }).lean(),
    ProgrammeCompletion.findOne({ college_id: ctx.collegeId, student_user_id: student._id }).lean(),
    getStudentAttendanceSummary(student.email.toLowerCase()).catch(() => null),
  ]);

  const timeline = [];
  for (const a of admissions) {
    timeline.push({ event_type: 'ADMISSION', title: `Admission (${a.status}) — ${a.admission_number || 'Draft'}`, effective_date: a.approved_at || a.admission_date || a.created_at, actor: a.approved_by || a.created_by, resource_id: a._id.toString() });
  }
  for (const e of enrolments) {
    timeline.push({ event_type: 'ENROLMENT', title: `Semester ${e.semester_number} (${e.enrolment_type}) — ${e.status}`, effective_date: e.activated_at || e.start_date || e.created_at, actor: e.activated_by || e.created_by, resource_id: e._id.toString() });
  }
  for (const t of transfers) {
    timeline.push({ event_type: 'TRANSFER', title: `${t.transfer_type} transfer (${t.status})`, effective_date: t.executed_at || t.effective_date || t.created_at, actor: t.executed_by || t.requested_by, reason: t.reason, previous: t.from_snapshot, next: t.to_snapshot, resource_id: t._id.toString() });
  }
  for (const p of progressions) {
    timeline.push({ event_type: 'PROGRESSION', title: `Sem ${p.from_semester || '?'} -> Sem ${p.to_semester} (${p.progression_type}: ${p.status})`, effective_date: p.executed_at || p.created_at, actor: p.executed_by || p.approved_by, reason: p.reason, resource_id: p._id.toString() });
  }
  for (const h of holds) {
    timeline.push({ event_type: 'HOLD', title: `Academic Hold (${h.category}: ${h.status})`, effective_date: h.resolved_at || h.created_at, actor: h.resolved_by || h.created_by, reason: h.reason, resource_id: h._id.toString() });
  }
  if (completion) {
    timeline.push({ event_type: 'COMPLETION', title: `Programme ${completion.status}`, effective_date: completion.graduation_date || completion.completion_date, actor: completion.graduated_by || completion.approved_by, resource_id: completion._id.toString() });
  }
  timeline.sort((a, b) => new Date(b.effective_date || 0).getTime() - new Date(a.effective_date || 0).getTime());

  return {
    status: 200,
    body: {
      success: true,
      student: {
        id: student._id.toString(),
        full_name: student.full_name,
        email: student.email,
        student_id: student.student_id,
        usn: student.usn,
        roll_number: student.roll_number,
        account_status: student.account_status,
      },
      admissions: admissions.map(serializeDoc),
      enrolments: enrolments.map(serializeDoc),
      section_assignments: assignments.map(serializeDoc),
      subject_registrations: registrations.map(serializeDoc),
      transfers: transfers.map(serializeDoc),
      progressions: progressions.map(serializeDoc),
      holds: holds.map(serializeDoc),
      identifiers: identifiers.map(serializeDoc),
      completion: serializeDoc(completion),
      attendance_summary: attSummary ? { overall_attendance: attSummary.overall_attendance, total_present: attSummary.total_present, total_conducted: attSummary.total_conducted, standing: attSummary.standing } : null,
      timeline,
    },
  };
}

async function getEnrolmentDashboard(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const [
    totalAdmitted,
    pendingAdmissions,
    activeEnrolments,
    pendingEnrolments,
    withoutSection,
    repeatEnrolments,
    withdrawnEnrolments,
    completedProgrammes,
    archivedEnrolments,
    pendingTransfers,
    activeHolds,
    sections,
  ] = await Promise.all([
    StudentAdmission.countDocuments({ college_id: ctx.collegeId, status: 'approved' }),
    StudentAdmission.countDocuments({ college_id: ctx.collegeId, status: { $in: ['draft', 'pending_verification', 'pending_approval'] } }),
    AcademicEnrolment.countDocuments({ college_id: ctx.collegeId, status: 'active' }),
    AcademicEnrolment.countDocuments({ college_id: ctx.collegeId, status: { $in: ['draft', 'pending_approval'] } }),
    AcademicEnrolment.countDocuments({ college_id: ctx.collegeId, status: 'active', section_id: null }),
    AcademicEnrolment.countDocuments({ college_id: ctx.collegeId, enrolment_type: 'repeat', status: { $ne: 'archived' } }),
    AcademicEnrolment.countDocuments({ college_id: ctx.collegeId, status: 'withdrawn' }),
    ProgrammeCompletion.countDocuments({ college_id: ctx.collegeId, status: { $in: ['completed', 'graduated'] } }),
    AcademicEnrolment.countDocuments({ college_id: ctx.collegeId, status: 'archived' }),
    AcademicTransfer.countDocuments({ college_id: ctx.collegeId, status: { $in: ['pending', 'approved', 'scheduled'] } }),
    AcademicHold.countDocuments({ college_id: ctx.collegeId, status: 'active' }),
    Section.find({ status: 'active' }, 'capacity enrolled_count').lean(),
  ]);

  const totalCap = sections.reduce((acc, s) => acc + (s.capacity || 60), 0);
  const totalOcc = sections.reduce((acc, s) => acc + (s.enrolled_count || 0), 0);

  return {
    status: 200,
    body: {
      success: true,
      metrics: {
        total_admitted: totalAdmitted,
        pending_admissions: pendingAdmissions,
        active_enrolments: activeEnrolments,
        pending_enrolments: pendingEnrolments,
        without_section: withoutSection,
        repeat_enrolments: repeatEnrolments,
        pending_transfers: pendingTransfers,
        active_holds: activeHolds,
        withdrawn_enrolments: withdrawnEnrolments,
        completed_programmes: completedProgrammes,
        archived_enrolments: archivedEnrolments,
        capacity_utilisation_pct: totalCap > 0 ? Math.round((totalOcc / totalCap) * 100) : 0,
      },
    },
  };
}

async function runEnrolmentValidation(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const issues = [];

  const [activeEnrs, duplicateActiveAgg, studentsWithoutEnr] = await Promise.all([
    AcademicEnrolment.find({ college_id: ctx.collegeId, status: 'active' }, 'student_user_id student_email section_id roll_number').lean(),
    AcademicEnrolment.aggregate([
      { $match: { college_id: ctx.collegeId, status: 'active' } },
      { $group: { _id: '$student_user_id', count: { $sum: 1 }, emails: { $first: '$student_email' } } },
      { $match: { count: { $gt: 1 } } },
    ]),
    User.find({ college_id: ctx.collegeIdStr, role: 'student', account_status: 'active' }, 'email full_name').limit(200).lean(),
  ]);

  for (const d of duplicateActiveAgg) {
    issues.push({ severity: 'high', category: 'duplicate_active_enrolment', student_email: d.emails, detail: `${d.count} overlapping active enrolments detected.` });
  }
  const activeStuIds = new Set(activeEnrs.map((e) => e.student_user_id.toString()));
  for (const s of studentsWithoutEnr) {
    if (!activeStuIds.has(s._id.toString())) {
      issues.push({ severity: 'medium', category: 'missing_active_enrolment', student_email: s.email, student_user_id: s._id.toString(), detail: `Active student "${s.full_name}" has no active AcademicEnrolment record.` });
    }
  }
  for (const e of activeEnrs) {
    if (!e.section_id) {
      issues.push({ severity: 'low', category: 'missing_section', student_email: e.student_email, enrolment_id: e._id.toString(), detail: 'Active enrolment has no section assigned.' });
    }
    if (!e.roll_number) {
      issues.push({ severity: 'low', category: 'missing_roll_number', student_email: e.student_email, enrolment_id: e._id.toString(), detail: 'Active enrolment is missing an allocated roll number.' });
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      total_issues: issues.length,
      issues: issues.slice(0, 100),
    },
  };
}

module.exports = {
  withdrawStudent,
  manageAcademicBreak,
  readmitStudent,
  recordProgrammeCompletion,
  listCompletions,
  exportCompletionsCsv,
  getStudentAcademicHistory,
  getEnrolmentDashboard,
  runEnrolmentValidation,
};
