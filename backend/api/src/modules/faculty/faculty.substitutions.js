'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const Department = require('../../models/Department');
const Subject = require('../../models/Subject');
const Section = require('../../models/Section');
const Timetable = require('../../models/Timetable');
const Session = require('../../models/Session');
const FacultyDepartmentAssignment = require('../../models/FacultyDepartmentAssignment');
const FacultySubjectEligibility = require('../../models/FacultySubjectEligibility');
const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const FacultyAvailability = require('../../models/FacultyAvailability');
const FacultySubstitution = require('../../models/FacultySubstitution');
const FacultyTransfer = require('../../models/FacultyTransfer');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const {
  resolveCollegeContext,
  assertFacultyInTenant,
  serializeDoc,
  csvCell,
  parseTimeSlotRange,
  timeRangesOverlap,
  syncUserFacultySnapshot,
  logFacultyAuditAndEvent,
} = require('./faculty.helpers');
const { calculateFacultyWorkload } = require('./faculty.workload');
const { createAssignment } = require('./faculty.assignments');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

// ─── Availability Management ────────────────────────────────────────────────
async function getAvailability(tenant, facultyIdentifier) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, facultyIdentifier);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const doc = await FacultyAvailability.findOne({ college_id: ctx.collegeId, faculty_user_id: facCheck.faculty._id }).lean();
  return {
    status: 200,
    body: {
      success: true,
      availability: doc ? serializeDoc(doc) : {
        faculty_user_id: facCheck.faculty._id.toString(),
        faculty_email: facCheck.faculty.email,
        working_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        available_slots: [],
        unavailable_slots: [],
        exceptions: [],
        history: [],
      },
    },
  };
}

