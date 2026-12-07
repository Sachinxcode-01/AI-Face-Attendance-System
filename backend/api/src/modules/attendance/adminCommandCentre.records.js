'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const Session = require('../../models/Session');
const Attendance = require('../../models/Attendance');
const AttendanceDraft = require('../../models/AttendanceDraft');
const AcademicYear = require('../../models/AcademicYear');
const AcademicTerm = require('../../models/AcademicTerm');
const AttendanceAuditLog = require('../../models/AttendanceAuditLog');

const { tallyRecords, calculateTargetMetrics, evaluateRisk } = require('./attendance.calculator');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');
const auditService = require('../../services/auditService');
const { isSameTenant, buildTenantUserFilter } = require('../../utils/tenantScope');
const {
  ok,
  fail,
  escapeRegex,
  csvCell,
  resolveTenantPolicy,
  requireTenantCollegeId,
  buildSessionTenantFilter,
  getSessionForTenant,
  emitAttendanceSideEffects,
  normalizeManualStatus,
  getEffectiveSessionStatus,
  evaluateAttendanceEligibility,
  randomReceipt,
} = require('./adminCommandCentre.helpers');

function buildDateWindow(startDate, endDate) {
  if (!startDate && !endDate) return null;
  const ts = {};
  if (startDate) {
    const s = new Date(String(startDate));
    if (!Number.isNaN(s.getTime())) ts.$gte = s;
  }
  if (endDate) {
    const e = new Date(String(endDate));
    if (!Number.isNaN(e.getTime())) ts.$lte = e;
  }
  return Object.keys(ts).length > 0 ? ts : null;
}

async function resolveStudentInTenant(tenant, identifier) {
  let query = null;
  if (typeof identifier.student_email === 'string' && identifier.student_email.trim()) {
    query = { email: identifier.student_email.trim().toLowerCase(), role: 'student' };
  } else if (typeof identifier.student_user_id === 'string' && mongoose.Types.ObjectId.isValid(identifier.student_user_id)) {
    query = { _id: identifier.student_user_id, role: 'student' };
  } else if (typeof identifier.student_id === 'string' && mongoose.Types.ObjectId.isValid(identifier.student_id)) {
    query = { _id: identifier.student_id, role: 'student' };
  } else {
    const clean = String(identifier.usn || identifier.student_id || identifier.roll_number || '').trim();
    if (clean) {
      query = { $or: [{ student_id: clean }, { usn: clean }, { roll_number: clean }], role: 'student' };
    }
  }
  if (!query) return { err: 'Missing student identifier' };
  const stu = await User.findOne(query, 'email full_name student_id usn roll_number college college_id department course semester section academic_year account_status').lean();
  if (!stu) return { err: 'Student not found' };
  if (!isSameTenant(tenant, stu)) return { err: 'Cross-institution student access denied' };
  return { student: stu };
}

