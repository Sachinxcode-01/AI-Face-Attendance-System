'use strict';

const mongoose = require('mongoose');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Subject = require('../../models/Subject');
const SubjectOffering = require('../../models/SubjectOffering');
const Section = require('../../models/Section');
const Session = require('../../models/Session');
const Timetable = require('../../models/Timetable');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const AttendanceDispute = require('../../models/AttendanceDispute');
const FacultyDepartmentAssignment = require('../../models/FacultyDepartmentAssignment');
const FacultySubjectEligibility = require('../../models/FacultySubjectEligibility');
const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const {
  resolveCollegeContext,
  assertFacultyInTenant,
  serializeDoc,
  syncUserFacultySnapshot,
  logFacultyAuditAndEvent,
  withKeyLock,
  runWithOptionalTransaction,
} = require('./faculty.helpers');
const { calculateFacultyWorkload } = require('./faculty.workload');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

const COORDINATOR_RESPONSIBILITIES = ['class_coordinator', 'assistant_coordinator', 'academic_coordinator'];
const facultyAssignLocks = new Map();

function buildActiveEligibilityFilter(now = new Date()) {
  return {
    $and: [
      { $or: [{ effective_from: null }, { effective_from: { $lte: now } }] },
      { $or: [{ effective_to: null }, { effective_to: { $gte: now } }] },
    ],
  };
}

async function syncAssignmentActiveProjections(assignment, opts = {}) {
  const session = opts?.session || null;
  const queryOpts = session ? { session } : undefined;
  if (assignment.subject_offering_id && assignment.responsibility === 'primary_lecturer') {
    await SubjectOffering.updateOne(
      { _id: assignment.subject_offering_id },
      { $set: { teacher_email: assignment.faculty_email.toLowerCase() } },
      queryOpts
    );
  }
  if (assignment.section_id && assignment.responsibility === 'class_coordinator') {
    await Section.updateOne(
      { _id: assignment.section_id },
      { $set: { coordinator_email: assignment.faculty_email.toLowerCase() } },
      queryOpts
    );
  }
  await syncUserFacultySnapshot(assignment.faculty_user_id, assignment.college_id, opts);
}

async function validateAssignmentEligibilityAndCapacity({
  tenant,
  collegeId,
  faculty,
  subjectDoc,
  subjectOfferingId,
  sectionId,
  responsibility,
  labGroup,
  weeklyHours,
  excludeAssignmentId = null,
  allowExceptionalEligibility = false,
  overrideWorkloadLimit = false,
}) {
  const isCoordinator = COORDINATOR_RESPONSIBILITIES.includes(responsibility);
  const now = new Date();

  if (!isCoordinator && subjectDoc && !allowExceptionalEligibility) {
    const eligDateFilter = buildActiveEligibilityFilter(now);
    const eligExistsForSub = await FacultySubjectEligibility.exists({
      college_id: collegeId,
      subject_id: subjectDoc._id,
      status: 'active',
      ...eligDateFilter,
    });
    if (eligExistsForSub) {
      const hasElig = await FacultySubjectEligibility.exists({
        college_id: collegeId,
        faculty_user_id: faculty._id,
        subject_id: subjectDoc._id,
        status: 'active',
        ...eligDateFilter,
      });
      if (!hasElig) {
        return {
          ok: false,
          status: 409,
          detail: `Faculty "${faculty.full_name}" does not hold active subject eligibility for "${subjectDoc.name}". Grant eligibility first or supply exceptional approval.`,
        };
      }
    }
  }

  if (!isCoordinator && weeklyHours > 0 && !overrideWorkloadLimit) {
    const scopedTenant = { ...tenant, collegeId: String(collegeId) };
    const wlRes = await calculateFacultyWorkload(scopedTenant, faculty._id.toString());
    if (wlRes.status === 200) {
      const { workload, policy } = wlRes.body;
      const projectedAssigned = (workload.assigned_weekly_hours || 0) + weeklyHours;
      const projectedCommitted = +(Math.max(workload.scheduled_teaching_hours || 0, projectedAssigned) + (workload.admin_responsibility_hours || 0)).toFixed(2);
      if (projectedCommitted > policy.max_weekly_hours) {
        return {
          ok: false,
          status: 409,
          detail: `Assignment adds ${weeklyHours}h, pushing workload (${projectedCommitted}h) above institutional limit (${policy.max_weekly_hours}h).`,
        };
      }
    }
  }

  const dupFilter = {
    college_id: collegeId,
    faculty_user_id: faculty._id,
    subject_id: subjectDoc?._id || null,
    subject_offering_id: subjectOfferingId || null,
    section_id: sectionId || null,
    responsibility,
    lab_group: String(labGroup || '').trim(),
    status: { $in: ['active', 'scheduled'] },
  };
  if (excludeAssignmentId) dupFilter._id = { $ne: excludeAssignmentId };
  const dup = await FacultyTeachingAssignment.findOne(dupFilter).lean();
  if (dup) {
    return {
      ok: false,
      status: 409,
      detail: 'Duplicate active/scheduled teaching assignment exists for this faculty member and responsibility.',
    };
  }

  return { ok: true };
}

