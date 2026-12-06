'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../../models/User');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const AcademicProgression = require('../../models/AcademicProgression');
const AcademicTerm = require('../../models/AcademicTerm');
const AcademicCohort = require('../../models/AcademicCohort');
const Section = require('../../models/Section');
const SectionAssignment = require('../../models/SectionAssignment');
const AttendanceDispute = require('../../models/AttendanceDispute');
const { getStudentAttendanceSummary } = require('../../services/studentAttendanceService');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const {
  resolveCollegeContext,
  assertStudentInTenant,
  serializeDoc,
  reserveSectionSeat,
  releaseSectionSeat,
  assertOperationNotBlockedByHold,
  syncUserCurrentAcademicSnapshot,
  logEnrolmentAuditAndEvent,
} = require('./enrolment.helpers');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

async function evaluateOneStudent(ctx, studentUser, targetParams = {}, isRepeat = false) {
  const reasons = [];
  const warnings = [];
  const activeEnr = await AcademicEnrolment.findOne({
    college_id: ctx.collegeId,
    student_user_id: studentUser._id,
    status: { $in: ['active', 'on_hold'] },
  }).sort({ created_at: -1 }).lean();

  if (!activeEnr) {
    reasons.push('Student has no active academic enrolment to progress from.');
  }
  if ((studentUser.account_status || 'active') !== 'active') {
    reasons.push(`Account status is "${studentUser.account_status}".`);
  }

  const holdCheck = await assertOperationNotBlockedByHold(ctx.collegeId, studentUser._id, 'promotion');
  if (holdCheck.blocked) {
    reasons.push(holdCheck.detail);
  }

  const openDisputes = await AttendanceDispute.countDocuments({
    college_id: ctx.collegeIdStr,
    student_email: studentUser.email.toLowerCase(),
    status: 'pending',
  });
  if (openDisputes > 0) {
    warnings.push(`${openDisputes} pending attendance dispute(s) awaiting resolution.`);
  }

  let attSummary = null;
  try {
    attSummary = await getStudentAttendanceSummary(studentUser.email.toLowerCase());
  } catch { }
  if (attSummary && attSummary.overall_attendance != null && attSummary.overall_attendance < (attSummary.policy?.minPercentage ?? 75)) {
    warnings.push(`Attendance is ${attSummary.overall_attendance}% (below institutional threshold ${attSummary.policy?.minPercentage ?? 75}%). Attendance eligibility does not auto-block promotion unless policy holds apply.`);
  }

  const targetSem = targetParams.target_semester
    ? Number(targetParams.target_semester)
    : activeEnr
    ? (isRepeat ? activeEnr.semester_number : activeEnr.semester_number + 1)
    : Number(studentUser.semester || 1) + 1;

  if (!isRepeat && activeEnr && targetSem <= activeEnr.semester_number) {
    reasons.push(`Target semester (${targetSem}) must exceed current active semester (${activeEnr.semester_number}) unless creating a repeat enrolment.`);
  }

  if (targetParams.target_term_id) {
    const destTerm = await AcademicTerm.findOne({ _id: targetParams.target_term_id, college_id: ctx.collegeId }).lean();
    if (!destTerm) reasons.push('Destination academic term not found.');
    else if (destTerm.status === 'closed' || destTerm.status === 'archived') {
      reasons.push(`Destination term "${destTerm.name}" is ${destTerm.status}.`);
    }
  }

  if (targetParams.cohort_id && mongoose.Types.ObjectId.isValid(targetParams.cohort_id)) {
    const cohort = await AcademicCohort.findOne({ _id: targetParams.cohort_id, college_id: ctx.collegeId }).lean();
    if (!cohort || cohort.status === 'archived') reasons.push('Selected cohort is inactive or archived.');
  }

  return {
    student_user_id: studentUser._id.toString(),
    email: studentUser.email,
    full_name: studentUser.full_name,
    student_id: studentUser.student_id || studentUser.usn || '',
    from_enrolment_id: activeEnr?._id?.toString() || null,
    current_semester: activeEnr?.semester_number ?? (Number(studentUser.semester) || 1),
    target_semester: targetSem,
    eligible: reasons.length === 0,
    blocking_reasons: reasons,
    warnings,
    attendance_percentage: attSummary?.overall_attendance ?? null,
    attendance_standing: attSummary?.standing || null,
  };
}