async function queryAttendanceExplorer(tenant, query = {}, { maxLimit = 100 } = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, parseInt(query.limit, 10) || 25));
  const skip = (page - 1) * limit;

  const userFilter = buildTenantUserFilter(tenant, { role: 'student' });
  if (query.department) userFilter.department = String(query.department).trim();
  if (query.course || query.programme) userFilter.course = String(query.course || query.programme).trim();
  if (query.section) userFilter.section = String(query.section).trim();
  if (query.semester) userFilter.semester = String(query.semester).trim();
  if (query.academic_year) userFilter.academic_year = String(query.academic_year).trim();
  if (query.campus) userFilter.campus = String(query.campus).trim();
  if (query.q) {
    const re = new RegExp(escapeRegex(String(query.q).trim()), 'i');
    userFilter.$and = [...(userFilter.$and || []), { $or: [{ full_name: re }, { email: re }, { student_id: re }, { usn: re }, { roll_number: re }] }];
  }

  const students = await User.find(userFilter, 'email full_name student_id usn roll_number department course section semester academic_year campus').lean();
  const studentMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));
  const studentEmails = students.map((s) => s.email.toLowerCase());

  const hasStudentFilter = Boolean(
    query.q || query.department || query.course || query.programme || query.section || query.semester || query.academic_year || query.campus
  );

  const attFilter = studentEmails.length > 0
    ? { student_email: { $in: studentEmails } }
    : (tenant.isSuperAdmin && !tenant.collegeId && !hasStudentFilter ? {} : { _id: null });

  if (query.student_email) attFilter.student_email = String(query.student_email).trim().toLowerCase();
  if (query.session_id) attFilter.session_id = String(query.session_id).trim();
  if (query.subject) attFilter.subject = new RegExp(escapeRegex(String(query.subject).trim()), 'i');
  if (query.faculty_email) attFilter.faculty_email = new RegExp(`^${escapeRegex(String(query.faculty_email).trim())}$`, 'i');
  if (query.status && query.status !== 'all') attFilter.status = String(query.status).trim();
  const sourceVal = query.source || query.verified_by;
  if (sourceVal && sourceVal !== 'all') {
    attFilter.$and = [...(attFilter.$and || []), { $or: [{ source: String(sourceVal) }, { verified_by: String(sourceVal) }] }];
  }
  if (query.is_finalised === 'true' || query.is_finalised === true) attFilter.is_finalised = true;
  if (query.is_finalised === 'false' || query.is_finalised === false) attFilter.is_finalised = { $ne: true };
  if (query.include_voided !== 'true' && query.include_voided !== true) attFilter.is_voided = { $ne: true };
  if (query.academic_year_id && mongoose.Types.ObjectId.isValid(query.academic_year_id)) {
    attFilter.academic_year_id = query.academic_year_id;
  }
  if (query.academic_term_id && mongoose.Types.ObjectId.isValid(query.academic_term_id)) {
    attFilter.academic_term_id = query.academic_term_id;
  }

  const tsWindow = buildDateWindow(query.start_date, query.end_date);
  if (tsWindow) attFilter.timestamp = tsWindow;

  const sortField = ['timestamp', 'status', 'subject', 'updated_at'].includes(query.sort_by) ? query.sort_by : 'timestamp';
  const sortDir = query.sort_dir === 'asc' ? 1 : -1;

  const [total, records] = await Promise.all([
    Attendance.countDocuments(attFilter),
    Attendance.find(attFilter).sort({ [sortField]: sortDir }).skip(skip).limit(limit).lean(),
  ]);

  return ok({
    total,
    page,
    limit,
    records: records.map((r) => {
      const st = studentMap.get(String(r.student_email || '').toLowerCase());
      return {
        id: r._id.toString(),
        student_email: r.student_email,
        student_name: st?.full_name || r.student_email,
        student_id: st?.student_id || st?.usn || '',
        roll_number: st?.roll_number || '',
        department: st?.department || r.department || '',
        programme: st?.course || '',
        section: st?.section || r.section || '',
        semester: r.semester || st?.semester || '',
        academic_year: r.academic_year || st?.academic_year || '',
        session_id: r.session_id,
        subject: r.subject || 'Class Session',
        faculty_email: r.faculty_email || null,
        status: r.status,
        verified_by: r.verified_by,
        source: r.source || r.verified_by || 'manual',
        confidence: r.confidence ?? null,
        is_finalised: Boolean(r.is_finalised),
        finalised_at: r.finalised_at || null,
        finalised_by: r.finalised_by || null,
        is_voided: Boolean(r.is_voided),
        void_reason: r.void_reason || null,
        previous_status: r.previous_status || null,
        reason: r.reason || '',
        marked_by: r.marked_by || null,
        receipt_id: r.receipt_id || '',
        version: r.version || 1,
        edit_history: r.edit_history || [],
        timestamp: r.timestamp,
      };
    }),
  });
}

async function exportAttendanceExplorer(tenant, query = {}, actor) {
  const out = await queryAttendanceExplorer(tenant, { ...query, page: 1, limit: 2000 }, { maxLimit: 2000 });
  if (out.status !== 200) return out;

  const records = out.body.records || [];
  const format = String(query.format || 'csv').toLowerCase();

  await AttendanceAuditLog.create({
    actor_email: actor.email,
    college_id: tenant.collegeId || undefined,
    role: actor.role,
    action: 'ATTENDANCE_EXPORT',
    target_resource: 'attendance:explorer',
    details: { count: records.length, format, filters: { department: query.department, section: query.section, subject: query.subject, status: query.status } },
    ip_address: actor.ip || '127.0.0.1',
  }).catch(() => {});

  if (format === 'json') {
    return ok({ exported_at: new Date().toISOString(), count: records.length, records });
  }

  const sep = format === 'excel' ? '\t' : ',';
  const ext = format === 'excel' ? 'xls' : 'csv';
  const mime = format === 'excel' ? 'application/vnd.ms-excel; charset=utf-8' : 'text/csv; charset=utf-8';
  const headers = ['Timestamp', 'Student Name', 'Email', 'Student ID', 'Department', 'Section', 'Semester', 'Subject', 'Status', 'Source', 'Verified By', 'Finalised', 'Voided', 'Marked By', 'Reason', 'Receipt ID'];
  const lines = [headers.map(csvCell).join(sep)];
  for (const r of records) {
    lines.push([
      r.timestamp ? new Date(r.timestamp).toISOString() : '',
      r.student_name,
      r.student_email,
      r.student_id,
      r.department,
      r.section,
      r.semester,
      r.subject,
      r.status,
      r.source,
      r.verified_by,
      r.is_finalised ? 'Yes' : 'No',
      r.is_voided ? 'Yes' : 'No',
      r.marked_by || '',
      r.reason || '',
      r.receipt_id || '',
    ].map(csvCell).join(sep));
  }

  return {
    status: 200,
    isDownload: true,
    mime,
    filename: `attendance_command_export_${new Date().toISOString().slice(0, 10)}.${ext}`,
    content: lines.join('\n'),
  };
}