async function upsertAvailability(tenant, facultyIdentifier, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, facultyIdentifier);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const fac = facCheck.faculty;

  const update = {
    faculty_email: fac.email.toLowerCase(),
    updated_by: actor.email,
  };
  if (Array.isArray(body.working_days)) update.working_days = body.working_days.map((d) => String(d).trim()).filter(Boolean);
  if (Array.isArray(body.available_slots)) update.available_slots = body.available_slots;
  if (Array.isArray(body.unavailable_slots)) update.unavailable_slots = body.unavailable_slots;
  if (Array.isArray(body.exceptions)) update.exceptions = body.exceptions;

  const doc = await FacultyAvailability.findOneAndUpdate(
    { college_id: ctx.collegeId, faculty_user_id: fac._id },
    {
      $set: update,
      $push: { history: { updated_by: actor.email, updated_at: new Date(), summary: String(body.summary || 'Availability updated').slice(0, 200) } },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  await logFacultyAuditAndEvent({
    action: 'FACULTY_AVAILABILITY_UPDATED',
    domainEvent: DOMAIN_EVENTS.FACULTY_AVAILABILITY_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: fac._id.toString(),
    details: { faculty_email: fac.email },
    targetEmails: [fac.email],
  });

  return { status: 200, body: { success: true, availability: serializeDoc(doc) } };
}

// ─── Substitute Teacher Management ──────────────────────────────────────────
async function listSubstitutions(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  if (query.substitute_faculty_id && mongoose.Types.ObjectId.isValid(query.substitute_faculty_id)) filter.substitute_faculty_id = query.substitute_faculty_id;
  if (query.original_faculty_id && mongoose.Types.ObjectId.isValid(query.original_faculty_id)) filter.original_faculty_id = query.original_faculty_id;
  const rows = await FacultySubstitution.find(filter).sort({ substitute_date: -1, created_at: -1 }).limit(150).lean();
  return { status: 200, body: { success: true, substitutions: rows.map(serializeDoc) } };
}

async function previewSubstitution(tenant, body) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const origCheck = await assertFacultyInTenant(tenant, body.original_faculty_id);
  if (!origCheck.ok) return { status: origCheck.status, body: { detail: `Original faculty: ${origCheck.detail}` } };
  const subCheck = await assertFacultyInTenant(tenant, body.substitute_faculty_id);
  if (!subCheck.ok) return { status: subCheck.status, body: { detail: `Substitute faculty: ${subCheck.detail}` } };

  const orig = origCheck.faculty;
  const sub = subCheck.faculty;
  if (orig._id.toString() === sub._id.toString()) return { status: 400, body: { detail: 'Original and substitute faculty must differ.' } };
  if ((sub.account_status || 'active') !== 'active') return { status: 409, body: { detail: 'Substitute faculty account is not active.' } };

  const subDate = body.substitute_date ? new Date(body.substitute_date) : new Date();
  const dateStr = subDate.toISOString().slice(0, 10);
  const startTime = body.start_time || '09:00';
  const endTime = body.end_time || '10:00';
  const { durationMinutes } = parseTimeSlotRange(`${startTime}-${endTime}`);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const dayKey = dayNames[subDate.getUTCDay()];

  const [subSlots, existingSubs, subAvail, wlRes] = await Promise.all([
    Timetable.find({ college_id: ctx.collegeIdStr, teacher_email: sub.email.toLowerCase(), is_cancelled: { $ne: true }, status: { $in: ['draft', 'published'] } }).lean(),
    FacultySubstitution.find({ college_id: ctx.collegeId, substitute_faculty_id: sub._id, status: { $in: ['approved', 'scheduled', 'active'] } }).lean(),
    FacultyAvailability.findOne({ college_id: ctx.collegeId, faculty_user_id: sub._id }).lean(),
    calculateFacultyWorkload(tenant, sub._id.toString()),
  ]);

  const conflicts = [];
  const reqR = parseTimeSlotRange(`${startTime}-${endTime}`);
  for (const s of subSlots) {
    if (String(s.day).slice(0, 3).toLowerCase() === dayKey.toLowerCase()) {
      const sR = parseTimeSlotRange(s.time);
      if (timeRangesOverlap(reqR.startMinutes, reqR.endMinutes, sR.startMinutes, sR.endMinutes)) {
        conflicts.push(`Substitute already teaches "${s.subject}" on ${s.day} ${s.time}.`);
      }
    }
  }
  for (const es of existingSubs) {
    if (new Date(es.substitute_date).toISOString().slice(0, 10) === dateStr) {
      const eR = parseTimeSlotRange(`${es.start_time}-${es.end_time}`);
      if (timeRangesOverlap(reqR.startMinutes, reqR.endMinutes, eR.startMinutes, eR.endMinutes)) {
        conflicts.push(`Substitute already booked for "${es.subject_name}" on ${dateStr}.`);
      }
    }
  }
  if (subAvail) {
    if ((subAvail.working_days || []).length > 0 && !subAvail.working_days.some((d) => String(d).slice(0, 3).toLowerCase() === dayKey.toLowerCase())) {
      conflicts.push(`${dayKey} is outside substitute faculty working days.`);
    }
    for (const ex of subAvail.exceptions || []) {
      if (ex.date === dateStr && ex.is_available === false) {
        conflicts.push(`Substitute has marked unavailability on ${dateStr}.`);
      }
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      compatible: conflicts.length === 0,
      conflicts,
      substitute_remaining_capacity: wlRes.status === 200 ? wlRes.body.workload.remaining_scheduled_capacity : null,
      duration_minutes: body.duration_minutes || durationMinutes,
      original_faculty: { id: orig._id.toString(), name: orig.full_name, email: orig.email },
      substitute_faculty: { id: sub._id.toString(), name: sub.full_name, email: sub.email },
    },
  };
}

