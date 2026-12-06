'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const College = require('../../models/College');
const Campus = require('../../models/Campus');
const Department = require('../../models/Department');
const Course = require('../../models/Course');
const Section = require('../../models/Section');
const SubjectRegistration = require('../../models/SubjectRegistration');
const AcademicHold = require('../../models/AcademicHold');
const auditService = require('../../services/auditService');
const { isSameTenant } = require('../../utils/tenantScope');
const { emitAdminDomainEvent } = require('../admin/interconnection.service');
const { validateRelationshipRefs } = require('../academics/academics.relationships');

function escapeRegex(val) {
  return String(val || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeDoc(doc) {
  if (!doc) return null;
  const plain = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  if (plain._id) {
    plain.id = plain._id.toString();
    delete plain._id;
  }
  delete plain.__v;
  return plain;
}

function csvCell(val) {
  const s = String(val === null || val === undefined ? '' : val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function resolveCollegeContext(tenant) {
  if (!tenant?.collegeId && tenant?.collegeDoc?._id) {
    return { collegeId: tenant.collegeDoc._id, collegeIdStr: tenant.collegeDoc._id.toString(), collegeDoc: tenant.collegeDoc };
  }
  if (!tenant?.collegeId) return null;
  if (mongoose.Types.ObjectId.isValid(tenant.collegeId)) {
    const doc = tenant.collegeDoc || await College.findById(tenant.collegeId).lean();
    return { collegeId: new mongoose.Types.ObjectId(tenant.collegeId), collegeIdStr: String(tenant.collegeId), collegeDoc: doc };
  }
  const doc = await College.findOne({ code: String(tenant.collegeId).toUpperCase() }).lean();
  if (!doc) return null;
  return { collegeId: doc._id, collegeIdStr: doc._id.toString(), collegeDoc: doc };
}

async function assertStudentInTenant(tenant, studentIdentifier) {
  if (!studentIdentifier) return { ok: false, status: 400, detail: 'student_user_id is required.' };
  let student = null;
  if (mongoose.Types.ObjectId.isValid(studentIdentifier)) {
    student = await User.findById(studentIdentifier);
  } else if (String(studentIdentifier).includes('@')) {
    student = await User.findOne({ email: String(studentIdentifier).trim().toLowerCase() });
  }
  if (!student) return { ok: false, status: 404, detail: 'Student account not found.' };
  if (student.role !== 'student') {
    return { ok: false, status: 400, detail: 'Target user must hold the student role.' };
  }
  if (!isSameTenant(tenant, student)) {
    return { ok: false, status: 403, detail: 'Forbidden: Student belongs to another institution.' };
  }
  return { ok: true, student };
}

async function reserveSectionSeat(sectionId, tenant) {
  if (!sectionId) return { ok: true, section: null };
  const refCheck = await validateRelationshipRefs(tenant, { section_id: sectionId });
  if (!refCheck.ok) return refCheck;

  const updated = await Section.findOneAndUpdate(
    {
      _id: sectionId,
      status: 'active',
      $expr: { $lt: [{ $ifNull: ['$enrolled_count', 0] }, { $ifNull: ['$capacity', 60] }] },
    },
    { $inc: { enrolled_count: 1 } },
    { returnDocument: 'after' }
  ).lean();

  if (!updated) {
    const existing = await Section.findById(sectionId).lean();
    if (!existing) return { ok: false, status: 404, detail: 'Section not found.' };
    if (existing.status !== 'active') return { ok: false, status: 409, detail: `Section "${existing.name}" is ${existing.status}.` };
    return {
      ok: false,
      status: 409,
      detail: `Section "${existing.name}" is at full capacity (${existing.enrolled_count || 0}/${existing.capacity || 60}).`,
    };
  }
  return { ok: true, section: updated };
}

async function releaseSectionSeat(sectionId) {
  if (!sectionId || !mongoose.Types.ObjectId.isValid(sectionId)) return;
  await Section.findOneAndUpdate(
    { _id: sectionId, enrolled_count: { $gt: 0 } },
    { $inc: { enrolled_count: -1 } }
  ).catch(() => { });
}

async function assertOperationNotBlockedByHold(collegeId, studentUserId, operation) {
  const holds = await AcademicHold.find({
    college_id: collegeId,
    student_user_id: studentUserId,
    status: 'active',
    blocked_operations: operation,
  }).lean();
  if (holds.length > 0) {
    return {
      blocked: true,
      holds: holds.map(serializeDoc),
      detail: `Operation "${operation}" is blocked by an active academic hold: ${holds.map((h) => h.reason).join('; ')}`,
    };
  }
  return { blocked: false, holds: [] };
}

/**
 * Synchronise the active academic summary fields on User so Student, Teacher,
 * Parent, Flutter, and Nexa views stay immediately consistent without
 * modifying any historical enrolment or attendance document.
 */
async function syncUserCurrentAcademicSnapshot(studentUserId, collegeId, activeEnrolment, opts = {}) {
  const user = await User.findById(studentUserId);
  if (!user) return null;

  if (activeEnrolment) {
    const [dept, prog, sec, camp, regs] = await Promise.all([
      activeEnrolment.department_id ? Department.findById(activeEnrolment.department_id, 'name code').lean() : null,
      activeEnrolment.programme_id ? Course.findById(activeEnrolment.programme_id, 'name code').lean() : null,
      activeEnrolment.section_id ? Section.findById(activeEnrolment.section_id, 'name').lean() : null,
      activeEnrolment.campus_id ? Campus.findById(activeEnrolment.campus_id, 'name').lean() : null,
      SubjectRegistration.find({ college_id: collegeId, enrolment_id: activeEnrolment._id, status: 'active' }, 'subject_name').lean(),
    ]);

    if (dept?.name) user.department = dept.name;
    if (prog?.code || prog?.name) user.course = prog.code || prog.name;
    if (activeEnrolment.semester_number != null) user.semester = String(activeEnrolment.semester_number);
    if (sec?.name) user.section = sec.name;
    else if (opts.clearSectionIfUnset) user.section = '';
    if (activeEnrolment.academic_year) user.academic_year = activeEnrolment.academic_year;
    if (activeEnrolment.roll_number) user.roll_number = activeEnrolment.roll_number;
    if (camp?.name) user.campus = camp.name;
    user.assigned_subjects = regs.map((r) => r.subject_name).filter(Boolean);

    if (Array.isArray(user.institutions)) {
      const m = user.institutions.find((inst) => String(inst.college_id) === String(collegeId));
      if (m) {
        if (user.department) m.department = user.department;
        if (user.course) m.course = user.course;
        if (user.section !== undefined) m.section = user.section;
        if (user.semester) m.semester = user.semester;
        if (user.campus) m.campus = user.campus;
        if (opts.accountStatus) m.status = opts.accountStatus;
        m.updated_at = new Date();
      }
    }
  }

  if (opts.accountStatus) {
    user.account_status = opts.accountStatus;
  }
  if (opts.admissionNumber) user.student_id = opts.admissionNumber;
  if (opts.registrationNumber) user.usn = opts.registrationNumber;
  if (opts.admissionDate) user.admission_date = opts.admissionDate;

  user.version = (user.version || 1) + 1;
  await user.save();
  return user;
}

async function logEnrolmentAuditAndEvent({ action, domainEvent, actorEmail, actorRole, ip, collegeId, entityId, details = {}, targetEmails = [] }) {
  await auditService.log(action, actorEmail || 'system', actorRole || 'admin', {
    ...details,
    college_id: collegeId ? String(collegeId) : undefined,
  }, ip, {
    module: 'ENROLMENT',
    entityId: entityId ? String(entityId) : undefined,
    collegeId: collegeId ? String(collegeId) : undefined,
  });

  if (domainEvent) {
    emitAdminDomainEvent(domainEvent, {
      collegeId: collegeId ? String(collegeId) : null,
      actorEmail,
      resourceType: 'student_enrolment',
      resourceId: entityId ? String(entityId) : null,
      summary: { action, ...details },
      targetEmails,
    });
  }
}

module.exports = {
  escapeRegex,
  serializeDoc,
  csvCell,
  resolveCollegeContext,
  assertStudentInTenant,
  reserveSectionSeat,
  releaseSectionSeat,
  assertOperationNotBlockedByHold,
  syncUserCurrentAcademicSnapshot,
  logEnrolmentAuditAndEvent,
};
