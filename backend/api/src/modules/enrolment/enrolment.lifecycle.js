'use strict';

const mongoose = require('mongoose');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const SectionAssignment = require('../../models/SectionAssignment');
const SubjectRegistration = require('../../models/SubjectRegistration');
const SubjectOffering = require('../../models/SubjectOffering');
const AcademicHold = require('../../models/AcademicHold');
const AcademicTerm = require('../../models/AcademicTerm');
const Curriculum = require('../../models/Curriculum');
const Section = require('../../models/Section');
const Subject = require('../../models/Subject');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Campus = require('../../models/Campus');
const Attendance = require('../../models/Attendance');
const User = require('../../models/User');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const {
  resolveCollegeContext,
  assertStudentInTenant,
  escapeRegex,
  serializeDoc,
  reserveSectionSeat,
  releaseSectionSeat,
  assertOperationNotBlockedByHold,
  syncUserCurrentAcademicSnapshot,
  logEnrolmentAuditAndEvent,
} = require('./enrolment.helpers');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

async function enrichEnrolments(docs) {
  if (!docs.length) return [];
  const deptIds = [...new Set(docs.map((d) => d.department_id).filter(Boolean).map(String))];
  const progIds = [...new Set(docs.map((d) => d.programme_id).filter(Boolean).map(String))];
  const secIds = [...new Set(docs.map((d) => d.section_id).filter(Boolean).map(String))];
  const campIds = [...new Set(docs.map((d) => d.campus_id).filter(Boolean).map(String))];
  const termIds = [...new Set(docs.map((d) => d.term_id).filter(Boolean).map(String))];
  const stuIds = [...new Set(docs.map((d) => d.student_user_id).filter(Boolean).map(String))];

  const [depts, progs, secs, camps, terms, users] = await Promise.all([
    deptIds.length ? Department.find({ _id: { $in: deptIds } }, 'name code').lean() : [],
    progIds.length ? Course.find({ _id: { $in: progIds } }, 'name code').lean() : [],
    secIds.length ? Section.find({ _id: { $in: secIds } }, 'name capacity enrolled_count').lean() : [],
    campIds.length ? Campus.find({ _id: { $in: campIds } }, 'name code').lean() : [],
    termIds.length ? AcademicTerm.find({ _id: { $in: termIds } }, 'name term_number status').lean() : [],
    stuIds.length ? User.find({ _id: { $in: stuIds } }, 'full_name email student_id usn roll_number account_status').lean() : [],
  ]);

  const toMap = (a) => new Map(a.map((x) => [x._id.toString(), x]));
  const dMap = toMap(depts);
  const pMap = toMap(progs);
  const sMap = toMap(secs);
  const cMap = toMap(camps);
  const tMap = toMap(terms);
  const uMap = toMap(users);

  return docs.map((d) => {
    const out = serializeDoc(d);
    const u = d.student_user_id ? uMap.get(String(d.student_user_id)) : null;
    out.student_name = u?.full_name || out.student_email;
    out.student_id = u?.student_id || u?.usn || null;
    out.department_name = d.department_id ? dMap.get(String(d.department_id))?.name || null : null;
    out.programme_name = d.programme_id ? pMap.get(String(d.programme_id))?.name || null : null;
    out.programme_code = d.programme_id ? pMap.get(String(d.programme_id))?.code || null : null;
    out.section_name = d.section_id ? sMap.get(String(d.section_id))?.name || null : null;
    out.campus_name = d.campus_id ? cMap.get(String(d.campus_id))?.name || null : null;
    out.term_name = d.term_id ? tMap.get(String(d.term_id))?.name || null : null;
    return out;
  });
}

