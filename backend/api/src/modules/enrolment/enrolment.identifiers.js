'use strict';

const mongoose = require('mongoose');
const College = require('../../models/College');
const Course = require('../../models/Course');
const Section = require('../../models/Section');
const User = require('../../models/User');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const StudentAdmission = require('../../models/StudentAdmission');
const StudentIdentifierRecord = require('../../models/StudentIdentifierRecord');
const IdentifierCounter = require('../../models/IdentifierCounter');
const {
  resolveCollegeContext,
  assertStudentInTenant,
  serializeDoc,
  csvCell,
  logEnrolmentAuditAndEvent,
} = require('./enrolment.helpers');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

const IDENTIFIER_TYPES = ['admission_number', 'registration_number', 'roll_number'];

function formatIdentifier(pattern, { progCode = 'GEN', year = String(new Date().getFullYear()), sectionName = 'A', seq = 1, padding = 3 } = {}) {
  const cleanYear = String(year || new Date().getFullYear()).slice(0, 4);
  const yy = cleanYear.length >= 4 ? cleanYear.slice(-2) : cleanYear.slice(-2).padStart(2, '0');
  const paddedSeq = String(Math.max(1, Number(seq) || 1)).padStart(Math.min(6, Math.max(2, Number(padding) || 3)), '0');
  const cleanProg = String(progCode || 'GEN').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'GEN';
  const cleanSec = String(sectionName || 'A').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'A';

  return String(pattern || '{PROG}-{YY}-{SEC}-{SEQ}')
    .replace(/\{PROG\}/gi, cleanProg)
    .replace(/\{YEAR\}/gi, cleanYear)
    .replace(/\{YY\}/gi, yy)
    .replace(/\{SEC\}/gi, cleanSec)
    .replace(/\{SEQ\}/gi, paddedSeq)
    .toUpperCase();
}

async function getIdentifierPolicy(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const policy = ctx.collegeDoc?.enrolment_policy || {};
  return {
    status: 200,
    body: {
      success: true,
      policy: {
        admission_pattern: policy.admission_pattern || 'ADM-{YEAR}-{SEQ}',
        registration_pattern: policy.registration_pattern || '{PROG}-{YY}-{SEQ}',
        roll_pattern: policy.roll_pattern || '{PROG}-{YY}-{SEC}-{SEQ}',
        sequence_padding: policy.sequence_padding || 3,
        allow_multiple_active_enrolments: Boolean(policy.allow_multiple_active_enrolments),
        require_progression_approval: policy.require_progression_approval !== false,
        break_exempts_attendance: policy.break_exempts_attendance !== false,
      },
    },
  };
}

async function updateIdentifierPolicy(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const update = {};
  if (typeof body.admission_pattern === 'string' && body.admission_pattern.trim()) update['enrolment_policy.admission_pattern'] = body.admission_pattern.trim().slice(0, 80);
  if (typeof body.registration_pattern === 'string' && body.registration_pattern.trim()) update['enrolment_policy.registration_pattern'] = body.registration_pattern.trim().slice(0, 80);
  if (typeof body.roll_pattern === 'string' && body.roll_pattern.trim()) update['enrolment_policy.roll_pattern'] = body.roll_pattern.trim().slice(0, 80);
  if (body.sequence_padding !== undefined) {
    const pad = Number(body.sequence_padding);
    if (Number.isFinite(pad) && pad >= 2 && pad <= 6) update['enrolment_policy.sequence_padding'] = pad;
  }
  if (body.allow_multiple_active_enrolments !== undefined) {
    update['enrolment_policy.allow_multiple_active_enrolments'] = Boolean(body.allow_multiple_active_enrolments);
  }
  if (body.require_progression_approval !== undefined) {
    update['enrolment_policy.require_progression_approval'] = Boolean(body.require_progression_approval);
  }
  if (Object.keys(update).length === 0) return { status: 400, body: { detail: 'No enrolment policy fields provided.' } };

  const updated = await College.findByIdAndUpdate(ctx.collegeId, { $set: update }, { returnDocument: 'after' }).lean();
  await logEnrolmentAuditAndEvent({
    action: 'ENROLMENT_POLICY_UPDATED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: ctx.collegeIdStr,
    details: { update },
  });
  return { status: 200, body: { success: true, policy: updated.enrolment_policy } };
}