async function getManualDraft(tenant, sessionId) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  const { err: sErr } = await getSessionForTenant(tenant, sessionId);
  if (sErr) return sErr;

  const draft = await AttendanceDraft.findOne({
    college_id: tenant.collegeId || 'default',
    session_id: String(sessionId),
    status: 'draft',
  }).sort({ updated_at: -1 }).lean();

  return ok({ draft: draft ? { ...draft, id: draft._id.toString() } : null });
}

async function saveManualDraft(tenant, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;
  const { session_id: sessionId, entries = [], batch_reason = '' } = body;
  const { err: sErr, session } = await getSessionForTenant(tenant, sessionId);
  if (sErr) return sErr;

  const effStatus = getEffectiveSessionStatus(session);
  if (['cancelled', 'archived'].includes(effStatus)) {
    return fail(`Cannot save draft for a ${effStatus} session.`, 409);
  }

  const sanitizedEntries = (Array.isArray(entries) ? entries : [])
    .filter((e) => e && e.student_email && normalizeManualStatus(e.status))
    .slice(0, 500)
    .map((e) => ({
      student_email: String(e.student_email).trim().toLowerCase(),
      status: normalizeManualStatus(e.status),
      reason: String(e.reason || '').trim().slice(0, 500),
      previous_status: String(e.previous_status || '').trim(),
    }));

  const collegeId = tenant.collegeId || session.college_id || 'default';
  const draft = await AttendanceDraft.findOneAndUpdate(
    { college_id: collegeId, session_id: String(sessionId), status: 'draft' },
    {
      $set: {
        subject: session.subject,
        section: session.section || '',
        entries: sanitizedEntries,
        batch_reason: String(batch_reason || '').trim().slice(0, 500),
        saved_by: actor.email,
        updated_at: new Date(),
      },
      $setOnInsert: { created_at: new Date() },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  return ok({ draft: { ...draft, id: draft._id.toString() } });
}

async function evaluateManualEntries({ tenant, session, entries, batchReason, overrideEligibility = false, confirmFinalisedOverride = false }) {
  const policy = resolveTenantPolicy(tenant);
  const sessId = session._id.toString();
  const existingDocs = await Attendance.find({ session_id: sessId }).lean();
  const existingByEmail = new Map(existingDocs.map((d) => [d.student_email.toLowerCase(), d]));

  const evaluated = [];
  for (const item of entries) {
    const normalizedStatus = normalizeManualStatus(item?.status);
    if (!normalizedStatus) {
      evaluated.push({ item, valid: false, action: 'invalid_status', reason: `Unsupported attendance status: ${item?.status}` });
      continue;
    }

    const { err: lookupErr, student } = await resolveStudentInTenant(tenant, item);
    if (lookupErr) {
      evaluated.push({ item, valid: false, action: 'not_found', reason: lookupErr });
      continue;
    }

    const email = student.email.toLowerCase();
    const elig = await evaluateAttendanceEligibility({ studentUser: student, session });
    if (!elig.allowed && !overrideEligibility) {
      evaluated.push({ item, student, student_email: email, valid: false, action: 'blocked_ineligible', reason: elig.detail });
      continue;
    }

    const existing = existingByEmail.get(email);
    if (existing && existing.is_finalised && !confirmFinalisedOverride) {
      evaluated.push({
        item,
        student,
        student_email: email,
        valid: false,
        action: 'blocked_finalised',
        reason: 'Record is finalised; explicit override confirmation required.',
      });
      continue;
    }

    const resolvedReason = String(item.reason || batchReason || 'Administrative manual entry').trim().slice(0, 500);
    if (existing && existing.is_finalised && resolvedReason.length < 5) {
      evaluated.push({ item, student, student_email: email, valid: false, action: 'invalid_reason', reason: 'Minimum 5-character audit reason required for finalised override.' });
      continue;
    }

    const prevStatus = existing ? existing.status : 'Unrecorded';
    evaluated.push({
      item,
      student,
      student_email: email,
      existing,
      valid: true,
      action: existing ? (prevStatus === normalizedStatus ? 'unchanged' : 'update') : 'create',
      previous_status: prevStatus,
      next_status: normalizedStatus,
      reason: resolvedReason,
      eligibility_overridden: !elig.allowed && overrideEligibility,
      policy,
    });
  }

  return evaluated;
}

async function previewManualOrBulkImpact(tenant, body = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const { session_id: sessionId, entries = [], batch_reason = '', override_eligibility = false, confirm_finalised_override = false } = body;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 500) {
    return fail('entries must be a non-empty array (max 500 entries).');
  }
  const { err: sErr, session } = await getSessionForTenant(tenant, sessionId);
  if (sErr) return sErr;

  const effStatus = getEffectiveSessionStatus(session);
  if (['cancelled', 'archived'].includes(effStatus)) {
    return fail(`Cannot modify attendance for a ${effStatus} session.`, 409);
  }
  if (effStatus === 'finalised' && !confirm_finalised_override) {
    return fail('Session is finalised. Explicit finalised override confirmation is required.', 409);
  }

  const evaluated = await evaluateManualEntries({
    tenant,
    session,
    entries,
    batchReason: batch_reason,
    overrideEligibility: Boolean(override_eligibility),
    confirmFinalisedOverride: Boolean(confirm_finalised_override),
  });

  const policy = resolveTenantPolicy(tenant);
  const validEmails = evaluated.filter((e) => e.valid).map((e) => e.student_email);
  const studentAllAtt = validEmails.length
    ? await Attendance.find({ student_email: { $in: validEmails }, is_voided: { $ne: true } }, 'student_email session_id status').lean()
    : [];

  const rowsByStudent = new Map();
  for (const r of studentAllAtt) {
    const em = r.student_email.toLowerCase();
    if (!rowsByStudent.has(em)) rowsByStudent.set(em, []);
    rowsByStudent.get(em).push(r);
  }

  const previewRows = evaluated.map((ev) => {
    if (!ev.valid) {
      return {
        student_email: ev.student_email || ev.item?.student_email || '',
        valid: false,
        action: ev.action,
        reason: ev.reason,
      };
    }
    const baseRecs = (rowsByStudent.get(ev.student_email) || []).filter((r) => String(r.session_id) !== String(sessionId));
    const beforeRecs = ev.existing ? [...baseRecs, { status: ev.previous_status }] : baseRecs;
    const afterRecs = [...baseRecs, { status: ev.next_status }];
    const beforePct = tallyRecords(beforeRecs, policy).percentage;
    const afterPct = tallyRecords(afterRecs, policy).percentage;
    return {
      student_email: ev.student_email,
      student_name: ev.student.full_name,
      valid: true,
      action: ev.action,
      previous_status: ev.previous_status,
      next_status: ev.next_status,
      eligibility_overridden: ev.eligibility_overridden,
      before_percentage: beforePct,
      after_percentage: afterPct,
    };
  });

  return ok({
    session_id: sessionId,
    subject: session.subject,
    summary: {
      total: previewRows.length,
      valid_count: previewRows.filter((r) => r.valid).length,
      blocked_count: previewRows.filter((r) => !r.valid).length,
      creates: previewRows.filter((r) => r.action === 'create').length,
      updates: previewRows.filter((r) => r.action === 'update').length,
      unchanged: previewRows.filter((r) => r.action === 'unchanged').length,
    },
    rows: previewRows,
  });
}

async function recordManualOrBulkAttendance(tenant, body = {}, actor, { source = 'manual' } = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const {
    session_id: sessionId,
    entries = [],
    batch_reason = '',
    override_eligibility = false,
    confirm_finalised_override = false,
    draft_id = null,
  } = body;

  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 500) {
    return fail('entries must be a non-empty array (max 500 entries).');
  }
  const { err: sErr, session } = await getSessionForTenant(tenant, sessionId);
  if (sErr) return sErr;

  const effStatus = getEffectiveSessionStatus(session);
  if (['cancelled', 'archived'].includes(effStatus)) {
    return fail(`Cannot record attendance on a ${effStatus} session.`, 409);
  }
  if (effStatus === 'finalised' && !confirm_finalised_override) {
    return fail('Session is finalised. Explicit finalised override confirmation is required.', 409);
  }
  if (confirm_finalised_override && String(batch_reason || '').trim().length < 5 && !entries.every((e) => String(e?.reason || '').trim().length >= 5)) {
    return fail('Minimum 5-character audit reason is required when modifying finalised attendance.', 400);
  }

  const resolvedSource = entries.length > 1 && source === 'manual' ? 'bulk' : source;
  const evaluated = await evaluateManualEntries({
    tenant,
    session,
    entries,
    batchReason: batch_reason,
    overrideEligibility: Boolean(override_eligibility),
    confirmFinalisedOverride: Boolean(confirm_finalised_override),
  });

  const now = new Date();
  const updated = [];
  const rejected = [];

  for (const ev of evaluated) {
    if (!ev.valid) {
      rejected.push({
        student_email: ev.student_email || ev.item?.student_email || '',
        code: ev.action,
        reason: ev.reason,
      });
      continue;
    }

    const receiptId = ev.existing?.receipt_id || randomReceipt('SF-ADM');
    const filter = {
      student_email: ev.student_email,
      session_id: String(sessionId),
      ...(confirm_finalised_override ? {} : { is_finalised: { $ne: true } }),
    };

    const saved = await Attendance.findOneAndUpdate(
      filter,
      {
        $set: {
          college_id: tenant.collegeId || session.college_id || ev.student.college_id || undefined,
          department: ev.student.department || session.department || undefined,
          section: ev.student.section || session.section || undefined,
          semester: ev.student.semester || session.semester || undefined,
          academic_year: ev.student.academic_year || session.academic_year || undefined,
          academic_year_id: session.academic_year_id || null,
          academic_term_id: session.academic_term_id || null,
          subject: session.subject,
          subject_id: session.subject_id || null,
          faculty_email: session.teacher_id || null,
          receipt_id: receiptId,
          status: ev.next_status,
          verified_by: 'manual',
          source: resolvedSource,
          marked_by: actor.email,
          previous_status: ev.previous_status,
          reason: ev.reason,
          remarks: ev.reason,
          is_voided: false,
          voided_at: null,
          voided_by: null,
          void_reason: null,
          updated_at: now,
        },
        $inc: { version: 1 },
        $setOnInsert: { timestamp: now },
        $push: {
          edit_history: {
            previous_status: ev.previous_status,
            updated_status: ev.next_status,
            actor_email: actor.email,
            reason: ev.eligibility_overridden ? `${ev.reason} [Admin eligibility override]` : ev.reason,
            source: resolvedSource,
            is_override: Boolean(confirm_finalised_override || ev.eligibility_overridden),
            timestamp: now,
          },
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    if (!saved) {
      rejected.push({ student_email: ev.student_email, code: 'finalised_conflict', reason: 'Record locked concurrently.' });
      continue;
    }

    await emitAttendanceSideEffects({
      collegeId: tenant.collegeId || session.college_id,
      actor,
      record: saved,
      prevStatus: ev.previous_status,
      newStatus: ev.next_status,
      reason: ev.reason,
      source: resolvedSource,
      domainEvent: entries.length > 1 ? DOMAIN_EVENTS.ATTENDANCE_BULK_RECORDED : DOMAIN_EVENTS.ATTENDANCE_RECORDED,
      auditAction: entries.length > 1 ? 'ATTENDANCE_BULK_MARKED' : 'MANUAL_ATTENDANCE',
      notifyStudent: ev.action !== 'unchanged',
    });

    updated.push({
      id: saved._id.toString(),
      student_email: ev.student_email,
      previous_status: ev.previous_status,
      updated_status: ev.next_status,
      action: ev.action,
      source: resolvedSource,
    });
  }

  if (draft_id && mongoose.Types.ObjectId.isValid(draft_id) && updated.length > 0) {
    await AttendanceDraft.updateOne(
      { _id: draft_id, ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}) },
      { $set: { status: 'published', published_by: actor.email, published_at: now, updated_at: now } }
    ).catch(() => {});
  }

  return ok({
    session_id: String(sessionId),
    updated_count: updated.length,
    rejected_count: rejected.length,
    updated,
    rejected,
  });
}

async function correctOrVoidRecord(tenant, attendanceId, body = {}, actor) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  if (!mongoose.Types.ObjectId.isValid(attendanceId)) return fail('Invalid attendance ID.');
  const action = String(body.action || 'correct').toLowerCase();
  const reason = String(body.reason || '').trim();
  if (reason.length < 5) return fail('A detailed audit reason (min 5 characters) is required.');

  const record = await Attendance.findById(attendanceId);
  if (!record) return fail('Attendance record not found.', 404);

  const student = await User.findOne({ email: record.student_email.toLowerCase() }, 'college college_id full_name').lean();
  const ownerScope = record.college_id ? { college_id: record.college_id } : student;
  if (!isSameTenant(tenant, ownerScope)) {
    return fail('Forbidden: Cross-institution attendance modification denied.', 403);
  }

  if (body.expected_version !== undefined && Number(body.expected_version) !== Number(record.version || 1)) {
    return fail('Attendance record was modified concurrently. Please refresh and retry.', 409);
  }

  const overrideConfirmed = body.confirm_finalised_override === true;
  if (record.is_finalised && !overrideConfirmed) {
    return fail('Attendance record is finalised. Explicit confirmation is required for an audited override.', 409);
  }

  const now = new Date();
  const prevStatus = record.status;

  if (action === 'void') {
    const cleanReason = reason.slice(0, 500);
    const saved = await Attendance.findOneAndUpdate(
      { _id: attendanceId, ...(overrideConfirmed ? {} : { is_finalised: { $ne: true } }) },
      {
        $set: {
          previous_status: prevStatus,
          status: 'Voided',
          is_voided: true,
          voided_at: now,
          voided_by: actor.email,
          void_reason: cleanReason,
          reason: cleanReason,
          updated_at: now,
        },
        $inc: { version: 1 },
        $push: {
          edit_history: {
            previous_status: prevStatus,
            updated_status: 'Voided',
            actor_email: actor.email,
            reason: cleanReason,
            source: 'correction',
            is_override: Boolean(record.is_finalised && overrideConfirmed),
            timestamp: now,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (!saved) return fail('Record locked concurrently.', 409);

    await emitAttendanceSideEffects({
      collegeId: tenant.collegeId || saved.college_id,
      actor,
      record: saved,
      prevStatus,
      newStatus: 'Voided',
      reason: cleanReason,
      source: 'correction',
      domainEvent: DOMAIN_EVENTS.ATTENDANCE_VOIDED,
      auditAction: 'ATTENDANCE_VOIDED',
      notifyStudent: true,
    });
    return ok({ record: { ...saved.toObject(), id: saved._id.toString() } });
  }

  const normalizedStatus = normalizeManualStatus(body.status);
  if (!normalizedStatus) {
    return fail(`Unsupported status "${body.status}".`);
  }

  const cleanReason = reason.slice(0, 500);
  const saved = await Attendance.findOneAndUpdate(
    { _id: attendanceId, ...(overrideConfirmed ? {} : { is_finalised: { $ne: true } }) },
    {
      $set: {
        previous_status: prevStatus,
        status: normalizedStatus,
        verified_by: 'manual',
        source: 'correction',
        marked_by: actor.email,
        reason: cleanReason,
        remarks: cleanReason,
        is_voided: false,
        updated_at: now,
      },
      $inc: { version: 1 },
      $push: {
        edit_history: {
          previous_status: prevStatus,
          updated_status: normalizedStatus,
          actor_email: actor.email,
          reason: cleanReason,
          source: 'correction',
          is_override: Boolean(record.is_finalised && overrideConfirmed),
          timestamp: now,
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (!saved) return fail('Record was finalised concurrently.', 409);

  await emitAttendanceSideEffects({
    collegeId: tenant.collegeId || saved.college_id,
    actor,
    record: saved,
    prevStatus,
    newStatus: normalizedStatus,
    reason: cleanReason,
    source: 'correction',
    domainEvent: DOMAIN_EVENTS.ATTENDANCE_CORRECTED,
    auditAction: 'MANUAL_ATTENDANCE',
    notifyStudent: true,
  });

  return ok({ record: { ...saved.toObject(), id: saved._id.toString() } });
}

async function getShortageAndAnalyticsReport(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const policy = resolveTenantPolicy(tenant);
  const targetThreshold = query.threshold_override != null && query.threshold_override !== ''
    ? Math.min(100, Math.max(1, Number(query.threshold_override)))
    : policy.minPercentage;

  const studentFilter = buildTenantUserFilter(tenant, { role: 'student', account_status: { $ne: 'archived' } });
  if (query.department) studentFilter.department = String(query.department).trim();
  if (query.section) studentFilter.section = String(query.section).trim();
  if (query.semester) studentFilter.semester = String(query.semester).trim();
  if (query.academic_year) studentFilter.academic_year = String(query.academic_year).trim();

  const students = await User.find(studentFilter, 'email full_name student_id usn department section semester academic_year').lean();
  const emails = students.map((s) => s.email.toLowerCase());
  const sessionFilter = await buildSessionTenantFilter(tenant, { status: 'cancelled' });

  const [records, cancelledSessionIds] = emails.length
    ? await Promise.all([
      Attendance.find({
        student_email: { $in: emails },
        is_voided: { $ne: true },
        ...(query.subject ? { subject: new RegExp(escapeRegex(String(query.subject).trim()), 'i') } : {}),
        ...(buildDateWindow(query.start_date, query.end_date) ? { timestamp: buildDateWindow(query.start_date, query.end_date) } : {}),
      }, 'student_email session_id subject status timestamp').sort({ timestamp: -1 }).lean(),
      Session.find(sessionFilter).distinct('_id'),
    ])
    : [[], []];

  const cancelledSet = new Set(cancelledSessionIds.map((id) => id.toString()));
  const byStudent = new Map();
  const bySubject = new Map();
  const bySection = new Map();

  for (const r of records) {
    if (r.session_id && cancelledSet.has(String(r.session_id))) continue;
    const em = r.student_email.toLowerCase();
    if (!byStudent.has(em)) byStudent.set(em, []);
    byStudent.get(em).push(r);

    const sub = r.subject || 'General';
    if (!bySubject.has(sub)) bySubject.set(sub, []);
    bySubject.get(sub).push(r);
  }

  const studentMap = new Map(students.map((s) => [s.email.toLowerCase(), s]));
  for (const r of records) {
    if (r.session_id && cancelledSet.has(String(r.session_id))) continue;
    const st = studentMap.get(r.student_email.toLowerCase());
    const secKey = `${st?.department || 'General'} • Sec ${st?.section || 'Unassigned'}`;
    if (!bySection.has(secKey)) bySection.set(secKey, []);
    bySection.get(secKey).push(r);
  }

  const studentRows = [];
  for (const st of students) {
    const recs = byStudent.get(st.email.toLowerCase()) || [];
    const t = tallyRecords(recs, policy);
    const metrics = calculateTargetMetrics({
      attended: t.attended,
      conducted: t.conducted,
      target: targetThreshold,
    });
    const risk = evaluateRisk({
      attended: t.attended,
      conducted: t.conducted,
      target: targetThreshold,
      recentRecords: recs.slice(0, 20),
    });

    studentRows.push({
      student_email: st.email.toLowerCase(),
      full_name: st.full_name,
      student_id: st.student_id || st.usn || '',
      department: st.department || '',
      section: st.section || '',
      semester: st.semester || '',
      academic_year: st.academic_year || '',
      attended: t.attended,
      conducted: t.conducted,
      missed: t.missed,
      percentage: t.percentage,
      shortage_percentage: metrics.shortagePercentage,
      classes_needed: metrics.classesNeeded,
      allowable_absences: metrics.allowableAbsences,
      eligible: metrics.eligible,
      risk_level: risk.riskLevel,
      consecutive_absences: risk.consecutiveAbsences,
      trend_direction: risk.trendDirection,
    });
  }

  const riskFilter = String(query.risk_level || 'all').toLowerCase();
  const filteredStudents = studentRows.filter((row) => {
    if (riskFilter === 'shortage') return row.conducted > 0 && !row.eligible;
    if (riskFilter === 'critical') return row.risk_level === 'Critical shortage';
    if (riskFilter === 'at_risk') return row.risk_level === 'At risk' || row.risk_level === 'Critical shortage';
    if (riskFilter === 'safe') return row.risk_level === 'Safe';
    return true;
  }).sort((a, b) => (a.percentage ?? 999) - (b.percentage ?? 999));

  const subjectBreakdown = [...bySubject.entries()].map(([subject, recs]) => {
    const t = tallyRecords(recs, policy);
    return { subject, attended: t.attended, conducted: t.conducted, missed: t.missed, percentage: t.percentage };
  }).sort((a, b) => (a.percentage ?? 100) - (b.percentage ?? 100));

  const sectionBreakdown = [...bySection.entries()].map(([section_label, recs]) => {
    const t = tallyRecords(recs, policy);
    return { section_label, attended: t.attended, conducted: t.conducted, missed: t.missed, percentage: t.percentage };
  }).sort((a, b) => (a.percentage ?? 100) - (b.percentage ?? 100));

  return ok({
    threshold_percentage: targetThreshold,
    summary: {
      total_evaluated: studentRows.length,
      shortage_count: studentRows.filter((r) => r.conducted > 0 && !r.eligible).length,
      critical_count: studentRows.filter((r) => r.risk_level === 'Critical shortage').length,
      at_risk_count: studentRows.filter((r) => r.risk_level === 'At risk').length,
      zero_conducted_count: studentRows.filter((r) => r.conducted === 0).length,
    },
    students: filteredStudents.slice(0, 200),
    subject_breakdown: subjectBreakdown,
    section_breakdown: sectionBreakdown,
  });
}

async function getHistoricalAttendanceReport(tenant, query = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const policy = resolveTenantPolicy(tenant);
  const yearFilter = tenant.collegeId ? { college_id: tenant.collegeId } : {};
  const [years, terms] = await Promise.all([
    AcademicYear.find(yearFilter).sort({ start_date: -1 }).lean(),
    AcademicTerm.find(yearFilter).sort({ start_date: -1 }).lean(),
  ]);

  const attMatch = {
    is_voided: { $ne: true },
    ...(tenant.collegeId ? { college_id: tenant.collegeId } : {}),
  };
  if (query.academic_year) attMatch.academic_year = String(query.academic_year).trim();
  if (query.academic_year_id && mongoose.Types.ObjectId.isValid(query.academic_year_id)) {
    attMatch.academic_year_id = query.academic_year_id;
  }
  if (query.academic_term_id && mongoose.Types.ObjectId.isValid(query.academic_term_id)) {
    attMatch.academic_term_id = query.academic_term_id;
  }
  if (query.department) attMatch.department = String(query.department).trim();
  if (query.semester) attMatch.semester = String(query.semester).trim();

  const records = await Attendance.find(attMatch, 'academic_year semester department status is_finalised is_voided timestamp').lean();
  const byBucket = new Map();
  for (const r of records) {
    const key = `${r.academic_year || 'Unspecified'} | ${r.semester || 'All Semesters'}`;
    if (!byBucket.has(key)) byBucket.set(key, { academic_year: r.academic_year || 'Unspecified', semester: r.semester || 'All Semesters', records: [], finalised: 0 });
    const b = byBucket.get(key);
    b.records.push(r);
    if (r.is_finalised) b.finalised++;
  }

  const periods = [...byBucket.values()].map((b) => {
    const t = tallyRecords(b.records, policy);
    return {
      academic_year: b.academic_year,
      semester: b.semester,
      total_records: b.records.length,
      finalised_records: b.finalised,
      conducted: t.conducted,
      attended: t.attended,
      missed: t.missed,
      rate_pct: t.percentage,
    };
  });

  return ok({ academic_years: years, academic_terms: terms, periods });
}

function parseCsvLines(csvText) {
  const rawLines = String(csvText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (rawLines.length < 2) return { err: 'CSV must contain a header row and at least one data row.' };
  const splitLine = (line) => line.split(',').map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());
  const headers = splitLine(rawLines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const rows = rawLines.slice(1).map((l, idx) => {
    const cols = splitLine(l);
    const obj = { _row: idx + 2 };
    headers.forEach((h, i) => { obj[h] = cols[i] ?? ''; });
    return obj;
  });
  return { headers, rows };
}

async function previewCsvImport(tenant, body = {}) {
  const err = requireTenantCollegeId(tenant);
  if (err) return err;

  const { csv_text: csvText, default_session_id: defaultSessionId } = body;
  const parsed = parseCsvLines(csvText);
  if (parsed.err) return fail(parsed.err);

  if (parsed.rows.length > 500) return fail('CSV import is capped at 500 rows per batch.');

  const results = [];
  for (const row of parsed.rows) {
    const sessionId = row.session_id || defaultSessionId;
    const rawStatus = row.status || 'Present';
    const normalizedStatus = normalizeManualStatus(rawStatus);
    if (!sessionId || !mongoose.Types.ObjectId.isValid(sessionId)) {
      results.push({ row: row._row, valid: false, reason: 'Invalid or missing session_id' });
      continue;
    }
    if (!normalizedStatus) {
      results.push({ row: row._row, valid: false, reason: `Unsupported status "${rawStatus}"` });
      continue;
    }
    const { err: sErr, session } = await getSessionForTenant(tenant, sessionId);
    if (sErr) {
      results.push({ row: row._row, valid: false, reason: sErr.body.detail });
      continue;
    }
    const { err: stErr, student } = await resolveStudentInTenant(tenant, {
      student_email: row.student_email || row.email,
      student_id: row.student_id,
      usn: row.usn,
    });
    if (stErr) {
      results.push({ row: row._row, valid: false, reason: stErr });
      continue;
    }
    const elig = await evaluateAttendanceEligibility({ studentUser: student, session });
    if (!elig.allowed) {
      results.push({ row: row._row, student_email: student.email, valid: false, reason: elig.detail });
      continue;
    }
    const existing = await Attendance.findOne({ student_email: student.email.toLowerCase(), session_id: sessionId }, 'is_finalised status').lean();
    if (existing?.is_finalised) {
      results.push({ row: row._row, student_email: student.email, valid: false, reason: 'Existing record is finalised' });
      continue;
    }
    results.push({
      row: row._row,
      valid: true,
      session_id: sessionId,
      student_email: student.email.toLowerCase(),
      student_name: student.full_name,
      status: normalizedStatus,
      previous_status: existing?.status || 'Unrecorded',
      reason: row.reason || 'Imported CSV attendance record',
    });
  }

  return ok({
    total_rows: results.length,
    valid_count: results.filter((r) => r.valid).length,
    error_count: results.filter((r) => !r.valid).length,
    rows: results,
  });
}

async function commitCsvImport(tenant, body = {}, actor) {
  const preview = await previewCsvImport(tenant, body);
  if (preview.status !== 200) return preview;

  const validRows = (preview.body.rows || []).filter((r) => r.valid);
  if (validRows.length === 0) {
    return fail('No valid rows to import.', 400, { rows: preview.body.rows });
  }

  // Group valid rows by session_id cleanly
  const bySession = new Map();
  for (const r of validRows) {
    if (!bySession.has(r.session_id)) bySession.set(r.session_id, []);
    bySession.get(r.session_id).push({ student_email: r.student_email, status: r.status, reason: r.reason });
  }

  let totalUpdated = 0;
  const rejected = [...(preview.body.rows || []).filter((r) => !r.valid)];

  for (const [sid, entries] of bySession.entries()) {
    const out = await recordManualOrBulkAttendance(
      tenant,
      { session_id: sid, entries, batch_reason: body.batch_reason || 'CSV Attendance Import' },
      actor,
      { source: 'import' }
    );
    if (out.status === 200) {
      totalUpdated += out.body.updated_count || 0;
      if (Array.isArray(out.body.rejected)) rejected.push(...out.body.rejected);
    }
  }

  await auditService.log('ATTENDANCE_IMPORTED', actor.email, actor.role, {
    imported_count: totalUpdated,
    rejected_count: rejected.length,
    college_id: tenant.collegeId,
  }, actor.ip || '127.0.0.1', { module: 'ATTENDANCE', collegeId: tenant.collegeId });

  return ok({ imported_count: totalUpdated, rejected_count: rejected.length, rejected });
}

module.exports = {
  queryAttendanceExplorer,
  exportAttendanceExplorer,
  getManualDraft,
  saveManualDraft,
  previewManualOrBulkImpact,
  recordManualOrBulkAttendance,
  correctOrVoidRecord,
  getShortageAndAnalyticsReport,
  getHistoricalAttendanceReport,
  previewCsvImport,
  commitCsvImport,
};