async function listEnrolments(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));
  const filter = { college_id: ctx.collegeId };

  if (query.status && query.status !== 'all') filter.status = String(query.status);
  if (query.campus_id && mongoose.Types.ObjectId.isValid(query.campus_id)) filter.campus_id = query.campus_id;
  if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) filter.department_id = query.department_id;
  if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
  if (query.cohort_id && mongoose.Types.ObjectId.isValid(query.cohort_id)) filter.cohort_id = query.cohort_id;
  if (query.term_id && mongoose.Types.ObjectId.isValid(query.term_id)) filter.term_id = query.term_id;
  if (query.section_id && mongoose.Types.ObjectId.isValid(query.section_id)) filter.section_id = query.section_id;
  if (query.semester_number) filter.semester_number = Number(query.semester_number);
  if (query.academic_year && query.academic_year !== 'all') filter.academic_year = String(query.academic_year);
  if (query.student_user_id && mongoose.Types.ObjectId.isValid(query.student_user_id)) filter.student_user_id = query.student_user_id;

  if (query.q && String(query.q).trim()) {
    const rx = new RegExp(escapeRegex(String(query.q).trim()), 'i');
    const matchingUsers = await User.find({ college_id: ctx.collegeIdStr, role: 'student', $or: [{ full_name: rx }, { email: rx }, { student_id: rx }, { usn: rx }, { roll_number: rx }] }, '_id').lean();
    const matchedIds = matchingUsers.map((u) => u._id);
    filter.$or = [{ student_email: rx }, { roll_number: rx }, ...(matchedIds.length ? [{ student_user_id: { $in: matchedIds } }] : [])];
  }

  const [total, docs] = await Promise.all([
    AcademicEnrolment.countDocuments(filter),
    AcademicEnrolment.find(filter).sort({ created_at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
  ]);

  return { status: 200, body: { success: true, total, page, limit, enrolments: await enrichEnrolments(docs) } };
}

async function createEnrolment(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, body.student_user_id);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  if (!body.department_id || !body.programme_id) {
    return { status: 400, body: { detail: 'department_id and programme_id are required.' } };
  }

  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: body.programme_id,
    curriculum_id: body.curriculum_id,
    cohort_id: body.cohort_id,
    academic_year_id: body.academic_year_id,
    term_id: body.term_id,
    section_id: body.section_id,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  const policy = ctx.collegeDoc?.enrolment_policy || {};
  const targetStatus = body.activate ? 'active' : (['draft', 'pending_approval', 'active'].includes(body.status) ? body.status : 'draft');

  if (!policy.allow_multiple_active_enrolments && targetStatus === 'active') {
    const existingActive = await AcademicEnrolment.findOne({
      college_id: ctx.collegeId,
      student_user_id: student._id,
      status: { $in: ['active', 'on_hold', 'temporary_break'] },
    }).lean();
    if (existingActive) {
      return {
        status: 409,
        body: { detail: `Student already has an ${existingActive.status} enrolment (Sem ${existingActive.semester_number}). Transition or complete it before activating another.` },
      };
    }
  }

  if (body.section_id && targetStatus === 'active') {
    const seat = await reserveSectionSeat(body.section_id, tenant);
    if (!seat.ok) return { status: seat.status, body: { detail: seat.detail } };
  }

  let created;
  try {
    created = await AcademicEnrolment.create({
      college_id: ctx.collegeId,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      admission_id: body.admission_id || null,
      previous_enrolment_id: body.previous_enrolment_id || null,
      enrolment_type: body.enrolment_type || 'initial',
      campus_id: body.campus_id || null,
      department_id: body.department_id,
      programme_id: body.programme_id,
      curriculum_id: body.curriculum_id || null,
      cohort_id: body.cohort_id || null,
      academic_year_id: body.academic_year_id || null,
      academic_year: String(body.academic_year || student.academic_year || '2026-2027').trim(),
      term_id: body.term_id || null,
      semester_number: Math.min(12, Math.max(1, Number(body.semester_number) || 1)),
      section_id: body.section_id || null,
      roll_number: typeof body.roll_number === 'string' && body.roll_number.trim() ? body.roll_number.trim().toUpperCase() : null,
      start_date: body.start_date ? new Date(body.start_date) : new Date(),
      status: targetStatus,
      activated_by: targetStatus === 'active' ? actor.email : null,
      activated_at: targetStatus === 'active' ? new Date() : null,
      created_by: actor.email,
    });
  } catch (err) {
    if (body.section_id && targetStatus === 'active') await releaseSectionSeat(body.section_id);
    if (err.code === 11000) {
      return { status: 409, body: { detail: 'Duplicate active enrolment or roll number conflict detected.' } };
    }
    throw err;
  }

  if (body.section_id && targetStatus === 'active') {
    const sec = await Section.findById(body.section_id, 'name').lean();
    await SectionAssignment.create({
      college_id: ctx.collegeId,
      enrolment_id: created._id,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      section_id: body.section_id,
      section_name: sec?.name || '',
      roll_number: created.roll_number,
      effective_from: created.start_date,
      assignment_reason: 'Enrolment creation placement',
      status: 'active',
      assigned_by: actor.email,
    });
  }

  if (targetStatus === 'active') {
    await syncUserCurrentAcademicSnapshot(student._id, ctx.collegeId, created, { accountStatus: 'active' });
  }

  await logEnrolmentAuditAndEvent({
    action: targetStatus === 'active' ? 'ENROLMENT_ACTIVATED' : 'ENROLMENT_CREATED',
    domainEvent: targetStatus === 'active' ? DOMAIN_EVENTS.ENROLMENT_ACTIVATED : DOMAIN_EVENTS.ENROLMENT_CREATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: created._id.toString(),
    details: { student_email: student.email, semester: created.semester_number, status: targetStatus },
    targetEmails: [student.email],
  });

  const [enriched] = await enrichEnrolments([created.toObject()]);
  return { status: 201, body: { success: true, enrolment: enriched } };
}

