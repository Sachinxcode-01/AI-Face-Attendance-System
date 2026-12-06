'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const AcademicTransfer = require('../../models/AcademicTransfer');
const SectionAssignment = require('../../models/SectionAssignment');
const SubjectRegistration = require('../../models/SubjectRegistration');
const Attendance = require('../../models/Attendance');
const Timetable = require('../../models/Timetable');
const Section = require('../../models/Section');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Campus = require('../../models/Campus');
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

const VALID_TYPES = ['section', 'department', 'programme', 'campus'];

async function buildTransferImpact(ctx, student, enr, payload, tenant) {
  const transferType = VALID_TYPES.includes(payload.transfer_type) ? payload.transfer_type : 'section';
  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: payload.to_campus_id,
    department_id: payload.to_department_id,
    programme_id: payload.to_programme_id,
    curriculum_id: payload.to_curriculum_id,
    section_id: payload.to_section_id,
  });
  if (!refCheck.ok) return refCheck;

  const holdCheck = await assertOperationNotBlockedByHold(ctx.collegeId, student._id, 'transfer');
  if (holdCheck.blocked) return { ok: false, status: 409, detail: holdCheck.detail };

  const [fromDept, fromProg, fromSec, fromCamp, destSec, destDept, destProg, destCamp, attCount, activeRegs] = await Promise.all([
    enr.department_id ? Department.findById(enr.department_id, 'name code').lean() : null,
    enr.programme_id ? Course.findById(enr.programme_id, 'name code').lean() : null,
    enr.section_id ? Section.findById(enr.section_id, 'name capacity enrolled_count').lean() : null,
    enr.campus_id ? Campus.findById(enr.campus_id, 'name').lean() : null,
    payload.to_section_id ? Section.findById(payload.to_section_id).lean() : null,
    payload.to_department_id ? Department.findById(payload.to_department_id, 'name code').lean() : null,
    payload.to_programme_id ? Course.findById(payload.to_programme_id, 'name code').lean() : null,
    payload.to_campus_id ? Campus.findById(payload.to_campus_id, 'name').lean() : null,
    Attendance.countDocuments({ college_id: ctx.collegeIdStr, student_email: student.email.toLowerCase() }),
    SubjectRegistration.find({ college_id: ctx.collegeId, enrolment_id: enr._id, status: 'active' }, 'subject_name subject_code').lean(),
  ]);

  if (destSec) {
    const expectedProg = payload.to_programme_id || enr.programme_id.toString();
    if (destSec.course_id.toString() !== String(expectedProg)) {
      return { ok: false, status: 409, detail: 'Destination section does not belong to the target academic programme.' };
    }
    if ((destSec.enrolled_count || 0) >= (destSec.capacity || 60)) {
      return { ok: false, status: 409, detail: `Destination section "${destSec.name}" is at full capacity (${destSec.enrolled_count}/${destSec.capacity || 60}).` };
    }
  }

  const timetableSlots = await Timetable.countDocuments({
    college_id: ctx.collegeIdStr,
    is_cancelled: { $ne: true },
  });

  const fromSnapshot = {
    campus_id: enr.campus_id,
    campus_name: fromCamp?.name || null,
    department_id: enr.department_id,
    department_name: fromDept?.name || null,
    programme_id: enr.programme_id,
    programme_name: fromProg?.name || null,
    curriculum_id: enr.curriculum_id,
    section_id: enr.section_id,
    section_name: fromSec?.name || null,
    semester_number: enr.semester_number,
  };

  const toSnapshot = {
    campus_id: payload.to_campus_id || enr.campus_id,
    campus_name: destCamp?.name || fromCamp?.name || null,
    department_id: payload.to_department_id || enr.department_id,
    department_name: destDept?.name || fromDept?.name || null,
    programme_id: payload.to_programme_id || enr.programme_id,
    programme_name: destProg?.name || fromProg?.name || null,
    curriculum_id: payload.to_curriculum_id || enr.curriculum_id,
    section_id: payload.to_section_id || null,
    section_name: destSec?.name || null,
    semester_number: payload.to_semester ? Number(payload.to_semester) : enr.semester_number,
  };

  const warnings = [];
  if (transferType !== 'section' && activeRegs.length > 0 && (!Array.isArray(payload.subject_mapping) || payload.subject_mapping.length === 0)) {
    warnings.push(`${activeRegs.length} active subject registration(s) exist under the current programme/department and will not be auto-mapped unless specified.`);
  }

  const impactSnapshot = {
    student_email: student.email,
    student_name: student.full_name,
    transfer_type: transferType,
    preserved_attendance_records: attCount,
    active_subject_registrations: activeRegs.length,
    institution_timetable_slots_reviewed: timetableSlots,
    destination_capacity_available: destSec ? Math.max(0, (destSec.capacity || 60) - (destSec.enrolled_count || 0)) : null,
    warnings,
    affected_relationships: [
      'Future timetable eligibility',
      'Teacher class roster',
      'Subject offering & attendance session eligibility',
      'Guardian-facing academic summary',
    ],
    preserved_records: [
      `Previous attendance records (${attCount}) under source assignment`,
      'Previous section assignment history',
      'Prior leave & attendance dispute records',
    ],
  };

  return { ok: true, fromSnapshot, toSnapshot, impactSnapshot, transferType };
}