// ─── Department & HOD Appointments ──────────────────────────────────────────
async function listDepartmentAssignments(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.faculty_user_id && mongoose.Types.ObjectId.isValid(query.faculty_user_id)) filter.faculty_user_id = query.faculty_user_id;
  if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) filter.department_id = query.department_id;
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  const rows = await FacultyDepartmentAssignment.find(filter).sort({ is_primary: -1, created_at: -1 }).lean();
  const deptIds = [...new Set(rows.map((r) => r.department_id).filter(Boolean))];
  const depts = deptIds.length ? await Department.find({ _id: { $in: deptIds } }, 'name code').lean() : [];
  const dMap = new Map(depts.map((d) => [d._id.toString(), d]));
  return {
    status: 200,
    body: {
      success: true,
      assignments: rows.map((r) => ({
        ...serializeDoc(r),
        department_name: dMap.get(String(r.department_id))?.name || null,
        department_code: dMap.get(String(r.department_id))?.code || null,
      })),
    },
  };
}

async function assignDepartment(tenant, facultyIdentifier, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, facultyIdentifier);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const faculty = facCheck.faculty;

  if ((faculty.account_status || 'active') !== 'active') {
    return { status: 409, body: { detail: 'Cannot assign departments to an inactive, suspended, or archived faculty member.' } };
  }
  const refCheck = await validateRelationshipRefs(tenant, { campus_id: body.campus_id, department_id: body.department_id });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  const roleType = ['member', 'hod', 'acting_hod'].includes(body.role_type) ? body.role_type : 'member';
  const effFrom = body.effective_from ? new Date(body.effective_from) : new Date();
  const isFuture = effFrom > new Date(Date.now() + 60000);
  const targetStatus = isFuture ? 'scheduled' : 'active';
  const shouldClearExistingPrimary = Boolean(body.is_primary) && targetStatus === 'active';

  const assignmentPayload = {
    college_id: ctx.collegeId,
    faculty_user_id: faculty._id,
    faculty_email: faculty.email.toLowerCase(),
    department_id: body.department_id,
    campus_id: body.campus_id || null,
    is_primary: Boolean(body.is_primary),
    role_type: roleType,
    effective_from: effFrom,
    effective_to: body.effective_to ? new Date(body.effective_to) : null,
    status: targetStatus,
    reason: String(body.reason || 'Department assignment').slice(0, 300),
    approved_by: actor.email,
    created_by: actor.email,
  };

  let created;
  try {
    const txRes = await runWithOptionalTransaction(async (session) => {
      if (shouldClearExistingPrimary) {
        await FacultyDepartmentAssignment.updateMany(
          { college_id: ctx.collegeId, faculty_user_id: faculty._id, is_primary: true, status: 'active' },
          { $set: { is_primary: false } },
          { session }
        );
      }
      const [doc] = await FacultyDepartmentAssignment.create([assignmentPayload], { session });
      return doc;
    });
    if (txRes.usedTransaction) {
      created = txRes.result;
    } else {
      created = await FacultyDepartmentAssignment.create(assignmentPayload);
      if (shouldClearExistingPrimary) {
        try {
          await FacultyDepartmentAssignment.updateMany(
            { _id: { $ne: created._id }, college_id: ctx.collegeId, faculty_user_id: faculty._id, is_primary: true, status: 'active' },
            { $set: { is_primary: false } }
          );
        } catch (updErr) {
          await FacultyDepartmentAssignment.deleteOne({ _id: created._id }).catch(() => { });
          throw updErr;
        }
      }
    }
  } catch (err) {
    if (err.code === 11000) return { status: 409, body: { detail: 'Faculty already holds an active/scheduled assignment of this role in the department.' } };
    throw err;
  }

  if (targetStatus === 'active' && (roleType === 'hod' || roleType === 'acting_hod')) {
    await Department.updateOne({ _id: body.department_id, college_id: ctx.collegeId }, { $set: { hod_email: faculty.email.toLowerCase() } });
    // Note: intentionally scopes appointment to Department.hod_email; never escalates User.role to admin/super_admin
  }

  if (targetStatus === 'active') await syncUserFacultySnapshot(faculty._id, ctx.collegeId);

  await logFacultyAuditAndEvent({
    action: roleType === 'member' ? 'FACULTY_DEPARTMENT_ASSIGNED' : 'FACULTY_HOD_APPOINTED',
    domainEvent: roleType === 'member' ? DOMAIN_EVENTS.FACULTY_DEPARTMENT_ASSIGNED : DOMAIN_EVENTS.FACULTY_HOD_ASSIGNED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: created._id.toString(),
    details: { faculty_email: faculty.email, department_id: body.department_id, role_type: roleType, is_primary: Boolean(body.is_primary) },
    targetEmails: [faculty.email],
  });

  return { status: 201, body: { success: true, assignment: serializeDoc(created) } };
}

