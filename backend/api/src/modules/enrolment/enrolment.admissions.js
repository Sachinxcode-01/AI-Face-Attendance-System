'use strict';

const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../../models/User');
const Invitation = require('../../models/Invitation');
const StudentAdmission = require('../../models/StudentAdmission');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const SectionAssignment = require('../../models/SectionAssignment');
const StudentIdentifierRecord = require('../../models/StudentIdentifierRecord');
const Course = require('../../models/Course');
const Department = require('../../models/Department');
const Campus = require('../../models/Campus');
const Section = require('../../models/Section');
const EmailService = require('../../services/emailService');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const {
  resolveCollegeContext,
  escapeRegex,
  serializeDoc,
  csvCell,
  reserveSectionSeat,
  releaseSectionSeat,
  syncUserCurrentAcademicSnapshot,
  logEnrolmentAuditAndEvent,
} = require('./enrolment.helpers');
const { allocateSequentialUnique } = require('./enrolment.identifiers');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

async function enrichAdmissions(docs) {
  if (!docs.length) return [];
  const deptIds = [...new Set(docs.map((d) => d.department_id).filter(Boolean).map(String))];
  const progIds = [...new Set(docs.map((d) => d.programme_id).filter(Boolean).map(String))];
  const campIds = [...new Set(docs.map((d) => d.campus_id).filter(Boolean).map(String))];
  const secIds = [...new Set(docs.map((d) => d.section_id).filter(Boolean).map(String))];
  const stuIds = [...new Set(docs.map((d) => d.student_user_id).filter(Boolean).map(String))];

  const [depts, progs, camps, secs, users] = await Promise.all([
    deptIds.length ? Department.find({ _id: { $in: deptIds } }, 'name code').lean() : [],
    progIds.length ? Course.find({ _id: { $in: progIds } }, 'name code').lean() : [],
    campIds.length ? Campus.find({ _id: { $in: campIds } }, 'name code').lean() : [],
    secIds.length ? Section.find({ _id: { $in: secIds } }, 'name capacity enrolled_count').lean() : [],
    stuIds.length ? User.find({ _id: { $in: stuIds } }, 'full_name email account_status student_id usn roll_number').lean() : [],
  ]);

  const mapById = (arr) => new Map(arr.map((x) => [x._id.toString(), x]));
  const dMap = mapById(depts);
  const pMap = mapById(progs);
  const cMap = mapById(camps);
  const sMap = mapById(secs);
  const uMap = mapById(users);

  return docs.map((d) => {
    const out = serializeDoc(d);
    const u = d.student_user_id ? uMap.get(String(d.student_user_id)) : null;
    out.student_name = u?.full_name || out.student_email;
    out.user_status = u?.account_status || 'pending';
    out.department_name = d.department_id ? dMap.get(String(d.department_id))?.name || null : null;
    out.programme_name = d.programme_id ? pMap.get(String(d.programme_id))?.name || null : null;
    out.programme_code = d.programme_id ? pMap.get(String(d.programme_id))?.code || null : null;
    out.campus_name = d.campus_id ? cMap.get(String(d.campus_id))?.name || null : null;
    out.section_name = d.section_id ? sMap.get(String(d.section_id))?.name || null : null;
    return out;
  });
}

async function listAdmissions(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit, 10) || 25));
  const filter = { college_id: ctx.collegeId };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  if (query.department_id && mongoose.Types.ObjectId.isValid(query.department_id)) filter.department_id = query.department_id;
  if (query.programme_id && mongoose.Types.ObjectId.isValid(query.programme_id)) filter.programme_id = query.programme_id;
  if (query.q && String(query.q).trim()) {
    const rx = new RegExp(escapeRegex(String(query.q).trim()), 'i');
    filter.$or = [{ student_email: rx }, { admission_number: rx }, { registration_number: rx }];
  }

  const [total, docs] = await Promise.all([
    StudentAdmission.countDocuments(filter),
    StudentAdmission.find(filter).sort({ created_at: -1 }).skip((page - 1) * limit).limit(limit).lean(),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      total,
      page,
      limit,
      admissions: await enrichAdmissions(docs),
    },
  };
}