async function transitionEnrolmentLifecycle(tenant, id, action, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid enrolment ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const enr = await AcademicEnrolment.findById(id);
  if (!enr) return { status: 404, body: { detail: 'Enrolment not found.' } };
  if (!tenant.isSuperAdmin && enr.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };
  }

  if (action === 'activate') {
    if (!['draft', 'pending_approval', 'on_hold'].includes(enr.status)) {
      return { status: 409, body: { detail: `Cannot activate enrolment in status "${enr.status}".` } };
    }
    const policy = ctx.collegeDoc?.enrolment_policy || {};
    if (!policy.allow_multiple_active_enrolments) {
      const otherActive = await AcademicEnrolment.findOne({
        college_id: ctx.collegeId,
        student_user_id: enr.student_user_id,
        _id: { $ne: enr._id },
        status: { $in: ['active', 'on_hold', 'temporary_break'] },
      }).lean();
      if (otherActive) {
        return { status: 409, body: { detail: 'Student already has another active enrolment.' } };
      }
    }
    if (enr.section_id) {
      const seat = await reserveSectionSeat(enr.section_id, tenant);
      if (!seat.ok) return { status: seat.status, body: { detail: seat.detail } };
    }
    enr.status = 'active';
    enr.activated_by = actor.email;
    enr.activated_at = new Date();
    enr.version = (enr.version || 1) + 1;
    await enr.save();
    await syncUserCurrentAcademicSnapshot(enr.student_user_id, ctx.collegeId, enr, { accountStatus: 'active' });
    await logEnrolmentAuditAndEvent({
      action: 'ENROLMENT_ACTIVATED',
      domainEvent: DOMAIN_EVENTS.ENROLMENT_ACTIVATED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: enr._id.toString(),
      details: { student_email: enr.student_email, semester: enr.semester_number },
      targetEmails: [enr.student_email],
    });
  } else if (action === 'suspend') {
    if (enr.status !== 'active') return { status: 409, body: { detail: 'Only active enrolments can be placed on hold/suspended.' } };
    enr.status = 'on_hold';
    enr.status_reason = String(body.reason || 'Suspended by administrator').slice(0, 300);
    enr.version = (enr.version || 1) + 1;
    await enr.save();
  } else if (action === 'end' || action === 'complete') {
    if (!['active', 'on_hold', 'temporary_break'].includes(enr.status)) {
      return { status: 409, body: { detail: `Cannot complete enrolment in status "${enr.status}".` } };
    }
    if (enr.section_id) await releaseSectionSeat(enr.section_id);
    await SectionAssignment.updateMany({ enrolment_id: enr._id, status: 'active' }, { $set: { status: 'ended', effective_to: new Date() } });
    enr.status = 'completed';
    enr.end_date = body.end_date ? new Date(body.end_date) : new Date();
    enr.status_reason = String(body.reason || 'Term completed').slice(0, 300);
    enr.version = (enr.version || 1) + 1;
    await enr.save();
    await logEnrolmentAuditAndEvent({
      action: 'ENROLMENT_COMPLETED',
      domainEvent: DOMAIN_EVENTS.ENROLMENT_COMPLETED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: enr._id.toString(),
      details: { student_email: enr.student_email, semester: enr.semester_number },
      targetEmails: [enr.student_email],
    });
  } else if (action === 'cancel') {
    if (!['draft', 'pending_approval'].includes(enr.status)) {
      return { status: 409, body: { detail: 'Only draft or pending enrolments can be cancelled.' } };
    }
    enr.status = 'archived';
    enr.status_reason = String(body.reason || 'Draft cancelled').slice(0, 300);
    enr.archived_at = new Date();
    enr.archived_by = actor.email;
    await enr.save();
  } else if (action === 'archive') {
    if (['active', 'on_hold', 'temporary_break'].includes(enr.status)) {
      return { status: 409, body: { detail: 'End or withdraw an active enrolment before archiving it.' } };
    }
    enr.status = 'archived';
    enr.archived_at = new Date();
    enr.archived_by = actor.email;
    await enr.save();
  } else if (action === 'restore') {
    if (enr.status !== 'archived') return { status: 409, body: { detail: 'Only archived enrolments can be restored.' } };
    const refCheck = await validateRelationshipRefs(tenant, {
      department_id: enr.department_id,
      programme_id: enr.programme_id,
    });
    if (!refCheck.ok) return { status: refCheck.status, body: { detail: `Cannot restore: ${refCheck.detail}` } };
    enr.status = enr.end_date ? 'completed' : 'draft';
    enr.archived_at = null;
    enr.archived_by = null;
    await enr.save();
  } else {
    return { status: 400, body: { detail: `Unsupported enrolment action "${action}".` } };
  }

  const [enriched] = await enrichEnrolments([enr.toObject()]);
  return { status: 200, body: { success: true, enrolment: enriched } };
}