async function resolveContextMeta(ctx, { programme_id, section_id, academic_year }) {
  const policy = ctx.collegeDoc?.enrolment_policy || {};
  const [prog, sec] = await Promise.all([
    programme_id && mongoose.Types.ObjectId.isValid(programme_id) ? Course.findById(programme_id, 'code name').lean() : null,
    section_id && mongoose.Types.ObjectId.isValid(section_id) ? Section.findById(section_id, 'name code academic_year').lean() : null,
  ]);
  const year = String(academic_year || sec?.academic_year || new Date().getFullYear()).slice(0, 4);
  return {
    policy,
    progCode: prog?.code || 'GEN',
    sectionName: sec?.name || 'A',
    year,
    padding: policy.sequence_padding || 3,
  };
}

function buildCounterKey(collegeIdStr, identifierType, meta) {
  if (identifierType === 'admission_number') return `${collegeIdStr}:adm:${meta.year}`;
  if (identifierType === 'registration_number') return `${collegeIdStr}:reg:${meta.progCode}:${meta.year}`;
  return `${collegeIdStr}:roll:${meta.progCode}:${meta.year}:${meta.sectionName}`;
}

async function previewIdentifiers(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const identifierType = IDENTIFIER_TYPES.includes(query.identifier_type) ? query.identifier_type : 'roll_number';
  const count = Math.min(25, Math.max(1, parseInt(query.count, 10) || 1));
  const meta = await resolveContextMeta(ctx, query);
  const pattern =
    (typeof query.pattern === 'string' && query.pattern.trim()) ||
    (identifierType === 'admission_number'
      ? meta.policy.admission_pattern
      : identifierType === 'registration_number'
      ? meta.policy.registration_pattern
      : meta.policy.roll_pattern) ||
    '{PROG}-{YY}-{SEC}-{SEQ}';

  const counterKey = buildCounterKey(ctx.collegeIdStr, identifierType, meta);
  const existingCounter = await IdentifierCounter.findById(counterKey).lean();
  const baseSeq = existingCounter?.seq || 0;
  const previews = [];
  for (let i = 1; i <= count; i++) {
    previews.push(formatIdentifier(pattern, { ...meta, seq: baseSeq + i }));
  }
  return { status: 200, body: { success: true, identifier_type: identifierType, pattern, next_values: previews } };
}

async function checkAvailability(tenant, { identifier_type, value }) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!IDENTIFIER_TYPES.includes(identifier_type) || !String(value || '').trim()) {
    return { status: 400, body: { detail: 'Valid identifier_type and value are required.' } };
  }
  const cleanVal = String(value).trim().toUpperCase();
  const [existingRecord, existingUser, existingAdmission] = await Promise.all([
    StudentIdentifierRecord.findOne({ college_id: ctx.collegeId, identifier_type, identifier_value: cleanVal, is_current: true }).lean(),
    identifier_type === 'roll_number'
      ? User.findOne({ college_id: ctx.collegeIdStr, roll_number: cleanVal }, '_id').lean()
      : identifier_type === 'registration_number'
      ? User.findOne({ college_id: ctx.collegeIdStr, $or: [{ usn: cleanVal }, { student_id: cleanVal }] }, '_id').lean()
      : null,
    identifier_type === 'admission_number'
      ? StudentAdmission.findOne({ college_id: ctx.collegeId, admission_number: cleanVal }, '_id').lean()
      : null,
  ]);
  const conflict = Boolean(existingRecord || existingUser || existingAdmission);
  return { status: 200, body: { success: true, value: cleanVal, available: !conflict } };
}