async function createAdmission(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!body.department_id || !body.programme_id) {
    return { status: 400, body: { detail: 'department_id and programme_id are required for admission.' } };
  }

  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: body.programme_id,
    curriculum_id: body.curriculum_id,
    cohort_id: body.cohort_id,
    section_id: body.section_id,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  let studentUser = null;
  if (body.student_user_id && mongoose.Types.ObjectId.isValid(body.student_user_id)) {
    studentUser = await User.findById(body.student_user_id);
    if (!studentUser) return { status: 404, body: { detail: 'Selected student user not found.' } };
    if (studentUser.role !== 'student') return { status: 400, body: { detail: 'Selected user is not a student account.' } };
    if (!tenant.isSuperAdmin && studentUser.college_id && String(studentUser.college_id) !== ctx.collegeIdStr) {
      return { status: 403, body: { detail: 'Forbidden: Cross-institution student identity cannot be admitted here.' } };
    }
  } else {
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanName = String(body.full_name || '').trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !cleanName) {
      return { status: 400, body: { detail: 'full_name and valid institutional email are required when creating a student identity.' } };
    }
    studentUser = await User.findOne({ email: cleanEmail });
    if (studentUser) {
      if (studentUser.role !== 'student') {
        return { status: 409, body: { detail: `Email "${cleanEmail}" already belongs to a non-student account (${studentUser.role}).` } };
      }
      if (!tenant.isSuperAdmin && studentUser.college_id && String(studentUser.college_id) !== ctx.collegeIdStr) {
        return { status: 403, body: { detail: 'Email belongs to a user in another institution.' } };
      }
    } else {
      studentUser = await User.create({
        email: cleanEmail,
        full_name: cleanName,
        role: 'student',
        college: ctx.collegeDoc?.name || tenant.collegeName || '',
        college_id: ctx.collegeIdStr,
        account_status: 'pending',
        academic_year: body.admission_academic_year || '2026-2027',
        semester: String(body.entry_semester || 1),
        admission_date: body.admission_date ? new Date(body.admission_date) : new Date(),
        institutions: [{
          college_id: ctx.collegeIdStr,
          college_name: ctx.collegeDoc?.name || tenant.collegeName || '',
          role: 'student',
          semester: String(body.entry_semester || 1),
          status: 'pending_approval',
        }],
      });
    }
  }

  // Duplicate non-cancelled/rejected admission guard
  const dupActiveAdmission = await StudentAdmission.findOne({
    college_id: ctx.collegeId,
    student_user_id: studentUser._id,
    status: { $in: ['draft', 'pending_verification', 'pending_approval', 'approved'] },
  }).lean();
  if (dupActiveAdmission && dupActiveAdmission.programme_id.toString() === String(body.programme_id)) {
    return {
      status: 409,
      body: { detail: `Student already has a ${dupActiveAdmission.status} admission (${dupActiveAdmission.admission_number || dupActiveAdmission._id}) for this programme.` },
    };
  }

  let admissionNumber = typeof body.admission_number === 'string' && body.admission_number.trim()
    ? body.admission_number.trim().toUpperCase()
    : null;
  if (!admissionNumber && body.auto_allocate_admission_number !== false) {
    const prog = await Course.findById(body.programme_id, 'code').lean();
    admissionNumber = await allocateSequentialUnique(ctx, 'admission_number', {
      policy: ctx.collegeDoc?.enrolment_policy || {},
      progCode: prog?.code || 'GEN',
      year: String(body.admission_academic_year || new Date().getFullYear()).slice(0, 4),
      padding: ctx.collegeDoc?.enrolment_policy?.sequence_padding || 3,
    });
  }

  if (admissionNumber) {
    const existingAdmNo = await StudentAdmission.findOne({ college_id: ctx.collegeId, admission_number: admissionNumber }).lean();
    if (existingAdmNo) {
      return { status: 409, body: { detail: `Admission number "${admissionNumber}" is already allocated.` } };
    }
  }

  const initialStatus = ['draft', 'pending_verification', 'pending_approval'].includes(body.status)
    ? body.status
    : 'pending_approval';

  const admission = await StudentAdmission.create({
    college_id: ctx.collegeId,
    student_user_id: studentUser._id,
    student_email: studentUser.email.toLowerCase(),
    admission_number: admissionNumber,
    registration_number: typeof body.registration_number === 'string' && body.registration_number.trim() ? body.registration_number.trim().toUpperCase() : null,
    admission_date: body.admission_date ? new Date(body.admission_date) : new Date(),
    admission_academic_year: String(body.admission_academic_year || '2026-2027').trim(),
    entry_semester: Math.min(12, Math.max(1, Number(body.entry_semester) || 1)),
    campus_id: body.campus_id || null,
    department_id: body.department_id,
    programme_id: body.programme_id,
    curriculum_id: body.curriculum_id || null,
    cohort_id: body.cohort_id || null,
    section_id: body.section_id || null,
    admission_category: String(body.admission_category || 'regular').trim(),
    status: initialStatus,
    eligibility_verified: Boolean(body.eligibility_verified),
    eligibility_notes: String(body.eligibility_notes || '').slice(0, 500),
    created_by: actor.email,
  });

  if (admissionNumber) {
    await StudentIdentifierRecord.updateMany(
      { college_id: ctx.collegeId, student_user_id: studentUser._id, identifier_type: 'admission_number', is_current: true },
      { $set: { is_current: false } }
    );
    await StudentIdentifierRecord.create({
      college_id: ctx.collegeId,
      student_user_id: studentUser._id,
      student_email: studentUser.email.toLowerCase(),
      identifier_type: 'admission_number',
      identifier_value: admissionNumber,
      allocation_mode: body.admission_number ? 'manual' : 'sequential',
      is_current: true,
      assigned_by: actor.email,
      reason: 'Admission creation',
    }).catch(() => { });
    studentUser.student_id = admissionNumber;
    await studentUser.save();
  }

  await logEnrolmentAuditAndEvent({
    action: 'STUDENT_ADMISSION_CREATED',
    domainEvent: DOMAIN_EVENTS.STUDENT_ADMISSION_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: admission._id.toString(),
    details: { student_email: studentUser.email, admission_number: admissionNumber, status: initialStatus },
    targetEmails: [studentUser.email],
  });

  const [enriched] = await enrichAdmissions([admission.toObject()]);
  return { status: 201, body: { success: true, admission: enriched } };
}