async function resolveStudentGroup(ctx, body) {
  let ids = Array.isArray(body.student_ids) ? body.student_ids.filter((id) => mongoose.Types.ObjectId.isValid(id)) : [];
  if (ids.length === 0 && (body.cohort_id || body.programme_id || body.department_id || body.section_id)) {
    const enrFilter = { college_id: ctx.collegeId, status: 'active' };
    if (body.cohort_id && mongoose.Types.ObjectId.isValid(body.cohort_id)) enrFilter.cohort_id = body.cohort_id;
    if (body.programme_id && mongoose.Types.ObjectId.isValid(body.programme_id)) enrFilter.programme_id = body.programme_id;
    if (body.department_id && mongoose.Types.ObjectId.isValid(body.department_id)) enrFilter.department_id = body.department_id;
    if (body.section_id && mongoose.Types.ObjectId.isValid(body.section_id)) enrFilter.section_id = body.section_id;
    const enrs = await AcademicEnrolment.find(enrFilter, 'student_user_id').lean();
    ids = enrs.map((e) => e.student_user_id);
  }
  const excludeSet = new Set(Array.isArray(body.exclude_student_ids) ? body.exclude_student_ids.map(String) : []);
  const finalIds = ids.filter((id) => !excludeSet.has(String(id)));
  if (!finalIds.length) return [];
  return User.find({ _id: { $in: finalIds }, college_id: ctx.collegeIdStr, role: 'student' }).lean();
}

async function previewProgression(tenant, body) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const students = await resolveStudentGroup(ctx, body);
  if (!students.length) return { status: 400, body: { detail: 'No matching students selected for progression preview.' } };

  const isRepeat = body.progression_type === 'repeat';
  const results = [];
  for (const stu of students) {
    results.push(await evaluateOneStudent(ctx, stu, body, isRepeat));
  }

  return {
    status: 200,
    body: {
      success: true,
      total: results.length,
      eligible_count: results.filter((r) => r.eligible).length,
      blocked_count: results.filter((r) => !r.eligible).length,
      preview: results,
    },
  };
}