async function revokeDepartmentAssignment(tenant, id, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid assignment ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const doc = await FacultyDepartmentAssignment.findById(id);
  if (!doc) return { status: 404, body: { detail: 'Department assignment not found.' } };
  if (!tenant.isSuperAdmin && doc.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  const wasActive = doc.status === 'active';
  doc.status = 'revoked';
  doc.effective_to = new Date();
  doc.reason = String(body.reason || 'Revoked by administrator').slice(0, 300);
  await doc.save();

  if (wasActive && ['hod', 'acting_hod'].includes(doc.role_type)) {
    const otherActiveHod = await FacultyDepartmentAssignment.exists({
      _id: { $ne: doc._id },
      college_id: doc.college_id,
      department_id: doc.department_id,
      faculty_email: doc.faculty_email,
      role_type: { $in: ['hod', 'acting_hod'] },
      status: 'active',
    });
    if (!otherActiveHod) {
      await Department.updateOne({ _id: doc.department_id, hod_email: doc.faculty_email }, { $set: { hod_email: null } });
    }
  }
  await syncUserFacultySnapshot(doc.faculty_user_id, doc.college_id);
  await logFacultyAuditAndEvent({
    action: 'FACULTY_DEPARTMENT_REVOKED',
    domainEvent: DOMAIN_EVENTS.FACULTY_DEPARTMENT_ASSIGNED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: doc.college_id.toString(),
    entityId: doc._id.toString(),
    details: { faculty_email: doc.faculty_email, department_id: doc.department_id?.toString(), role_type: doc.role_type, reason: doc.reason },
    targetEmails: [doc.faculty_email],
  });
  return { status: 200, body: { success: true, assignment: serializeDoc(doc) } };
}

// ─── Subject Eligibility ────────────────────────────────────────────────────
async function listSubjectEligibility(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.faculty_user_id && mongoose.Types.ObjectId.isValid(query.faculty_user_id)) filter.faculty_user_id = query.faculty_user_id;
  if (query.subject_id && mongoose.Types.ObjectId.isValid(query.subject_id)) filter.subject_id = query.subject_id;
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  const rows = await FacultySubjectEligibility.find(filter).sort({ created_at: -1 }).limit(200).lean();
  return { status: 200, body: { success: true, eligibilities: rows.map(serializeDoc) } };
}

async function assignSubjectEligibility(tenant, facultyIdentifier, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, facultyIdentifier);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const faculty = facCheck.faculty;

  const refCheck = await validateRelationshipRefs(tenant, { subject_id: body.subject_id });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };
  const sub = await Subject.findById(body.subject_id).lean();
  if (!sub) return { status: 404, body: { detail: 'Subject not found.' } };

  let created;
  try {
    created = await FacultySubjectEligibility.create({
      college_id: ctx.collegeId,
      faculty_user_id: faculty._id,
      faculty_email: faculty.email.toLowerCase(),
      subject_id: sub._id,
      subject_name: sub.name,
      subject_code: sub.code,
      category: String(body.category || sub.category || 'core').trim(),
      is_exceptional: Boolean(body.is_exceptional),
      qualification_note: String(body.qualification_note || '').slice(0, 400),
      effective_from: body.effective_from ? new Date(body.effective_from) : new Date(),
      status: 'active',
      approved_by: actor.email,
      created_by: actor.email,
    });
  } catch (err) {
    if (err.code === 11000) return { status: 409, body: { detail: `Faculty already holds active eligibility for "${sub.name}".` } };
    throw err;
  }

  await logFacultyAuditAndEvent({
    action: 'FACULTY_SUBJECT_ELIGIBILITY_GRANTED',
    domainEvent: DOMAIN_EVENTS.FACULTY_SUBJECT_ELIGIBILITY_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: created._id.toString(),
    details: { faculty_email: faculty.email, subject_id: sub._id.toString(), subject_name: sub.name },
    targetEmails: [faculty.email],
  });

  return { status: 201, body: { success: true, eligibility: serializeDoc(created) } };
}

async function removeSubjectEligibility(tenant, id, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid eligibility ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const doc = await FacultySubjectEligibility.findById(id);
  if (!doc) return { status: 404, body: { detail: 'Eligibility record not found.' } };
  if (!tenant.isSuperAdmin && doc.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };
  doc.status = 'ended';
  doc.effective_to = new Date();
  await doc.save();
  await logFacultyAuditAndEvent({
    action: 'FACULTY_SUBJECT_ELIGIBILITY_REMOVED',
    domainEvent: DOMAIN_EVENTS.FACULTY_SUBJECT_ELIGIBILITY_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: doc.college_id.toString(),
    entityId: doc._id.toString(),
    details: { faculty_email: doc.faculty_email, subject_id: doc.subject_id?.toString(), subject_name: doc.subject_name },
    targetEmails: [doc.faculty_email],
  });
  return { status: 200, body: { success: true, eligibility: serializeDoc(doc) } };
}