async function deleteEnrolment(tenant, id, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid enrolment ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const enr = await AcademicEnrolment.findById(id);
  if (!enr) return { status: 404, body: { detail: 'Enrolment not found.' } };
  if (!tenant.isSuperAdmin && enr.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };
  }
  if (!['draft', 'pending_approval'].includes(enr.status)) {
    return { status: 409, body: { detail: `Only draft or pending enrolments may be deleted. Current status "${enr.status}" must be archived to preserve academic history.` } };
  }
  const [attCount, regCount] = await Promise.all([
    Attendance.countDocuments({ college_id: ctx.collegeIdStr, student_email: enr.student_email }),
    SubjectRegistration.countDocuments({ enrolment_id: enr._id, status: 'active' }),
  ]);
  if (regCount > 0 || (attCount > 0 && enr.activated_at)) {
    return { status: 409, body: { detail: 'Cannot delete enrolment with active subject registrations or attendance history.' } };
  }
  await AcademicEnrolment.deleteOne({ _id: enr._id });
  await logEnrolmentAuditAndEvent({
    action: 'ENROLMENT_DRAFT_DELETED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: id,
    details: { student_email: enr.student_email },
  });
  return { status: 200, body: { success: true } };
}

// ─── Section Allocation & Capacity ───────────────────────────────────────────
async function assignStudentSection(tenant, studentUserId, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, studentUserId);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  if (!body.section_id || !mongoose.Types.ObjectId.isValid(body.section_id)) {
    return { status: 400, body: { detail: 'Valid section_id is required.' } };
  }

  let enr = body.enrolment_id && mongoose.Types.ObjectId.isValid(body.enrolment_id)
    ? await AcademicEnrolment.findOne({ _id: body.enrolment_id, college_id: ctx.collegeId, student_user_id: student._id })
    : await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: { $in: ['active', 'draft', 'pending_approval'] } }).sort({ created_at: -1 });

  if (!enr) {
    return { status: 404, body: { detail: 'No eligible enrolment found for student. Create an enrolment first.' } };
  }

  const destSec = await Section.findById(body.section_id).lean();
  if (!destSec) return { status: 404, body: { detail: 'Destination section not found.' } };
  if (destSec.course_id.toString() !== enr.programme_id.toString()) {
    return { status: 409, body: { detail: 'Section belongs to a different academic programme than the student enrolment.' } };
  }
  if (Number(destSec.semester) !== Number(enr.semester_number)) {
    return { status: 409, body: { detail: `Section is configured for Semester ${destSec.semester}, not Semester ${enr.semester_number}.` } };
  }
  if (enr.campus_id && destSec.campus_id && enr.campus_id.toString() !== destSec.campus_id.toString()) {
    return { status: 409, body: { detail: 'Section belongs to a different campus than the student enrolment.' } };
  }

  if (enr.section_id && enr.section_id.toString() === destSec._id.toString()) {
    return { status: 200, body: { success: true, message: 'Student is already assigned to this section.', enrolment: serializeDoc(enr) } };
  }

  const seat = await reserveSectionSeat(destSec._id, tenant);
  if (!seat.ok) return { status: seat.status, body: { detail: seat.detail } };

  const prevSectionId = enr.section_id;
  if (prevSectionId) {
    await releaseSectionSeat(prevSectionId);
    await SectionAssignment.updateMany(
      { enrolment_id: enr._id, status: 'active' },
      { $set: { status: 'ended', effective_to: new Date() } }
    );
  }

  enr.section_id = destSec._id;
  enr.version = (enr.version || 1) + 1;
  await enr.save();

  const assignment = await SectionAssignment.create({
    college_id: ctx.collegeId,
    enrolment_id: enr._id,
    student_user_id: student._id,
    student_email: student.email.toLowerCase(),
    section_id: destSec._id,
    section_name: destSec.name,
    roll_number: enr.roll_number,
    effective_from: body.effective_date ? new Date(body.effective_date) : new Date(),
    assignment_reason: String(body.reason || 'Section allocation').slice(0, 300),
    status: 'active',
    assigned_by: actor.email,
  });

  if (enr.status === 'active') {
    await syncUserCurrentAcademicSnapshot(student._id, ctx.collegeId, enr);
  }

  await logEnrolmentAuditAndEvent({
    action: 'STUDENT_SECTION_ASSIGNED',
    domainEvent: DOMAIN_EVENTS.STUDENT_SECTION_ASSIGNED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: enr._id.toString(),
    details: { student_email: student.email, section_id: destSec._id.toString(), section_name: destSec.name },
    targetEmails: [student.email],
  });

  return { status: 200, body: { success: true, assignment: serializeDoc(assignment), section: serializeDoc(seat.section) } };
}