async function executeProgressionRecord(ctx, tenant, progDoc, actor) {
  const stu = await User.findById(progDoc.student_user_id);
  if (!stu) return { ok: false, reason: 'Student identity not found.' };

  const evalRes = await evaluateOneStudent(
    ctx,
    stu,
    {
      target_semester: progDoc.to_semester,
      target_term_id: progDoc.target_term_id,
    },
    progDoc.progression_type === 'repeat'
  );
  if (!evalRes.eligible) {
    return { ok: false, reason: evalRes.blocking_reasons.join('; ') };
  }

  const prevEnr = await AcademicEnrolment.findById(evalRes.from_enrolment_id);
  if (!prevEnr) return { ok: false, reason: 'Source active enrolment missing.' };

  // Idempotency / duplicate destination enrolment check
  const dupDest = await AcademicEnrolment.findOne({
    college_id: ctx.collegeId,
    student_user_id: stu._id,
    programme_id: prevEnr.programme_id,
    semester_number: progDoc.to_semester,
    status: { $in: ['active', 'pending_approval', 'on_hold'] },
    ...(progDoc.target_term_id ? { term_id: progDoc.target_term_id } : {}),
  }).lean();
  if (dupDest && progDoc.progression_type !== 'repeat') {
    return { ok: false, reason: `Student already has an active enrolment for Semester ${progDoc.to_semester}.` };
  }

  if (progDoc.target_section_id) {
    const seat = await reserveSectionSeat(progDoc.target_section_id, tenant);
    if (!seat.ok) return { ok: false, reason: seat.detail };
  }

  // Close previous enrolment cleanly without touching past attendance rows
  if (prevEnr.section_id) await releaseSectionSeat(prevEnr.section_id);
  await SectionAssignment.updateMany(
    { enrolment_id: prevEnr._id, status: 'active' },
    { $set: { status: 'ended', effective_to: new Date() } }
  );
  prevEnr.status = 'completed';
  prevEnr.end_date = new Date();
  prevEnr.status_reason = progDoc.progression_type === 'repeat' ? 'Closed for repeat term' : `Promoted to Semester ${progDoc.to_semester}`;
  prevEnr.version = (prevEnr.version || 1) + 1;
  await prevEnr.save();

  let newEnr;
  try {
    newEnr = await AcademicEnrolment.create({
      college_id: ctx.collegeId,
      student_user_id: stu._id,
      student_email: stu.email.toLowerCase(),
      admission_id: prevEnr.admission_id,
      previous_enrolment_id: prevEnr._id,
      enrolment_type: progDoc.progression_type === 'repeat' ? 'repeat' : 'promoted',
      campus_id: prevEnr.campus_id,
      department_id: prevEnr.department_id,
      programme_id: prevEnr.programme_id,
      curriculum_id: prevEnr.curriculum_id,
      cohort_id: prevEnr.cohort_id,
      academic_year: progDoc.target_academic_year || prevEnr.academic_year,
      term_id: progDoc.target_term_id || null,
      semester_number: progDoc.to_semester,
      section_id: progDoc.target_section_id || null,
      roll_number: null,
      start_date: new Date(),
      status: 'active',
      activated_by: actor.email,
      activated_at: new Date(),
      created_by: actor.email,
    });
  } catch (err) {
    // Re-open prevEnr and release target seat safely if insert collided
    if (progDoc.target_section_id) await releaseSectionSeat(progDoc.target_section_id);
    prevEnr.status = 'active';
    prevEnr.end_date = null;
    await prevEnr.save();
    if (prevEnr.section_id) await reserveSectionSeat(prevEnr.section_id, tenant).catch(() => { });
    return { ok: false, reason: err.code === 11000 ? 'Duplicate destination enrolment detected.' : err.message };
  }

  if (progDoc.target_section_id) {
    const destSec = await Section.findById(progDoc.target_section_id, 'name').lean();
    await SectionAssignment.create({
      college_id: ctx.collegeId,
      enrolment_id: newEnr._id,
      student_user_id: stu._id,
      student_email: stu.email.toLowerCase(),
      section_id: progDoc.target_section_id,
      section_name: destSec?.name || '',
      effective_from: newEnr.start_date,
      assignment_reason: `Semester ${progDoc.to_semester} progression placement`,
      status: 'active',
      assigned_by: actor.email,
    });
  }

  await syncUserCurrentAcademicSnapshot(stu._id, ctx.collegeId, newEnr, { clearSectionIfUnset: !progDoc.target_section_id });

  progDoc.from_enrolment_id = prevEnr._id;
  progDoc.to_enrolment_id = newEnr._id;
  progDoc.status = 'executed';
  progDoc.executed_by = actor.email;
  progDoc.executed_at = new Date();
  progDoc.error_detail = null;
  await progDoc.save();

  return { ok: true, enrolment: serializeDoc(newEnr) };
}