// ─── Teaching, Lab & Coordinator Assignments ────────────────────────────────
async function listAssignments(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));
  const filter = { college_id: ctx.collegeId };

  if (query.faculty_user_id && mongoose.Types.ObjectId.isValid(query.faculty_user_id)) filter.faculty_user_id = query.faculty_user_id;
  if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) filter.department_id = query.department_id;
  if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
  if (query.section_id && mongoose.Types.ObjectId.isValid(query.section_id)) filter.section_id = query.section_id;
  if (query.term_id && mongoose.Types.ObjectId.isValid(query.term_id)) filter.term_id = query.term_id;
  if (query.responsibility && query.responsibility !== 'all') filter.responsibility = String(query.responsibility);
  if (query.status && query.status !== 'all') filter.status = String(query.status);

  const [total, rows] = await Promise.all([
    FacultyTeachingAssignment.countDocuments(filter),
    FacultyTeachingAssignment.find(filter).sort({ created_at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
  ]);
  return { status: 200, body: { success: true, total, page, limit, assignments: rows.map(serializeDoc) } };
}

async function createAssignment(tenant, facultyIdentifier, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, facultyIdentifier);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const faculty = facCheck.faculty;

  if ((faculty.account_status || 'active') !== 'active') {
    return { status: 409, body: { detail: 'Cannot assign teaching duties to a suspended or archived faculty member.' } };
  }

  let offering = null;
  if (body.subject_offering_id) {
    if (!mongoose.Types.ObjectId.isValid(body.subject_offering_id)) return { status: 400, body: { detail: 'Invalid subject_offering_id.' } };
    offering = await SubjectOffering.findOne({ _id: body.subject_offering_id, college_id: ctx.collegeId }).lean();
    if (!offering) return { status: 404, body: { detail: 'Subject offering not found.' } };
    if (offering.status !== 'active') return { status: 409, body: { detail: `Subject offering is currently "${offering.status}".` } };

    for (const field of ['programme_id', 'subject_id', 'section_id', 'term_id']) {
      if (body[field] && offering[field] && String(body[field]) !== String(offering[field])) {
        return { status: 400, body: { detail: `Supplied ${field} does not match the selected subject_offering_id.` } };
      }
    }
  }

  const programmeId = offering?.programme_id || body.programme_id || null;
  const subjectId = offering?.subject_id || body.subject_id || null;
  const sectionId = offering?.section_id || body.section_id || null;
  const termId = offering?.term_id || body.term_id || null;

  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: programmeId,
    subject_id: subjectId,
    section_id: sectionId,
    term_id: termId,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  const responsibility = body.responsibility || 'primary_lecturer';
  const isCoordinator = COORDINATOR_RESPONSIBILITIES.includes(responsibility);

  const [subDoc, secDoc] = await Promise.all([
    subjectId ? Subject.findById(subjectId, 'name code theory_hours practical_hours').lean() : null,
    sectionId ? Section.findById(sectionId, 'name academic_year semester').lean() : null,
  ]);

  if (!isCoordinator && !subDoc && !body.subject_name) {
    return { status: 400, body: { detail: 'subject_id or subject_offering_id is required for teaching assignments.' } };
  }

  const effStart = body.effective_start_date ? new Date(body.effective_start_date) : new Date();
  const effEnd = body.effective_end_date ? new Date(body.effective_end_date) : null;
  if (Number.isNaN(effStart.getTime()) || (effEnd && Number.isNaN(effEnd.getTime()))) {
    return { status: 400, body: { detail: 'Invalid effective date.' } };
  }
  if (effEnd && effEnd < effStart) {
    return { status: 400, body: { detail: 'effective_end_date cannot precede effective_start_date.' } };
  }

  const theoryH = body.theory_hours !== undefined ? Number(body.theory_hours) : (subDoc?.theory_hours || (responsibility === 'lab_instructor' ? 0 : 3));
  const practicalH = body.practical_hours !== undefined ? Number(body.practical_hours) : (subDoc?.practical_hours || (responsibility === 'lab_instructor' ? 2 : 0));
  const weeklyH = body.weekly_hours !== undefined ? Number(body.weekly_hours) : (theoryH + practicalH);

  return withKeyLock(facultyAssignLocks, `${ctx.collegeIdStr}:${faculty._id}`, async () => {
    const check = await validateAssignmentEligibilityAndCapacity({
      tenant,
      collegeId: ctx.collegeId,
      faculty,
      subjectDoc: subDoc,
      subjectOfferingId: offering?._id || null,
      sectionId,
      responsibility,
      labGroup: body.lab_group,
      weeklyHours: weeklyH,
      allowExceptionalEligibility: Boolean(body.allow_exceptional_eligibility),
      overrideWorkloadLimit: Boolean(body.override_workload_limit),
    });
    if (!check.ok) return { status: check.status, body: { detail: check.detail } };

    const isFuture = effStart > new Date(Date.now() + 60000);
    const status = body.draft ? 'draft' : isFuture ? 'scheduled' : 'active';

    const assignment = await FacultyTeachingAssignment.create({
      college_id: ctx.collegeId,
      faculty_user_id: faculty._id,
      faculty_email: faculty.email.toLowerCase(),
      campus_id: body.campus_id || null,
      department_id: body.department_id || null,
      programme_id: programmeId,
      subject_id: subDoc?._id || null,
      subject_offering_id: offering?._id || null,
      section_id: sectionId,
      term_id: termId,
      academic_year: String(body.academic_year || offering?.academic_year || secDoc?.academic_year || '2026-2027'),
      subject_name: subDoc?.name || body.subject_name || '',
      subject_code: subDoc?.code || '',
      section_name: secDoc?.name || body.section_name || '',
      lab_group: String(body.lab_group || '').trim(),
      responsibility,
      assignment_type: body.assignment_type || (isCoordinator ? 'coordinator' : effEnd ? 'temporary' : 'regular'),
      theory_hours: theoryH,
      practical_hours: practicalH,
      weekly_hours: weeklyH,
      effective_start_date: effStart,
      effective_end_date: effEnd,
      status,
      reason: String(body.reason || 'Administrative assignment').slice(0, 300),
      approved_by: status !== 'draft' ? actor.email : null,
      approved_at: status !== 'draft' ? new Date() : null,
      created_by: actor.email,
    });

    if (status === 'active') {
      await syncAssignmentActiveProjections(assignment);
    }

    await logFacultyAuditAndEvent({
      action: isCoordinator ? 'FACULTY_COORDINATOR_ASSIGNED' : 'FACULTY_TEACHING_ASSIGNED',
      domainEvent: isCoordinator ? DOMAIN_EVENTS.FACULTY_COORDINATOR_ASSIGNED : DOMAIN_EVENTS.FACULTY_ASSIGNMENT_ACTIVATED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: assignment._id.toString(),
      details: {
        faculty_email: faculty.email,
        subject_name: assignment.subject_name,
        section_name: assignment.section_name,
        responsibility,
        status,
      },
      targetEmails: [faculty.email],
    });

    return { status: 201, body: { success: true, assignment: serializeDoc(assignment) } };
  });
}