async function allocateSequentialUnique(ctx, identifierType, meta, customPattern) {
  const pattern =
    (typeof customPattern === 'string' && customPattern.trim()) ||
    (identifierType === 'admission_number'
      ? meta.policy.admission_pattern
      : identifierType === 'registration_number'
      ? meta.policy.registration_pattern
      : meta.policy.roll_pattern) ||
    '{PROG}-{YY}-{SEC}-{SEQ}';

  const counterKey = buildCounterKey(ctx.collegeIdStr, identifierType, meta);
  for (let attempt = 0; attempt < 25; attempt++) {
    const counter = await IdentifierCounter.findOneAndUpdate(
      { _id: counterKey },
      {
        $setOnInsert: { college_id: ctx.collegeId, identifier_type: identifierType },
        $inc: { seq: 1 },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean();
    const candidate = formatIdentifier(pattern, { ...meta, seq: counter.seq });
    const taken = await StudentIdentifierRecord.exists({
      college_id: ctx.collegeId,
      identifier_type: identifierType,
      identifier_value: candidate,
      is_current: true,
    });
    if (!taken) return candidate;
  }
  throw new Error(`Unable to allocate unique ${identifierType} after multiple retries.`);
}

async function assignIdentifier(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const stuCheck = await assertStudentInTenant(tenant, body.student_user_id);
  if (!stuCheck.ok) return { status: stuCheck.status, body: { detail: stuCheck.detail } };
  const student = stuCheck.student;

  const identifierType = body.identifier_type;
  if (!IDENTIFIER_TYPES.includes(identifierType)) {
    return { status: 400, body: { detail: `identifier_type must be one of: ${IDENTIFIER_TYPES.join(', ')}` } };
  }
  const mode = ['manual', 'sequential', 'import'].includes(body.mode) ? body.mode : (body.value ? 'manual' : 'sequential');

  let enrolment = null;
  if (body.enrolment_id && mongoose.Types.ObjectId.isValid(body.enrolment_id)) {
    enrolment = await AcademicEnrolment.findOne({ _id: body.enrolment_id, college_id: ctx.collegeId, student_user_id: student._id });
  } else {
    enrolment = await AcademicEnrolment.findOne({ college_id: ctx.collegeId, student_user_id: student._id, status: { $in: ['active', 'draft', 'pending_approval', 'on_hold'] } }).sort({ created_at: -1 });
  }

  let newValue;
  if (mode === 'sequential') {
    const meta = await resolveContextMeta(ctx, {
      programme_id: body.programme_id || enrolment?.programme_id,
      section_id: body.section_id || enrolment?.section_id,
      academic_year: body.academic_year || enrolment?.academic_year || student.academic_year,
    });
    newValue = await allocateSequentialUnique(ctx, identifierType, meta, body.pattern);
  } else {
    if (!body.value || !String(body.value).trim()) {
      return { status: 400, body: { detail: 'value is required for manual identifier assignment.' } };
    }
    newValue = String(body.value).trim().toUpperCase();
  }

  const prevRecord = await StudentIdentifierRecord.findOne({
    college_id: ctx.collegeId,
    student_user_id: student._id,
    identifier_type: identifierType,
    is_current: true,
  });

  if (prevRecord && prevRecord.identifier_value === newValue) {
    return { status: 200, body: { success: true, message: 'Identifier unchanged.', record: serializeDoc(prevRecord) } };
  }

  // Enforce institutional uniqueness excluding the same student
  const conflictOther = await StudentIdentifierRecord.findOne({
    college_id: ctx.collegeId,
    identifier_type: identifierType,
    identifier_value: newValue,
    is_current: true,
    student_user_id: { $ne: student._id },
  }).lean();
  if (conflictOther) {
    return { status: 409, body: { detail: `${identifierType.replace('_', ' ')} "${newValue}" is already assigned to another student.` } };
  }

  if (prevRecord) {
    prevRecord.is_current = false;
    await prevRecord.save();
  }

  let created;
  try {
    created = await StudentIdentifierRecord.create({
      college_id: ctx.collegeId,
      student_user_id: student._id,
      student_email: student.email.toLowerCase(),
      enrolment_id: enrolment?._id || null,
      identifier_type: identifierType,
      identifier_value: newValue,
      previous_value: prevRecord?.identifier_value || null,
      allocation_mode: mode,
      is_current: true,
      assigned_by: actor.email,
      reason: String(body.reason || '').slice(0, 300),
    });
  } catch (err) {
    if (prevRecord) {
      await StudentIdentifierRecord.updateOne({ _id: prevRecord._id }, { $set: { is_current: true } }).catch(() => { });
    }
    if (err.code === 11000) {
      return { status: 409, body: { detail: `${identifierType.replace('_', ' ')} "${newValue}" collided under concurrent allocation. Retry.` } };
    }
    throw err;
  }

  // Reflect on active enrolment / admission / User current display without modifying historical attendance rows
  if (identifierType === 'roll_number') {
    if (enrolment) {
      await AcademicEnrolment.updateOne({ _id: enrolment._id }, { $set: { roll_number: newValue }, $inc: { version: 1 } });
    }
    student.roll_number = newValue;
  } else if (identifierType === 'registration_number') {
    student.usn = newValue;
    if (!student.student_id) student.student_id = newValue;
    await StudentAdmission.updateMany({ college_id: ctx.collegeId, student_user_id: student._id }, { $set: { registration_number: newValue } });
  } else if (identifierType === 'admission_number') {
    student.student_id = newValue;
    await StudentAdmission.updateMany({ college_id: ctx.collegeId, student_user_id: student._id, status: { $ne: 'archived' } }, { $set: { admission_number: newValue } });
  }
  student.version = (student.version || 1) + 1;
  await student.save();

  await logEnrolmentAuditAndEvent({
    action: 'STUDENT_IDENTIFIER_ASSIGNED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: student._id.toString(),
    details: {
      identifier_type: identifierType,
      value: newValue,
      previous_value: prevRecord?.identifier_value || null,
      mode,
    },
  });

  return { status: 201, body: { success: true, record: serializeDoc(created) } };
}

async function bulkAllocateRollNumbers(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const filter = {
    college_id: ctx.collegeId,
    status: { $in: ['active', 'pending_approval', 'draft'] },
    $or: [{ roll_number: null }, { roll_number: '' }],
  };
  if (Array.isArray(body.enrolment_ids) && body.enrolment_ids.length > 0) {
    filter._id = { $in: body.enrolment_ids.filter((id) => mongoose.Types.ObjectId.isValid(id)) };
  }
  if (body.section_id && mongoose.Types.ObjectId.isValid(body.section_id)) filter.section_id = body.section_id;
  if (body.programme_id && mongoose.Types.ObjectId.isValid(body.programme_id)) filter.programme_id = body.programme_id;

  const targets = await AcademicEnrolment.find(filter).sort({ created_at: 1, _id: 1 }).limit(200).lean();
  const allocated = [];
  const failed = [];

  for (const enr of targets) {
    const out = await assignIdentifier(
      tenant,
      {
        student_user_id: enr.student_user_id.toString(),
        enrolment_id: enr._id.toString(),
        identifier_type: 'roll_number',
        mode: 'sequential',
        pattern: body.pattern,
        reason: body.reason || 'Bulk missing roll number allocation',
      },
      actor
    );
    if (out.status < 300) {
      allocated.push({ enrolment_id: enr._id.toString(), student_email: enr.student_email, roll_number: out.body.record.identifier_value });
    } else {
      failed.push({ enrolment_id: enr._id.toString(), student_email: enr.student_email, reason: out.body.detail });
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      allocated_count: allocated.length,
      failed_count: failed.length,
      allocated,
      failed,
    },
  };
}

async function listIdentifierRecords(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.student_user_id && mongoose.Types.ObjectId.isValid(query.student_user_id)) {
    filter.student_user_id = query.student_user_id;
  }
  if (IDENTIFIER_TYPES.includes(query.identifier_type)) filter.identifier_type = query.identifier_type;
  if (query.current_only === 'true') filter.is_current = true;

  const records = await StudentIdentifierRecord.find(filter).sort({ assigned_at: -1 }).limit(200).lean();
  return { status: 200, body: { success: true, records: records.map(serializeDoc) } };
}

async function exportIdentifiersCsv(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const records = await StudentIdentifierRecord.find({ college_id: ctx.collegeId, is_current: true }).sort({ identifier_type: 1, identifier_value: 1 }).lean();
  const headers = ['Student Email', 'Identifier Type', 'Identifier Value', 'Previous Value', 'Mode', 'Assigned By', 'Assigned At'];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of records) {
    lines.push([
      r.student_email,
      r.identifier_type,
      r.identifier_value,
      r.previous_value || '',
      r.allocation_mode,
      r.assigned_by,
      r.assigned_at ? new Date(r.assigned_at).toISOString() : '',
    ].map(csvCell).join(','));
  }
  return { status: 200, csv: lines.join('\n') };
}

module.exports = {
  getIdentifierPolicy,
  updateIdentifierPolicy,
  previewIdentifiers,
  checkAvailability,
  allocateSequentialUnique,
  assignIdentifier,
  bulkAllocateRollNumbers,
  listIdentifierRecords,
  exportIdentifiersCsv,
};