async function confirmSubstitution(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!body.reason || !String(body.reason).trim()) return { status: 400, body: { detail: 'Substitution reason is required.' } };
  if (!body.subject_name || !String(body.subject_name).trim()) return { status: 400, body: { detail: 'subject_name is required.' } };

  const prev = await previewSubstitution(tenant, body);
  if (prev.status !== 200) return prev;
  if (!prev.body.compatible && !body.override_conflicts) {
    return { status: 409, body: { detail: `Substitution conflicts detected: ${prev.body.conflicts.join('; ')}`, conflicts: prev.body.conflicts } };
  }

  const subDate = body.substitute_date ? new Date(body.substitute_date) : new Date();
  const isFuture = subDate.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10);
  const status = body.approve === false ? 'pending' : isFuture ? 'scheduled' : 'approved';

  const created = await FacultySubstitution.create({
    college_id: ctx.collegeId,
    original_faculty_id: prev.body.original_faculty.id,
    original_faculty_email: prev.body.original_faculty.email,
    substitute_faculty_id: prev.body.substitute_faculty.id,
    substitute_faculty_email: prev.body.substitute_faculty.email,
    subject_offering_id: body.subject_offering_id || null,
    section_id: body.section_id || null,
    timetable_slot_id: body.timetable_slot_id || null,
    subject_name: String(body.subject_name).trim(),
    section_name: String(body.section_name || '').trim(),
    substitute_date: subDate,
    start_time: body.start_time || '09:00',
    end_time: body.end_time || '10:00',
    duration_minutes: Number(body.duration_minutes || prev.body.duration_minutes || 60),
    reason: String(body.reason).trim().slice(0, 300),
    status,
    requested_by: actor.email,
    approved_by: status !== 'pending' ? actor.email : null,
    approved_at: status !== 'pending' ? new Date() : null,
  });

  await logFacultyAuditAndEvent({
    action: 'FACULTY_SUBSTITUTION_CREATED',
    domainEvent: DOMAIN_EVENTS.FACULTY_SUBSTITUTE_ASSIGNED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: created._id.toString(),
    details: {
      original_email: created.original_faculty_email,
      substitute_email: created.substitute_faculty_email,
      subject_name: created.subject_name,
      date: subDate.toISOString().slice(0, 10),
    },
    targetEmails: [created.original_faculty_email, created.substitute_faculty_email],
  });

  return { status: 201, body: { success: true, substitution: serializeDoc(created) } };
}

async function transitionSubstitution(tenant, id, action, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid substitution ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const doc = await FacultySubstitution.findById(id);
  if (!doc) return { status: 404, body: { detail: 'Substitution record not found.' } };
  if (!tenant.isSuperAdmin && doc.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  if (action === 'approve') {
    doc.status = doc.substitute_date.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10) ? 'scheduled' : 'approved';
    doc.approved_by = actor.email;
    doc.approved_at = new Date();
  } else if (action === 'complete') {
    doc.status = 'completed';
  } else if (action === 'cancel' || action === 'reject') {
    doc.status = action === 'reject' ? 'rejected' : 'cancelled';
    doc.cancelled_by = actor.email;
    doc.cancellation_reason = String(body.reason || `${action}ed by administrator`).slice(0, 300);
  } else {
    return { status: 400, body: { detail: `Unsupported substitution action "${action}".` } };
  }
  await doc.save();
  await logFacultyAuditAndEvent({
    action: `FACULTY_SUBSTITUTION_${action.toUpperCase()}D`,
    domainEvent: action === 'cancel' || action === 'reject' ? DOMAIN_EVENTS.FACULTY_SUBSTITUTE_CANCELLED : DOMAIN_EVENTS.FACULTY_SUBSTITUTE_COMPLETED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: id,
    details: { status: doc.status, substitute_email: doc.substitute_faculty_email },
    targetEmails: [doc.original_faculty_email, doc.substitute_faculty_email],
  });
  return { status: 200, body: { success: true, substitution: serializeDoc(doc) } };
}

// ─── Faculty Department & Campus Transfers ──────────────────────────────────
async function previewTransfer(tenant, body) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, body.faculty_user_id);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const fac = facCheck.faculty;

  const refCheck = await validateRelationshipRefs(tenant, { department_id: body.to_department_id, campus_id: body.to_campus_id });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  const [activeAssigns, activeSlots] = await Promise.all([
    FacultyTeachingAssignment.find({ college_id: ctx.collegeId, faculty_user_id: fac._id, status: { $in: ['active', 'scheduled'] } }).lean(),
    Timetable.countDocuments({ college_id: ctx.collegeIdStr, teacher_email: fac.email.toLowerCase(), is_cancelled: { $ne: true }, status: 'published' }),
  ]);

  return {
    status: 200,
    body: {
      success: true,
      impact: {
        faculty_name: fac.full_name,
        faculty_email: fac.email,
        active_teaching_assignments: activeAssigns.length,
        published_timetable_slots: activeSlots,
        warning: activeAssigns.length > 0 ? `${activeAssigns.length} active teaching assignment(s) should be transferred or assigned replacements so classes are not left uncovered.` : null,
      },
    },
  };
}