async function getAssignmentDependencies(tenant, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid assignment ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const a = await FacultyTeachingAssignment.findById(id).lean();
  if (!a) return { status: 404, body: { detail: 'Assignment not found.' } };
  if (!tenant.isSuperAdmin && a.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  const targetCollegeId = a.college_id;
  const targetCollegeIdStr = a.college_id.toString();

  const [timetableSlots, activeSessions, conductedSessions, enrolledStudents, pendingDisputes] = await Promise.all([
    Timetable.countDocuments({ college_id: targetCollegeIdStr, teacher_email: a.faculty_email, ...(a.subject_name ? { subject: a.subject_name } : {}), is_cancelled: { $ne: true } }),
    Session.countDocuments({ college_id: targetCollegeIdStr, teacher_id: a.faculty_email, is_active: true }),
    Session.countDocuments({ college_id: targetCollegeIdStr, teacher_id: a.faculty_email, ...(a.subject_name ? { subject: a.subject_name } : {}), status: { $nin: ['scheduled', 'ready', 'cancelled'] } }),
    a.section_id ? AcademicEnrolment.countDocuments({ college_id: targetCollegeId, section_id: a.section_id, status: 'active' }) : 0,
    AttendanceDispute.countDocuments({ college_id: targetCollegeIdStr, ...(a.subject_name ? { subject: a.subject_name } : {}), status: 'pending' }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      assignment_id: id,
      dependencies: {
        timetable_slots: timetableSlots,
        live_sessions: activeSessions,
        conducted_sessions: conductedSessions,
        enrolled_students: enrolledStudents,
        pending_attendance_corrections: pendingDisputes,
      },
      safe_to_delete: a.status === 'draft' && conductedSessions === 0 && activeSessions === 0,
    },
  };
}

async function transitionAssignment(tenant, id, action, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid assignment ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const a = await FacultyTeachingAssignment.findById(id);
  if (!a) return { status: 404, body: { detail: 'Assignment not found.' } };
  if (!tenant.isSuperAdmin && a.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  if (action === 'activate') {
    if (!['draft', 'pending_approval', 'scheduled', 'temporarily_suspended'].includes(a.status)) {
      return { status: 409, body: { detail: `Cannot activate assignment from status "${a.status}".` } };
    }
    return withKeyLock(facultyAssignLocks, `${a.college_id}:${a.faculty_user_id}`, async () => {
      const facCheck = await assertFacultyInTenant({ ...tenant, collegeId: a.college_id.toString() }, a.faculty_user_id.toString());
      if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
      const faculty = facCheck.faculty;
      if ((faculty.account_status || 'active') !== 'active') {
        return { status: 409, body: { detail: 'Cannot activate assignment for a suspended or archived faculty member.' } };
      }
      const subDoc = a.subject_id ? await Subject.findById(a.subject_id, 'name code').lean() : null;
      const check = await validateAssignmentEligibilityAndCapacity({
        tenant,
        collegeId: a.college_id,
        faculty,
        subjectDoc: subDoc,
        subjectOfferingId: a.subject_offering_id,
        sectionId: a.section_id,
        responsibility: a.responsibility,
        labGroup: a.lab_group,
        weeklyHours: Number(a.weekly_hours || (a.theory_hours || 0) + (a.practical_hours || 0)),
        excludeAssignmentId: a._id,
        allowExceptionalEligibility: Boolean(body.allow_exceptional_eligibility),
        overrideWorkloadLimit: Boolean(body.override_workload_limit),
      });
      if (!check.ok) return { status: check.status, body: { detail: check.detail } };

      a.status = 'active';
      a.approved_by = actor.email;
      a.approved_at = new Date();
      a.version += 1;
      await a.save();
      await syncAssignmentActiveProjections(a);
      return { status: 200, body: { success: true, assignment: serializeDoc(a) } };
    });
  } else if (action === 'suspend') {
    if (a.status !== 'active') return { status: 409, body: { detail: 'Only active assignments can be suspended.' } };
    a.status = 'temporarily_suspended';
    a.revocation_reason = String(body.reason || 'Temporarily suspended').slice(0, 300);
    a.version += 1;
    await a.save();
    await syncUserFacultySnapshot(a.faculty_user_id, a.college_id);
  } else if (action === 'revoke' || action === 'complete') {
    if (!['active', 'scheduled', 'temporarily_suspended', 'pending_approval'].includes(a.status)) {
      return { status: 409, body: { detail: `Cannot ${action} assignment from status "${a.status}".` } };
    }
    a.status = action === 'revoke' ? 'revoked' : 'completed';
    a.effective_end_date = body.effective_end_date ? new Date(body.effective_end_date) : new Date();
    a.revocation_reason = String(body.reason || `${action}d by administrator`).slice(0, 300);
    a.version += 1;
    await a.save();
    if (a.subject_offering_id && a.responsibility === 'primary_lecturer') {
      const remainingPrimary = await FacultyTeachingAssignment.findOne({
        college_id: a.college_id,
        subject_offering_id: a.subject_offering_id,
        responsibility: 'primary_lecturer',
        status: 'active',
      }).sort({ effective_start_date: -1, created_at: -1 }).lean();
      const nextTeacherEmail = remainingPrimary ? remainingPrimary.faculty_email.toLowerCase() : null;
      await SubjectOffering.updateOne(
        { _id: a.subject_offering_id, teacher_email: a.faculty_email.toLowerCase() },
        { $set: { teacher_email: nextTeacherEmail } }
      );
    }
    if (a.section_id && a.responsibility === 'class_coordinator') {
      const remainingCoord = await FacultyTeachingAssignment.findOne({
        college_id: a.college_id,
        section_id: a.section_id,
        responsibility: 'class_coordinator',
        status: 'active',
      }).sort({ effective_start_date: -1, created_at: -1 }).lean();
      const nextCoordEmail = remainingCoord ? remainingCoord.faculty_email.toLowerCase() : null;
      await Section.updateOne(
        { _id: a.section_id, coordinator_email: a.faculty_email.toLowerCase() },
        { $set: { coordinator_email: nextCoordEmail } }
      );
    }
    await syncUserFacultySnapshot(a.faculty_user_id, a.college_id);

    await logFacultyAuditAndEvent({
      action: action === 'revoke' ? 'FACULTY_ASSIGNMENT_REVOKED' : 'FACULTY_ASSIGNMENT_COMPLETED',
      domainEvent: action === 'revoke' ? DOMAIN_EVENTS.FACULTY_ASSIGNMENT_REVOKED : DOMAIN_EVENTS.FACULTY_ASSIGNMENT_COMPLETED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: a.college_id.toString(),
      entityId: a._id.toString(),
      details: { faculty_email: a.faculty_email, subject_name: a.subject_name, reason: a.revocation_reason },
      targetEmails: [a.faculty_email],
    });
  } else if (action === 'replace') {
    if (!['active', 'scheduled'].includes(a.status)) {
      return { status: 409, body: { detail: `Cannot replace assignment from status "${a.status}". Only active or scheduled assignments can be replaced.` } };
    }
    if (!body.replacement_faculty_id) return { status: 400, body: { detail: 'replacement_faculty_id is required.' } };
    const effDate = body.effective_date ? new Date(body.effective_date) : new Date();
    if (Number.isNaN(effDate.getTime())) return { status: 400, body: { detail: 'Invalid effective_date.' } };
    if (effDate > new Date(Date.now() + 60000)) {
      return { status: 400, body: { detail: 'Future-dated replacement handoff is not supported; supply a current effective_date or revoke separately.' } };
    }
    const repCheck = await assertFacultyInTenant({ ...tenant, collegeId: a.college_id.toString() }, body.replacement_faculty_id);
    if (!repCheck.ok) return { status: repCheck.status, body: { detail: repCheck.detail } };
    const repFac = repCheck.faculty;
    if ((repFac.account_status || 'active') !== 'active') return { status: 409, body: { detail: 'Replacement faculty account is not active.' } };
    if (repFac._id.toString() === a.faculty_user_id.toString()) return { status: 400, body: { detail: 'Replacement faculty must differ from current assignee.' } };

    const lockKeys = [a.faculty_user_id.toString(), repFac._id.toString()].sort();
    return withKeyLock(facultyAssignLocks, `${a.college_id}:${lockKeys[0]}`, () =>
      withKeyLock(facultyAssignLocks, `${a.college_id}:${lockKeys[1]}`, async () => {
        const subDoc = a.subject_id ? await Subject.findById(a.subject_id, 'name code').lean() : null;
        let existingSuccessor = await FacultyTeachingAssignment.findOne({
          college_id: a.college_id,
          previous_assignment_id: a._id,
          faculty_user_id: repFac._id,
          status: { $in: ['active', 'scheduled'] },
        });
        if (!existingSuccessor) {
          const check = await validateAssignmentEligibilityAndCapacity({
            tenant,
            collegeId: a.college_id,
            faculty: repFac,
            subjectDoc: subDoc,
            subjectOfferingId: a.subject_offering_id,
            sectionId: a.section_id,
            responsibility: a.responsibility,
            labGroup: a.lab_group,
            weeklyHours: Number(a.weekly_hours || (a.theory_hours || 0) + (a.practical_hours || 0)),
            allowExceptionalEligibility: Boolean(body.allow_exceptional_eligibility),
            overrideWorkloadLimit: Boolean(body.override_workload_limit),
          });
          if (!check.ok) return { status: check.status, body: { detail: check.detail } };
        }

        const isCoord = COORDINATOR_RESPONSIBILITIES.includes(a.responsibility);
        const successorPayload = {
          college_id: a.college_id,
          faculty_user_id: repFac._id,
          faculty_email: repFac.email.toLowerCase(),
          campus_id: a.campus_id || null,
          department_id: a.department_id || null,
          programme_id: a.programme_id || null,
          subject_id: a.subject_id || null,
          subject_offering_id: a.subject_offering_id || null,
          section_id: a.section_id || null,
          term_id: a.term_id || null,
          academic_year: a.academic_year || '2026-2027',
          subject_name: a.subject_name || '',
          subject_code: a.subject_code || '',
          section_name: a.section_name || '',
          lab_group: String(a.lab_group || '').trim(),
          responsibility: a.responsibility,
          assignment_type: 'replacement',
          theory_hours: a.theory_hours || 0,
          practical_hours: a.practical_hours || 0,
          weekly_hours: a.weekly_hours || 0,
          effective_start_date: effDate,
          effective_end_date: null,
          previous_assignment_id: a._id,
          replaced_faculty_email: a.faculty_email,
          status: 'active',
          reason: String(body.reason || `Replacement for ${a.faculty_email}`).slice(0, 300),
          approved_by: actor.email,
          approved_at: new Date(),
          created_by: actor.email,
        };

        let successor;
        const txRes = await runWithOptionalTransaction(async (session) => {
          const [createdDoc] = await FacultyTeachingAssignment.create([successorPayload], { session });
          a.status = 'replaced';
          a.effective_end_date = effDate;
          a.revocation_reason = String(body.reason || `Replaced by ${repFac.email}`).slice(0, 300);
          a.version += 1;
          await a.save({ session });
          await syncAssignmentActiveProjections(createdDoc, { session });
          await syncUserFacultySnapshot(a.faculty_user_id, a.college_id, { session });
          return createdDoc;
        });

        if (txRes.usedTransaction) {
          successor = txRes.result;
        } else {
          successor = existingSuccessor || await FacultyTeachingAssignment.create(successorPayload);
          const serializedId = serializeDoc(successor)?.id;
          if (!serializedId || String(successor.previous_assignment_id) !== String(a._id)) {
            const linkRes = await FacultyTeachingAssignment.updateOne(
              { _id: successor._id },
              { $set: { previous_assignment_id: a._id, replaced_faculty_email: a.faculty_email } }
            );
            if (!linkRes || linkRes.matchedCount !== 1) {
              return { status: 500, body: { detail: 'Failed to link replacement assignment before retiring incumbent.' } };
            }
            successor = await FacultyTeachingAssignment.findById(successor._id);
          }
          a.status = 'replaced';
          a.effective_end_date = effDate;
          a.revocation_reason = String(body.reason || `Replaced by ${repFac.email}`).slice(0, 300);
          a.version += 1;
          await a.save();
          await syncAssignmentActiveProjections(successor);
          await syncUserFacultySnapshot(a.faculty_user_id, a.college_id);
        }

        await logFacultyAuditAndEvent({
          action: isCoord ? 'FACULTY_COORDINATOR_ASSIGNED' : 'FACULTY_TEACHING_ASSIGNED',
          domainEvent: isCoord ? DOMAIN_EVENTS.FACULTY_COORDINATOR_ASSIGNED : DOMAIN_EVENTS.FACULTY_ASSIGNMENT_ACTIVATED,
          actorEmail: actor.email,
          actorRole: actor.role,
          ip: actor.ip,
          collegeId: a.college_id.toString(),
          entityId: successor._id.toString(),
          details: {
            faculty_email: repFac.email,
            subject_name: successor.subject_name,
            section_name: successor.section_name,
            responsibility: successor.responsibility,
            status: successor.status,
          },
          targetEmails: [repFac.email],
        });
        await logFacultyAuditAndEvent({
          action: 'FACULTY_ASSIGNMENT_REPLACED',
          domainEvent: DOMAIN_EVENTS.FACULTY_REPLACEMENT_COMPLETED,
          actorEmail: actor.email,
          actorRole: actor.role,
          ip: actor.ip,
          collegeId: a.college_id.toString(),
          entityId: a._id.toString(),
          details: { previous_faculty: a.faculty_email, replacement_faculty: repFac.email, subject_name: a.subject_name },
          targetEmails: [a.faculty_email, repFac.email],
        });
        return { status: 200, body: { success: true, replaced_assignment: serializeDoc(a), new_assignment: serializeDoc(successor) } };
      })
    );
  } else if (action === 'archive') {
    if (['active', 'scheduled'].includes(a.status)) {
      return { status: 409, body: { detail: 'Revoke or complete active/scheduled assignment before archiving.' } };
    }
    if (a.status !== 'archived') {
      a.pre_archive_status = a.status;
    }
    a.status = 'archived';
    a.archived_at = new Date();
    a.archived_by = actor.email;
    await a.save();
  } else if (action === 'restore') {
    if (a.status !== 'archived') return { status: 409, body: { detail: 'Only archived assignments can be restored.' } };
    const targetStatus = a.pre_archive_status || (a.effective_end_date ? 'completed' : 'active');
    if (targetStatus === 'active') {
      return withKeyLock(facultyAssignLocks, `${a.college_id}:${a.faculty_user_id}`, async () => {
        const facCheck = await assertFacultyInTenant({ ...tenant, collegeId: a.college_id.toString() }, a.faculty_user_id.toString());
        if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
        const faculty = facCheck.faculty;
        if ((faculty.account_status || 'active') !== 'active') {
          return { status: 409, body: { detail: 'Cannot restore assignment to active for a suspended or archived faculty member.' } };
        }
        const subDoc = a.subject_id ? await Subject.findById(a.subject_id, 'name code').lean() : null;
        const check = await validateAssignmentEligibilityAndCapacity({
          tenant,
          collegeId: a.college_id,
          faculty,
          subjectDoc: subDoc,
          subjectOfferingId: a.subject_offering_id,
          sectionId: a.section_id,
          responsibility: a.responsibility,
          labGroup: a.lab_group,
          weeklyHours: Number(a.weekly_hours || (a.theory_hours || 0) + (a.practical_hours || 0)),
          excludeAssignmentId: a._id,
          allowExceptionalEligibility: Boolean(body.allow_exceptional_eligibility),
          overrideWorkloadLimit: Boolean(body.override_workload_limit),
        });
        if (!check.ok) return { status: check.status, body: { detail: check.detail } };

        a.status = 'active';
        a.archived_at = null;
        a.archived_by = null;
        a.pre_archive_status = null;
        a.version += 1;
        await a.save();
        await syncAssignmentActiveProjections(a);
        return { status: 200, body: { success: true, assignment: serializeDoc(a) } };
      });
    }
    a.status = targetStatus;
    a.archived_at = null;
    a.archived_by = null;
    a.pre_archive_status = null;
    await a.save();
  } else {
    return { status: 400, body: { detail: `Unsupported assignment action "${action}".` } };
  }

  return { status: 200, body: { success: true, assignment: serializeDoc(a) } };
}

async function deleteAssignment(tenant, id, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid assignment ID.' } };
  const deps = await getAssignmentDependencies(tenant, id);
  if (deps.status !== 200) return deps;
  if (!deps.body.safe_to_delete) {
    return { status: 409, body: { detail: 'Only unused draft assignments without conducted sessions can be deleted. Archive instead.', dependencies: deps.body.dependencies } };
  }
  const existing = await FacultyTeachingAssignment.findById(id, 'college_id').lean();
  const delRes = await FacultyTeachingAssignment.deleteOne({ _id: id, status: 'draft' });
  if (!delRes || delRes.deletedCount !== 1) {
    return { status: 409, body: { detail: 'Draft assignment could not be deleted because its status changed or it was already removed.' } };
  }
  await logFacultyAuditAndEvent({
    action: 'FACULTY_ASSIGNMENT_DRAFT_DELETED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: existing?.college_id ? existing.college_id.toString() : tenant.collegeId,
    entityId: id,
  });
  return { status: 200, body: { success: true } };
}

async function bulkCreateAssignments(tenant, body, actor) {
  const { items = [] } = body || {};
  if (!Array.isArray(items) || items.length === 0) return { status: 400, body: { detail: 'items array is required.' } };
  if (items.length > 100) return { status: 400, body: { detail: 'Maximum 100 items allowed per bulk assignment request.' } };
  const succeeded = [];
  const failed = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      failed.push({ item, reason: 'Each item must be a valid assignment object.' });
      continue;
    }
    const out = await createAssignment(tenant, item.faculty_user_id, item, actor);
    if (out.status < 300) succeeded.push(out.body.assignment);
    else failed.push({ item, reason: out.body.detail });
  }
  return {
    status: 200,
    body: {
      success: failed.length === 0,
      partial_failure: succeeded.length > 0 && failed.length > 0,
      succeeded_count: succeeded.length,
      failed_count: failed.length,
      succeeded,
      failed,
    },
  };
}

module.exports = {
  listDepartmentAssignments,
  assignDepartment,
  revokeDepartmentAssignment,
  listSubjectEligibility,
  assignSubjectEligibility,
  removeSubjectEligibility,
  listAssignments,
  createAssignment,
  getAssignmentDependencies,
  transitionAssignment,
  deleteAssignment,
  bulkCreateAssignments,
};