async function previewTransfer(tenant, body) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, body.student_user_id);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  const enr = body.enrolment_id && mongoose.Types.ObjectId.isValid(body.enrolment_id)
    ? await AcademicEnrolment.findOne({ _id: body.enrolment_id, college_id: ctx.collegeId, student_user_id: student._id }).lean()
    : await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: 'active' }).lean();
  if (!enr) return { status: 404, body: { detail: 'Active student enrolment required for transfer preview.' } };

  const built = await buildTransferImpact(ctx, student, enr, body, tenant);
  if (!built.ok) return { status: built.status, body: { detail: built.detail } };

  return {
    status: 200,
    body: {
      success: true,
      from: built.fromSnapshot,
      to: built.toSnapshot,
      impact: built.impactSnapshot,
    },
  };
}

async function applyTransferExecution(ctx, tenant, transferDoc, actor) {
  const student = await User.findById(transferDoc.student_user_id);
  const enr = await AcademicEnrolment.findById(transferDoc.enrolment_id);
  if (!student || !enr) return { status: 404, detail: 'Enrolment or student record not found at execution time.' };
  if (enr.status !== 'active') return { status: 409, detail: `Cannot execute transfer: source enrolment is "${enr.status}".` };

  const holdCheck = await assertOperationNotBlockedByHold(ctx.collegeId, student._id, 'transfer');
  if (holdCheck.blocked) return { status: 409, detail: holdCheck.detail };

  const to = transferDoc.to_snapshot || {};
  if (to.section_id) {
    const seat = await reserveSectionSeat(to.section_id, tenant);
    if (!seat.ok) return { status: seat.status, detail: seat.detail };
  }

  // Release previous section seat safely & close active SectionAssignment
  if (enr.section_id) {
    await releaseSectionSeat(enr.section_id);
    await SectionAssignment.updateMany(
      { enrolment_id: enr._id, status: 'active' },
      { $set: { status: 'ended', effective_to: transferDoc.effective_date || new Date() } }
    );
  }

  let targetEnr = enr;
  if (transferDoc.transfer_type === 'section') {
    enr.section_id = to.section_id || null;
    enr.version = (enr.version || 1) + 1;
    await enr.save();
  } else {
    // Department / programme / campus transfer creates a distinct sequential enrolment keeping full history
    enr.status = 'transferred';
    enr.end_date = transferDoc.effective_date || new Date();
    enr.status_reason = transferDoc.reason;
    enr.version = (enr.version || 1) + 1;
    await enr.save();

    targetEnr = await AcademicEnrolment.create({
      college_id: ctx.collegeId,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      admission_id: enr.admission_id,
      previous_enrolment_id: enr._id,
      enrolment_type: 'transfer',
      campus_id: to.campus_id || enr.campus_id,
      department_id: to.department_id || enr.department_id,
      programme_id: to.programme_id || enr.programme_id,
      curriculum_id: to.curriculum_id || enr.curriculum_id,
      cohort_id: enr.cohort_id,
      academic_year_id: enr.academic_year_id,
      academic_year: enr.academic_year,
      term_id: enr.term_id,
      semester_number: to.semester_number || enr.semester_number,
      section_id: to.section_id || null,
      roll_number: null, // Roll number cleared on programme/department/campus transfer until allocated
      start_date: transferDoc.effective_date || new Date(),
      status: 'active',
      activated_by: actor.email,
      activated_at: new Date(),
      created_by: actor.email,
    });
    transferDoc.new_enrolment_id = targetEnr._id;
  }

  if (to.section_id) {
    await SectionAssignment.create({
      college_id: ctx.collegeId,
      enrolment_id: targetEnr._id,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      section_id: to.section_id,
      section_name: to.section_name || '',
      roll_number: targetEnr.roll_number,
      effective_from: transferDoc.effective_date || new Date(),
      assignment_reason: `Academic ${transferDoc.transfer_type} transfer: ${transferDoc.reason}`,
      status: 'active',
      assigned_by: actor.email,
    });
  }

  transferDoc.status = 'executed';
  transferDoc.executed_by = actor.email;
  transferDoc.executed_at = new Date();
  await transferDoc.save();

  await syncUserCurrentAcademicSnapshot(student._id, ctx.collegeId, targetEnr, { clearSectionIfUnset: !to.section_id });

  const evtMap = {
    section: DOMAIN_EVENTS.STUDENT_SECTION_TRANSFERRED,
    department: DOMAIN_EVENTS.STUDENT_PROGRAMME_TRANSFERRED,
    programme: DOMAIN_EVENTS.STUDENT_PROGRAMME_TRANSFERRED,
    campus: DOMAIN_EVENTS.STUDENT_CAMPUS_TRANSFERRED,
  };
  await logEnrolmentAuditAndEvent({
    action: `ACADEMIC_TRANSFER_EXECUTED`,
    domainEvent: evtMap[transferDoc.transfer_type] || DOMAIN_EVENTS.STUDENT_TRANSFERRED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: transferDoc._id.toString(),
    details: {
      transfer_type: transferDoc.transfer_type,
      student_email: student.email,
      from: transferDoc.from_snapshot,
      to: transferDoc.to_snapshot,
      reason: transferDoc.reason,
    },
    targetEmails: [student.email],
  });

  return { status: 200, transfer: serializeDoc(transferDoc), enrolment: serializeDoc(targetEnr) };
}