async function confirmTransfer(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, body.faculty_user_id);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const fac = facCheck.faculty;
  if (!body.reason || !String(body.reason).trim()) return { status: 400, body: { detail: 'Transfer reason is required.' } };

  const prev = await previewTransfer(tenant, body);
  if (prev.status !== 200) return prev;

  const curPrimary = await FacultyDepartmentAssignment.findOne({ college_id: ctx.collegeId, faculty_user_id: fac._id, is_primary: true, status: 'active' });
  const effDate = body.effective_date ? new Date(body.effective_date) : new Date();
  const isFuture = effDate.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10);

  const transfer = await FacultyTransfer.create({
    college_id: ctx.collegeId,
    faculty_user_id: fac._id,
    faculty_email: fac.email.toLowerCase(),
    from_department_id: curPrimary?.department_id || null,
    to_department_id: body.to_department_id || null,
    from_campus_id: curPrimary?.campus_id || null,
    to_campus_id: body.to_campus_id || null,
    effective_date: effDate,
    impact_snapshot: prev.body.impact,
    reason: String(body.reason).trim().slice(0, 300),
    status: isFuture ? 'scheduled' : 'executed',
    requested_by: actor.email,
    approved_by: actor.email,
    executed_by: isFuture ? null : actor.email,
    executed_at: isFuture ? null : new Date(),
  });

  if (!isFuture && body.to_department_id) {
    if (curPrimary) {
      curPrimary.status = 'transferred';
      curPrimary.is_primary = false;
      curPrimary.effective_to = effDate;
      await curPrimary.save();
    }
    await FacultyDepartmentAssignment.create({
      college_id: ctx.collegeId,
      faculty_user_id: fac._id,
      faculty_email: fac.email.toLowerCase(),
      department_id: body.to_department_id,
      campus_id: body.to_campus_id || null,
      is_primary: true,
      role_type: 'member',
      effective_from: effDate,
      status: 'active',
      reason: `Transfer: ${transfer.reason}`,
      approved_by: actor.email,
      created_by: actor.email,
    });
    await syncUserFacultySnapshot(fac._id, ctx.collegeId);
  }

  await logFacultyAuditAndEvent({
    action: 'FACULTY_DEPARTMENT_TRANSFERRED',
    domainEvent: DOMAIN_EVENTS.FACULTY_DEPARTMENT_TRANSFERRED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: transfer._id.toString(),
    details: { faculty_email: fac.email, to_department_id: body.to_department_id, status: transfer.status },
    targetEmails: [fac.email],
  });

  return { status: 200, body: { success: true, transfer: serializeDoc(transfer) } };
}

async function listTransfers(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const rows = await FacultyTransfer.find({ college_id: ctx.collegeId }).sort({ created_at: -1 }).limit(100).lean();
  return { status: 200, body: { success: true, transfers: rows.map(serializeDoc) } };
}