async function bulkAssignSections(tenant, body, actor) {
  const { student_ids, section_id, reason } = body || {};
  if (!Array.isArray(student_ids) || student_ids.length === 0 || !section_id) {
    return { status: 400, body: { detail: 'student_ids array and section_id are required.' } };
  }
  const assigned = [];
  const failed = [];
  for (const sid of student_ids) {
    const out = await assignStudentSection(tenant, sid, { section_id, reason: reason || 'Bulk section allocation' }, actor);
    if (out.status < 300) assigned.push(sid);
    else failed.push({ student_user_id: sid, reason: out.body.detail });
  }
  return { status: 200, body: { success: true, assigned_count: assigned.length, failed_count: failed.length, assigned, failed } };
}

// ─── Subject Registration ────────────────────────────────────────────────────
async function listEligibleOfferings(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId, status: 'active' };
  if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
  if (query.term_id && mongoose.Types.ObjectId.isValid(query.term_id)) filter.term_id = query.term_id;
  if (query.section_id && mongoose.Types.ObjectId.isValid(query.section_id)) filter.section_id = query.section_id;

  const offerings = await SubjectOffering.find(filter).lean();
  const subIds = [...new Set(offerings.map((o) => o.subject_id).filter(Boolean))];
  const subs = subIds.length ? await Subject.find({ _id: { $in: subIds } }, 'name code category credits').lean() : [];
  const subMap = new Map(subs.map((s) => [s._id.toString(), s]));
  return {
    status: 200,
    body: {
      success: true,
      offerings: offerings.map((o) => {
        const sub = subMap.get(String(o.subject_id));
        return {
          ...serializeDoc(o),
          subject_name: sub?.name || 'Subject',
          subject_code: sub?.code || '',
          subject_category: sub?.category || 'core',
          credits: sub?.credits || 3,
        };
      }),
    },
  };
}