async function updateAdmission(tenant, id, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid admission ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const admission = await StudentAdmission.findById(id);
  if (!admission) return { status: 404, body: { detail: 'Admission record not found.' } };
  if (!tenant.isSuperAdmin && admission.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };
  }
  if (['approved', 'archived'].includes(admission.status)) {
    return { status: 409, body: { detail: `Cannot directly edit an ${admission.status} admission without an authorised lifecycle workflow.` } };
  }

  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: body.programme_id,
    curriculum_id: body.curriculum_id,
    cohort_id: body.cohort_id,
    section_id: body.section_id,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  for (const k of ['campus_id', 'department_id', 'programme_id', 'curriculum_id', 'cohort_id', 'section_id']) {
    if (body[k] !== undefined) admission[k] = body[k] || null;
  }
  if (body.entry_semester !== undefined) admission.entry_semester = Math.min(12, Math.max(1, Number(body.entry_semester) || 1));
  if (typeof body.admission_academic_year === 'string' && body.admission_academic_year.trim()) {
    admission.admission_academic_year = body.admission_academic_year.trim();
  }
  if (typeof body.admission_category === 'string' && body.admission_category.trim()) {
    admission.admission_category = body.admission_category.trim();
  }
  if (typeof body.eligibility_notes === 'string') admission.eligibility_notes = body.eligibility_notes.slice(0, 500);
  admission.version = (admission.version || 1) + 1;
  await admission.save();

  await logEnrolmentAuditAndEvent({
    action: 'STUDENT_ADMISSION_UPDATED',
    domainEvent: DOMAIN_EVENTS.STUDENT_ADMISSION_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: admission._id.toString(),
    details: { student_email: admission.student_email },
  });

  const [enriched] = await enrichAdmissions([admission.toObject()]);
  return { status: 200, body: { success: true, admission: enriched } };
}