// ─── Timeline, Bulk Import & Operational CSV Reports ────────────────────────
async function getFacultyDetailAndHistory(tenant, facultyIdentifier) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, facultyIdentifier);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const fac = facCheck.faculty;

  const [deptAssigns, eligibilities, teachingAssigns, subs, transfers, wlRes, availRes] = await Promise.all([
    FacultyDepartmentAssignment.find({ college_id: ctx.collegeId, faculty_user_id: fac._id }).sort({ created_at: -1 }).lean(),
    FacultySubjectEligibility.find({ college_id: ctx.collegeId, faculty_user_id: fac._id }).sort({ created_at: -1 }).lean(),
    FacultyTeachingAssignment.find({ college_id: ctx.collegeId, faculty_user_id: fac._id }).sort({ created_at: -1 }).lean(),
    FacultySubstitution.find({ college_id: ctx.collegeId, $or: [{ original_faculty_id: fac._id }, { substitute_faculty_id: fac._id }] }).sort({ substitute_date: -1 }).lean(),
    FacultyTransfer.find({ college_id: ctx.collegeId, faculty_user_id: fac._id }).sort({ created_at: -1 }).lean(),
    calculateFacultyWorkload(tenant, fac._id.toString()),
    getAvailability(tenant, fac._id.toString()),
  ]);

  const timeline = [];
  for (const d of deptAssigns) timeline.push({ event_type: 'DEPARTMENT', title: `Department (${d.role_type}: ${d.status})`, effective_date: d.effective_from || d.created_at, actor: d.approved_by || d.created_by, reason: d.reason });
  for (const a of teachingAssigns) timeline.push({ event_type: 'TEACHING', title: `${a.subject_name || 'Responsibility'} (${a.responsibility}: ${a.status})`, effective_date: a.effective_start_date || a.created_at, actor: a.approved_by || a.created_by, reason: a.revocation_reason || a.reason });
  for (const s of subs) timeline.push({ event_type: 'SUBSTITUTION', title: `Substitute ${s.subject_name} (${s.status})`, effective_date: s.substitute_date, actor: s.approved_by || s.requested_by, reason: s.reason });
  for (const t of transfers) timeline.push({ event_type: 'TRANSFER', title: `Faculty Transfer (${t.status})`, effective_date: t.executed_at || t.effective_date, actor: t.executed_by || t.requested_by, reason: t.reason });
  timeline.sort((x, y) => new Date(y.effective_date || 0).getTime() - new Date(x.effective_date || 0).getTime());

  return {
    status: 200,
    body: {
      success: true,
      faculty: {
        id: fac._id.toString(),
        full_name: fac.full_name,
        email: fac.email,
        employee_id: fac.employee_id || null,
        designation: fac.designation || null,
        department: fac.department || null,
        account_status: fac.account_status,
      },
      department_assignments: deptAssigns.map(serializeDoc),
      subject_eligibilities: eligibilities.map(serializeDoc),
      teaching_assignments: teachingAssigns.map(serializeDoc),
      substitutions: subs.map(serializeDoc),
      transfers: transfers.map(serializeDoc),
      workload: wlRes.status === 200 ? wlRes.body.workload : null,
      policy: wlRes.status === 200 ? wlRes.body.policy : null,
      availability: availRes.status === 200 ? availRes.body.availability : null,
      timeline,
    },
  };
}

function getTemplateCsv() {
  return {
    filename: 'smartface_faculty_assignments_template.csv',
    content: 'faculty_identifier,department_code,subject_code,section_code,responsibility,weekly_hours,effective_start_date\nprof@campus.edu,CSE,CS101,A,primary_lecturer,4,2026-08-01\n',
  };
}

async function resolveImportRows(ctx, rows = []) {
  const [depts, subs, secs] = await Promise.all([
    Department.find({ college_id: ctx.collegeId, status: 'active' }, '_id name code').lean(),
    Subject.find({ college_id: ctx.collegeId, status: 'active' }, '_id name code').lean(),
    Section.find({ status: 'active' }, '_id course_id name').lean(),
  ]);
  const dMap = new Map(depts.map((d) => [String(d.code).toUpperCase(), d]));
  const sMap = new Map(subs.map((s) => [String(s.code).toUpperCase(), s]));

  const valid = [];
  const errors = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const facIdent = String(r.faculty_identifier || r.email || '').trim().toLowerCase();
    const subCode = String(r.subject_code || '').trim().toUpperCase();
    if (!facIdent || !subCode) {
      errors.push({ row: i + 1, reason: 'faculty_identifier and subject_code are required.' });
      continue;
    }
    const fac = await User.findOne({ college_id: ctx.collegeIdStr, role: { $in: ['teacher', 'hod'] }, $or: [{ email: facIdent }, { employee_id: facIdent.toUpperCase() }] }, '_id email').lean();
    if (!fac) {
      errors.push({ row: i + 1, reason: `Faculty "${facIdent}" not found in institution.` });
      continue;
    }
    const sub = sMap.get(subCode);
    if (!sub) {
      errors.push({ row: i + 1, reason: `Active subject_code "${subCode}" not found.` });
      continue;
    }
    const dept = r.department_code ? dMap.get(String(r.department_code).trim().toUpperCase()) : null;
    const sec = r.section_code ? secs.find((x) => x.name.toUpperCase() === String(r.section_code).trim().toUpperCase()) : null;
    valid.push({
      row: i + 1,
      faculty_user_id: fac._id.toString(),
      faculty_email: fac.email,
      department_id: dept?._id?.toString() || undefined,
      subject_id: sub._id.toString(),
      section_id: sec?._id?.toString() || undefined,
      responsibility: r.responsibility || 'primary_lecturer',
      weekly_hours: r.weekly_hours ? Number(r.weekly_hours) : undefined,
      effective_start_date: r.effective_start_date || undefined,
      allow_exceptional_eligibility: true,
    });
  }
  return { valid, errors };
}