async function confirmProgression(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const refCheck = await validateRelationshipRefs(tenant, {
    term_id: body.target_term_id,
    section_id: body.target_section_id,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  const students = await resolveStudentGroup(ctx, body);
  if (!students.length) return { status: 400, body: { detail: 'No matching students selected for progression.' } };

  const batchId = body.batch_id || `PROG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const isRepeat = body.progression_type === 'repeat';
  const scheduleFuture = Boolean(body.scheduled_for && new Date(body.scheduled_for) > new Date());
  const succeeded = [];
  const failed = [];

  for (const stu of students) {
    const evalRes = await evaluateOneStudent(ctx, stu, body, isRepeat);
    const idempKey = body.idempotency_key ? `${body.idempotency_key}:${stu._id.toString()}` : null;

    if (idempKey) {
      const prior = await AcademicProgression.findOne({ college_id: ctx.collegeId, idempotency_key: idempKey }).lean();
      if (prior && prior.status === 'executed') {
        succeeded.push({ student_user_id: stu._id.toString(), email: stu.email, enrolment_id: prior.to_enrolment_id?.toString(), idempotent_replay: true });
        continue;
      }
    }

    const progDoc = await AcademicProgression.create({
      college_id: ctx.collegeId,
      batch_id: batchId,
      student_user_id: stu._id,
      student_email: stu.email.toLowerCase(),
      progression_type: isRepeat ? 'repeat' : 'promotion',
      from_enrolment_id: evalRes.from_enrolment_id,
      from_semester: evalRes.current_semester,
      to_semester: evalRes.target_semester,
      target_term_id: body.target_term_id || null,
      target_section_id: body.target_section_id || null,
      target_academic_year: body.target_academic_year || '',
      eligibility_snapshot: evalRes,
      scheduled_for: body.scheduled_for ? new Date(body.scheduled_for) : null,
      reason: String(body.reason || (isRepeat ? 'Repeat semester approved' : 'Semester promotion approved')).slice(0, 300),
      idempotency_key: idempKey,
      status: scheduleFuture ? 'scheduled' : 'approved',
      approved_by: actor.email,
      approved_at: new Date(),
    });

    if (scheduleFuture) {
      succeeded.push({ student_user_id: stu._id.toString(), email: stu.email, status: 'scheduled', progression_id: progDoc._id.toString() });
      continue;
    }

    const execRes = await executeProgressionRecord(ctx, tenant, progDoc, actor);
    if (execRes.ok) {
      succeeded.push({ student_user_id: stu._id.toString(), email: stu.email, enrolment_id: execRes.enrolment.id, progression_id: progDoc._id.toString() });
    } else {
      progDoc.status = 'failed';
      progDoc.error_detail = execRes.reason;
      await progDoc.save();
      failed.push({ student_user_id: stu._id.toString(), email: stu.email, reason: execRes.reason, progression_id: progDoc._id.toString() });
    }
  }

  await logEnrolmentAuditAndEvent({
    action: isRepeat ? 'REPEAT_SEMESTER_PROCESSED' : 'SEMESTER_PROMOTION_PROCESSED',
    domainEvent: isRepeat ? DOMAIN_EVENTS.STUDENT_REPEAT_ENROLMENT_CREATED : DOMAIN_EVENTS.STUDENT_PROMOTED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: batchId,
    details: { batch_id: batchId, succeeded_count: succeeded.length, failed_count: failed.length },
    targetEmails: succeeded.map((s) => s.email),
  });

  return {
    status: 200,
    body: {
      success: failed.length === 0,
      partial_failure: succeeded.length > 0 && failed.length > 0,
      batch_id: batchId,
      succeeded_count: succeeded.length,
      failed_count: failed.length,
      succeeded,
      failed,
    },
  };
}

async function retryFailedBatch(tenant, batchId, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const failedDocs = await AcademicProgression.find({ college_id: ctx.collegeId, batch_id: batchId, status: 'failed' });
  if (!failedDocs.length) return { status: 404, body: { detail: 'No failed records found in this progression batch.' } };

  const succeeded = [];
  const failed = [];
  for (const doc of failedDocs) {
    const out = await executeProgressionRecord(ctx, tenant, doc, actor);
    if (out.ok) succeeded.push({ student_user_id: doc.student_user_id.toString(), email: doc.student_email });
    else {
      doc.error_detail = out.reason;
      await doc.save();
      failed.push({ student_user_id: doc.student_user_id.toString(), email: doc.student_email, reason: out.reason });
    }
  }
  return { status: 200, body: { success: failed.length === 0, batch_id: batchId, succeeded_count: succeeded.length, failed_count: failed.length, succeeded, failed } };
}

async function listProgressions(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.batch_id) filter.batch_id = String(query.batch_id);
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  if (query.student_user_id && mongoose.Types.ObjectId.isValid(query.student_user_id)) filter.student_user_id = query.student_user_id;
  const rows = await AcademicProgression.find(filter).sort({ created_at: -1 }).limit(200).lean();
  return { status: 200, body: { success: true, progressions: rows.map(serializeDoc) } };
}

module.exports = {
  evaluateOneStudent,
  previewProgression,
  confirmProgression,
  retryFailedBatch,
  listProgressions,
};