async function transitionAdmission(tenant, id, action, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid admission ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const admission = await StudentAdmission.findById(id);
  if (!admission) return { status: 404, body: { detail: 'Admission record not found.' } };
  if (!tenant.isSuperAdmin && admission.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden: Cross-institution access denied.' } };
  }

  if (action === 'verify') {
    if (!['draft', 'pending_verification', 'pending_approval'].includes(admission.status)) {
      return { status: 409, body: { detail: `Cannot verify admission in status "${admission.status}".` } };
    }
    admission.eligibility_verified = true;
    admission.eligibility_notes = String(body.eligibility_notes || admission.eligibility_notes || 'Verified by administrator').slice(0, 500);
    if (admission.status !== 'pending_approval') admission.status = 'pending_approval';
    admission.version = (admission.version || 1) + 1;
    await admission.save();

    await logEnrolmentAuditAndEvent({
      action: 'STUDENT_ADMISSION_VERIFIED',
      domainEvent: DOMAIN_EVENTS.STUDENT_ADMISSION_UPDATED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: admission._id.toString(),
      details: { student_email: admission.student_email },
    });
    const [enriched] = await enrichAdmissions([admission.toObject()]);
    return { status: 200, body: { success: true, admission: enriched } };
  }

  if (action === 'approve') {
    if (!['draft', 'pending_verification', 'pending_approval'].includes(admission.status)) {
      return { status: 409, body: { detail: `Admission in status "${admission.status}" cannot be approved.` } };
    }
    if (body.verify_now) admission.eligibility_verified = true;
    if (!admission.eligibility_verified) {
      return { status: 409, body: { detail: 'Admission eligibility must be verified before approval.' } };
    }

    const sectionId = body.section_id || admission.section_id || null;
    if (sectionId) {
      const seat = await reserveSectionSeat(sectionId, tenant);
      if (!seat.ok) return { status: seat.status, body: { detail: seat.detail } };
    }

    let enrolment = null;
    try {
      enrolment = await AcademicEnrolment.create({
        college_id: ctx.collegeId,
        student_user_id: admission.student_user_id,
        student_email: admission.student_email,
        admission_id: admission._id,
        enrolment_type: 'initial',
        campus_id: admission.campus_id,
        department_id: admission.department_id,
        programme_id: admission.programme_id,
        curriculum_id: admission.curriculum_id,
        cohort_id: admission.cohort_id,
        academic_year: admission.admission_academic_year || '2026-2027',
        term_id: body.term_id || null,
        semester_number: admission.entry_semester || 1,
        section_id: sectionId,
        roll_number: body.roll_number ? String(body.roll_number).trim().toUpperCase() : null,
        start_date: body.start_date ? new Date(body.start_date) : new Date(),
        status: 'active',
        activated_by: actor.email,
        activated_at: new Date(),
        created_by: actor.email,
      });
    } catch (err) {
      if (sectionId) await releaseSectionSeat(sectionId);
      if (err.code === 11000) {
        return { status: 409, body: { detail: 'An active enrolment or duplicate roll number already exists for this student/term.' } };
      }
      throw err;
    }

    if (sectionId) {
      const sec = await Section.findById(sectionId, 'name').lean();
      await SectionAssignment.create({
        college_id: ctx.collegeId,
        enrolment_id: enrolment._id,
        student_user_id: admission.student_user_id,
        student_email: admission.student_email,
        section_id: sectionId,
        section_name: sec?.name || '',
        roll_number: enrolment.roll_number,
        effective_from: enrolment.start_date,
        assignment_reason: 'Initial admission placement',
        status: 'active',
        assigned_by: actor.email,
      });
    }

    admission.section_id = sectionId;
    admission.status = 'approved';
    admission.approved_by = actor.email;
    admission.approved_at = new Date();
    admission.version = (admission.version || 1) + 1;

    // Issue invitation if requested and student has no password set yet
    const stu = await User.findById(admission.student_user_id);
    if (body.send_invitation && stu && !stu.password) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const inv = await Invitation.create({
        token_hash: tokenHash,
        email: stu.email.toLowerCase(),
        role: 'student',
        college_id: ctx.collegeIdStr,
        college_name: ctx.collegeDoc?.name || tenant.collegeName || '',
        invited_by: actor.email,
        status: 'pending',
        expires_at: new Date(Date.now() + 72 * 3600 * 1000),
      });
      admission.invitation_id = inv._id;
      if (typeof EmailService?.sendInvitationEmail === 'function') {
        EmailService.sendInvitationEmail(stu.email, stu.full_name, rawToken, ctx.collegeDoc?.name || 'SmartFace').catch(() => { });
      }
    }
    await admission.save();

    await syncUserCurrentAcademicSnapshot(admission.student_user_id, ctx.collegeId, enrolment, {
      accountStatus: 'active',
      admissionNumber: admission.admission_number || undefined,
      registrationNumber: admission.registration_number || undefined,
      admissionDate: admission.admission_date || undefined,
    });

    await logEnrolmentAuditAndEvent({
      action: 'STUDENT_ADMITTED',
      domainEvent: DOMAIN_EVENTS.STUDENT_ADMITTED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: admission._id.toString(),
      details: {
        student_email: admission.student_email,
        admission_number: admission.admission_number,
        enrolment_id: enrolment._id.toString(),
      },
      targetEmails: [admission.student_email],
    });

    const [enriched] = await enrichAdmissions([admission.toObject()]);
    return { status: 200, body: { success: true, admission: enriched, enrolment: serializeDoc(enrolment) } };
  }

  if (action === 'reject' || action === 'cancel') {
    if (!['draft', 'pending_verification', 'pending_approval'].includes(admission.status)) {
      return { status: 409, body: { detail: `Only draft or pending admissions can be ${action}ed.` } };
    }
    admission.status = action === 'reject' ? 'rejected' : 'cancelled';
    admission.rejection_reason = String(body.reason || `${action}ed by administrator`).slice(0, 300);
    admission.version = (admission.version || 1) + 1;
    await admission.save();
    await logEnrolmentAuditAndEvent({
      action: `STUDENT_ADMISSION_${action.toUpperCase()}ED`,
      domainEvent: DOMAIN_EVENTS.STUDENT_ADMISSION_UPDATED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: admission._id.toString(),
      details: { student_email: admission.student_email, reason: admission.rejection_reason },
    });
    const [enriched] = await enrichAdmissions([admission.toObject()]);
    return { status: 200, body: { success: true, admission: enriched } };
  }

  if (action === 'archive') {
    const activeEnr = await AcademicEnrolment.countDocuments({
      college_id: ctx.collegeId,
      admission_id: admission._id,
      status: { $in: ['active', 'on_hold', 'temporary_break'] },
    });
    if (activeEnr > 0) {
      return { status: 409, body: { detail: 'Cannot archive admission while an active enrolment exists.' } };
    }
    admission.status = 'archived';
    admission.archived_at = new Date();
    admission.archived_by = actor.email;
    await admission.save();
    const [enriched] = await enrichAdmissions([admission.toObject()]);
    return { status: 200, body: { success: true, admission: enriched } };
  }

  if (action === 'restore') {
    if (admission.status !== 'archived') return { status: 409, body: { detail: 'Only archived admissions can be restored.' } };
    admission.status = admission.approved_at ? 'approved' : 'pending_approval';
    admission.archived_at = null;
    admission.archived_by = null;
    await admission.save();
    const [enriched] = await enrichAdmissions([admission.toObject()]);
    return { status: 200, body: { success: true, admission: enriched } };
  }

  return { status: 400, body: { detail: `Unsupported admission action "${action}".` } };
}

async function exportAdmissionsCsv(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const docs = await StudentAdmission.find({ college_id: ctx.collegeId }).sort({ created_at: -1 }).lean();
  const rows = await enrichAdmissions(docs);
  const headers = ['Admission No', 'Registration No', 'Student Name', 'Email', 'Department', 'Programme', 'Entry Sem', 'Academic Year', 'Status', 'Verified', 'Approved By'];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([
      r.admission_number || '',
      r.registration_number || '',
      r.student_name || '',
      r.student_email,
      r.department_name || '',
      r.programme_name || '',
      r.entry_semester,
      r.admission_academic_year,
      r.status,
      r.eligibility_verified ? 'Yes' : 'No',
      r.approved_by || '',
    ].map(csvCell).join(','));
  }
  return { status: 200, csv: lines.join('\n') };
}

module.exports = {
  listAdmissions,
  createAdmission,
  updateAdmission,
  transitionAdmission,
  exportAdmissionsCsv,
};