async function createOrExecuteTransfer(tenant, body, actor, { executeImmediately = false } = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!body.reason || !String(body.reason).trim()) {
    return { status: 400, body: { detail: 'Transfer reason is required for audit trail.' } };
  }

  const stuCheck = await assertStudentInTenant(tenant, body.student_user_id);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  const enr = body.enrolment_id && mongoose.Types.ObjectId.isValid(body.enrolment_id)
    ? await AcademicEnrolment.findOne({ _id: body.enrolment_id, college_id: ctx.collegeId, student_user_id: student._id })
    : await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: 'active' });
  if (!enr) return { status: 404, body: { detail: 'No active student enrolment found to transfer.' } };

  const built = await buildTransferImpact(ctx, student, enr, body, tenant);
  if (!built.ok) return { status: built.status, body: { detail: built.detail } };

  const effDate = body.effective_date ? new Date(body.effective_date) : new Date();
  if (Number.isNaN(effDate.getTime())) return { status: 400, body: { detail: 'Invalid effective_date.' } };
  const isFuture = effDate.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10);

  const transferDoc = await AcademicTransfer.create({
    college_id: ctx.collegeId,
    student_user_id: student._id,
    student_email: student.email.toLowerCase(),
    enrolment_id: enr._id,
    transfer_type: built.transferType,
    from_snapshot: built.fromSnapshot,
    to_snapshot: built.toSnapshot,
    impact_snapshot: built.impactSnapshot,
    subject_mapping: Array.isArray(body.subject_mapping) ? body.subject_mapping : [],
    effective_date: effDate,
    reason: String(body.reason).trim().slice(0, 400),
    status: isFuture ? 'scheduled' : executeImmediately ? 'approved' : 'pending',
    requested_by: actor.email,
    approved_by: executeImmediately || isFuture ? actor.email : null,
    approved_at: executeImmediately || isFuture ? new Date() : null,
  });

  if (executeImmediately && !isFuture) {
    const execOut = await applyTransferExecution(ctx, tenant, transferDoc, actor);
    if (execOut.status !== 200) {
      transferDoc.status = 'rejected';
      transferDoc.rejection_reason = execOut.detail;
      await transferDoc.save();
      return { status: execOut.status, body: { detail: execOut.detail } };
    }
    return { status: 200, body: { success: true, transfer: execOut.transfer, enrolment: execOut.enrolment } };
  }

  return { status: 201, body: { success: true, transfer: serializeDoc(transferDoc) } };
}