async function previewFacultyImport(tenant, rows = []) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!Array.isArray(rows) || rows.length === 0) return { status: 400, body: { detail: 'rows array is required.' } };
  const { valid, errors } = await resolveImportRows(ctx, rows.slice(0, 150));
  return { status: 200, body: { success: true, valid_count: valid.length, error_count: errors.length, valid_rows: valid, errors } };
}

async function confirmFacultyImport(tenant, rows = [], actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const { valid, errors } = await resolveImportRows(ctx, (rows || []).slice(0, 150));
  const created = [];
  const allErrors = [...errors];
  for (const v of valid) {
    const out = await createAssignment(tenant, v.faculty_user_id, v, actor);
    if (out.status < 300) created.push(out.body.assignment);
    else allErrors.push({ row: v.row, reason: out.body.detail });
  }
  return { status: 200, body: { success: allErrors.length === 0, created_count: created.length, error_count: allErrors.length, created, errors: allErrors } };
}

async function exportFacultyReportCsv(tenant, reportType = 'assignments') {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  if (reportType === 'workload') {
    const facs = await User.find({ college_id: ctx.collegeIdStr, role: { $in: ['teacher', 'hod'] }, account_status: 'active' }, '_id full_name email department').lean();
    const headers = ['Faculty Name', 'Email', 'Department', 'Scheduled Teaching Hours', 'Admin Hours', 'Total Committed', 'Policy Limit', 'Remaining Capacity', 'Conducted Hours', 'Over Limit'];
    const lines = [headers.map(csvCell).join(',')];
    for (const f of facs) {
      const wl = await calculateFacultyWorkload(tenant, f._id.toString());
      if (wl.status !== 200) continue;
      const w = wl.body.workload;
      lines.push([f.full_name, f.email, f.department || '', w.scheduled_teaching_hours, w.admin_responsibility_hours, w.total_committed_hours, wl.body.policy.max_weekly_hours, w.remaining_scheduled_capacity, w.conducted_teaching_hours, w.over_limit ? 'Yes' : 'No'].map(csvCell).join(','));
    }
    return { status: 200, csv: lines.join('\n') };
  }

  const rows = await FacultyTeachingAssignment.find({ college_id: ctx.collegeId }).sort({ created_at: -1 }).lean();
  const headers = ['Faculty Email', 'Subject', 'Subject Code', 'Section', 'Responsibility', 'Type', 'Weekly Hours', 'Status', 'Start Date', 'End Date'];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push([r.faculty_email, r.subject_name, r.subject_code, r.section_name, r.responsibility, r.assignment_type, r.weekly_hours, r.status, r.effective_start_date ? new Date(r.effective_start_date).toISOString().slice(0, 10) : '', r.effective_end_date ? new Date(r.effective_end_date).toISOString().slice(0, 10) : ''].map(csvCell).join(','));
  }
  return { status: 200, csv: lines.join('\n') };
}

module.exports = {
  getAvailability,
  upsertAvailability,
  listSubstitutions,
  previewSubstitution,
  confirmSubstitution,
  transitionSubstitution,
  previewTransfer,
  confirmTransfer,
  listTransfers,
  getFacultyDetailAndHistory,
  getTemplateCsv,
  previewFacultyImport,
  confirmFacultyImport,
  exportFacultyReportCsv,
};