async function listSubjectRegistrations(tenant, studentUserId, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (studentUserId && mongoose.Types.ObjectId.isValid(studentUserId)) filter.student_user_id = studentUserId;
  if (query.enrolment_id && mongoose.Types.ObjectId.isValid(query.enrolment_id)) filter.enrolment_id = query.enrolment_id;
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  const rows = await SubjectRegistration.find(filter).sort({ created_at: -1 }).limit(200).lean();
  return { status: 200, body: { success: true, registrations: rows.map(serializeDoc) } };
}

async function registerStudentSubject(tenant, studentUserId, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, studentUserId);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  const holdCheck = await assertOperationNotBlockedByHold(ctx.collegeId, student._id, 'registration');
  if (holdCheck.blocked) return { status: 409, body: { detail: holdCheck.detail, holds: holdCheck.holds } };

  if (!body.offering_id || !mongoose.Types.ObjectId.isValid(body.offering_id)) {
    return { status: 400, body: { detail: 'Valid offering_id is required.' } };
  }
  const offering = await SubjectOffering.findOne({ _id: body.offering_id, college_id: ctx.collegeId }).lean();
  if (!offering) return { status: 404, body: { detail: 'Subject offering not found.' } };
  if (offering.status !== 'active') return { status: 409, body: { detail: `Subject offering is ${offering.status}.` } };

  const enr = body.enrolment_id && mongoose.Types.ObjectId.isValid(body.enrolment_id)
    ? await AcademicEnrolment.findOne({ _id: body.enrolment_id, college_id: ctx.collegeId, student_user_id: student._id })
    : await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: { $in: ['active', 'draft', 'pending_approval'] } }).sort({ created_at: -1 });
  if (!enr) return { status: 404, body: { detail: 'No eligible student enrolment found.' } };

  if (!body.is_exceptional && offering.programme_id && offering.programme_id.toString() !== enr.programme_id.toString()) {
    return { status: 409, body: { detail: 'Subject offering belongs to another programme. Approve exceptional registration if intentional.' } };
  }
  if (offering.term_id && enr.term_id && offering.term_id.toString() !== enr.term_id.toString() && !body.is_exceptional) {
    return { status: 409, body: { detail: 'Subject offering belongs to another academic term.' } };
  }

  const subject = await Subject.findById(offering.subject_id).lean();
  let reg;
  try {
    reg = await SubjectRegistration.create({
      college_id: ctx.collegeId,
      enrolment_id: enr._id,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      offering_id: offering._id,
      subject_id: offering.subject_id,
      subject_name: subject?.name || 'Subject',
      subject_code: subject?.code || '',
      term_id: offering.term_id || enr.term_id || null,
      section_id: offering.section_id || enr.section_id || null,
      registration_category: body.registration_category || 'compulsory',
      is_exceptional: Boolean(body.is_exceptional),
      status: 'active',
      registered_by: actor.email,
    });
  } catch (err) {
    if (err.code === 11000) return { status: 409, body: { detail: 'Student is already registered for this subject offering.' } };
    throw err;
  }

  if (enr.status === 'active') await syncUserCurrentAcademicSnapshot(student._id, ctx.collegeId, enr);
  await logEnrolmentAuditAndEvent({
    action: 'SUBJECT_REGISTRATION_CREATED',
    domainEvent: DOMAIN_EVENTS.SUBJECT_REGISTRATION_CREATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: reg._id.toString(),
    details: { student_email: student.email, subject_name: reg.subject_name, category: reg.registration_category },
    targetEmails: [student.email],
  });
  return { status: 201, body: { success: true, registration: serializeDoc(reg) } };
}