async function transitionTransfer(tenant, transferId, action, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(transferId)) return { status: 400, body: { detail: 'Invalid transfer ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const tr = await AcademicTransfer.findById(transferId);
  if (!tr) return { status: 404, body: { detail: 'Transfer request not found.' } };
  if (!tenant.isSuperAdmin && tr.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden.' } };
  }

  if (action === 'approve') {
    if (tr.status !== 'pending') return { status: 409, body: { detail: `Cannot approve transfer in status "${tr.status}".` } };
    tr.status = tr.effective_date.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10) ? 'scheduled' : 'approved';
    tr.approved_by = actor.email;
    tr.approved_at = new Date();
    await tr.save();
    return { status: 200, body: { success: true, transfer: serializeDoc(tr) } };
  }
  if (action === 'execute') {
    if (!['approved', 'scheduled', 'pending'].includes(tr.status)) {
      return { status: 409, body: { detail: `Cannot execute transfer in status "${tr.status}".` } };
    }
    if (!tr.approved_by) {
      tr.approved_by = actor.email;
      tr.approved_at = new Date();
    }
    const execOut = await applyTransferExecution(ctx, tenant, tr, actor);
    if (execOut.status !== 200) return { status: execOut.status, body: { detail: execOut.detail } };
    return { status: 200, body: { success: true, transfer: execOut.transfer, enrolment: execOut.enrolment } };
  }
  if (action === 'reject' || action === 'cancel') {
    if (['executed', 'rejected', 'cancelled'].includes(tr.status)) {
      return { status: 409, body: { detail: `Transfer in status "${tr.status}" cannot be ${action}ed.` } };
    }
    tr.status = action === 'reject' ? 'rejected' : 'cancelled';
    tr.rejection_reason = String(body.reason || `${action}ed by administrator`).slice(0, 300);
    await tr.save();
    return { status: 200, body: { success: true, transfer: serializeDoc(tr) } };
  }

  return { status: 400, body: { detail: `Unsupported transfer action "${action}".` } };
}

async function listTransfers(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  if (query.transfer_type && query.transfer_type !== 'all') filter.transfer_type = String(query.transfer_type);
  if (query.student_user_id && mongoose.Types.ObjectId.isValid(query.student_user_id)) filter.student_user_id = query.student_user_id;
  const rows = await AcademicTransfer.find(filter).sort({ created_at: -1 }).limit(150).lean();
  return { status: 200, body: { success: true, transfers: rows.map(serializeDoc) } };
}

module.exports = {
  previewTransfer,
  createOrExecuteTransfer,
  transitionTransfer,
  listTransfers,
};