async function endSubjectRegistration(tenant, regId, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(regId)) return { status: 400, body: { detail: 'Invalid registration ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const reg = await SubjectRegistration.findById(regId);
  if (!reg) return { status: 404, body: { detail: 'Subject registration not found.' } };
  if (!tenant.isSuperAdmin && reg.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden.' } };
  }
  if (reg.status !== 'active') return { status: 409, body: { detail: `Registration is already ${reg.status}.` } };

  reg.status = body.mode === 'remove' ? 'removed' : 'dropped';
  reg.dropped_at = new Date();
  reg.drop_reason = String(body.reason || 'Ended by administrator').slice(0, 300);
  await reg.save();

  const enr = await AcademicEnrolment.findById(reg.enrolment_id).lean();
  if (enr?.status === 'active') await syncUserCurrentAcademicSnapshot(reg.student_user_id, ctx.collegeId, enr);

  await logEnrolmentAuditAndEvent({
    action: 'SUBJECT_REGISTRATION_ENDED',
    domainEvent: DOMAIN_EVENTS.SUBJECT_REGISTRATION_ENDED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: reg._id.toString(),
    details: { student_email: reg.student_email, subject_name: reg.subject_name, status: reg.status },
    targetEmails: [reg.student_email],
  });
  return { status: 200, body: { success: true, registration: serializeDoc(reg) } };
}

// ─── Academic Holds ──────────────────────────────────────────────────────────
async function listHolds(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  if (query.student_user_id && mongoose.Types.ObjectId.isValid(query.student_user_id)) filter.student_user_id = query.student_user_id;
  const holds = await AcademicHold.find(filter).sort({ created_at: -1 }).limit(200).lean();
  return { status: 200, body: { success: true, holds: holds.map(serializeDoc) } };
}

async function createHold(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, body.student_user_id);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  if (!body.reason || !String(body.reason).trim()) {
    return { status: 400, body: { detail: 'reason is required when applying an academic hold.' } };
  }
  const allowedOps = ['attendance', 'promotion', 'transfer', 'registration', 'completion', 'graduation'];
  const blockedOps = Array.isArray(body.blocked_operations)
    ? body.blocked_operations.filter((o) => allowedOps.includes(o))
    : ['promotion'];
  if (blockedOps.length === 0) return { status: 400, body: { detail: 'Select at least one valid operation to restrict.' } };

  const enr = await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: 'active' }).lean();
  const hold = await AcademicHold.create({
    college_id: ctx.collegeId,
    student_user_id: student._id,
    student_email: student.email.toLowerCase(),
    enrolment_id: enr?._id || null,
    category: body.category || 'administrative',
    blocked_operations: blockedOps,
    reason: String(body.reason).trim().slice(0, 400),
    created_by: actor.email,
  });

  await logEnrolmentAuditAndEvent({
    action: 'ACADEMIC_HOLD_CREATED',
    domainEvent: DOMAIN_EVENTS.STUDENT_ACADEMIC_HOLD_CREATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: hold._id.toString(),
    details: { student_email: student.email, category: hold.category, blocked_operations: blockedOps, reason: hold.reason },
    targetEmails: [student.email],
  });
  return { status: 201, body: { success: true, hold: serializeDoc(hold) } };
}

async function resolveHold(tenant, holdId, action, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(holdId)) return { status: 400, body: { detail: 'Invalid hold ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const hold = await AcademicHold.findById(holdId);
  if (!hold) return { status: 404, body: { detail: 'Academic hold not found.' } };
  if (!tenant.isSuperAdmin && hold.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden.' } };
  }
  hold.status = action === 'remove' ? 'removed' : 'resolved';
  hold.resolved_by = actor.email;
  hold.resolved_at = new Date();
  hold.resolution_note = String(body.resolution_note || 'Resolved by administrator').slice(0, 300);
  await hold.save();

  await logEnrolmentAuditAndEvent({
    action: 'ACADEMIC_HOLD_RESOLVED',
    domainEvent: DOMAIN_EVENTS.STUDENT_ACADEMIC_HOLD_RESOLVED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: hold._id.toString(),
    details: { student_email: hold.student_email, status: hold.status },
    targetEmails: [hold.student_email],
  });
  return { status: 200, body: { success: true, hold: serializeDoc(hold) } };
}

module.exports = {
  enrichEnrolments,
  listEnrolments,
  createEnrolment,
  transitionEnrolmentLifecycle,
  deleteEnrolment,
  assignStudentSection,
  bulkAssignSections,
  listEligibleOfferings,
  listSubjectRegistrations,
  registerStudentSubject,
  endSubjectRegistration,
  listHolds,
  createHold,
  resolveHold,
};
