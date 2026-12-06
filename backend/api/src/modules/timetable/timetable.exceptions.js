'use strict';

const mongoose = require('mongoose');
const ScheduledOccurrence = require('../../models/ScheduledOccurrence');
const ScheduleException = require('../../models/ScheduleException');
const TimetableVersion = require('../../models/TimetableVersion');
const Timetable = require('../../models/Timetable');
const Session = require('../../models/Session');
const Holiday = require('../../models/Holiday');
const Classroom = require('../../models/Classroom');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const User = require('../../models/User');
const { confirmSubstitution } = require('../faculty/faculty.substitutions');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');
const {
  resolveCollegeContext,
  serializeDoc,
  toDateKey,
  getDayNameUtc,
  parseRuleTime,
  intervalsOverlap,
  logTimetableAuditAndEvent,
} = require('./timetable.helpers');
const { validateProposedRule } = require('./timetable.constraints');

async function listExceptions(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.exception_type && query.exception_type !== 'all') filter.exception_type = String(query.exception_type);
  const rows = await ScheduleException.find(filter).sort({ created_at: -1 }).limit(150).lean();
  return { status: 200, body: { success: true, exceptions: rows.map(serializeDoc) } };
}

async function rescheduleOccurrence(tenant, occId, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(occId)) return { status: 400, body: { detail: 'Invalid occurrence ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const occ = await ScheduledOccurrence.findById(occId);
  if (!occ) return { status: 404, body: { detail: 'Scheduled occurrence not found.' } };
  if (!tenant.isSuperAdmin && occ.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };
  if (occ.status === 'completed') return { status: 409, body: { detail: 'Completed academic sessions cannot be rescheduled.' } };
  if (occ.linked_session_id) {
    const sess = await Session.findById(occ.linked_session_id, 'status is_active').lean();
    if (sess && (sess.is_active || ['closed', 'under_review', 'finalised'].includes(sess.status))) {
      return { status: 409, body: { detail: `Linked attendance session is "${sess.status}"; close/resolve via session governance.` } };
    }
  }

  const newDate = toDateKey(body.new_date || occ.date);
  const newDay = getDayNameUtc(newDate) || occ.day;
  const startTime = String(body.start_time || occ.start_time).trim();
  const endTime = String(body.end_time || occ.end_time).trim();
  const parsed = parseRuleTime(startTime, endTime);
  const newRoom = body.room !== undefined ? String(body.room).trim().toUpperCase() : occ.room;
  const newTeacher = body.teacher_email !== undefined ? String(body.teacher_email).trim().toLowerCase() : occ.teacher_email;
  const reason = String(body.reason || 'Administrative reschedule').trim().slice(0, 300);

  // Check same-date peer occurrence collisions (faculty, room, section)
  const peers = await ScheduledOccurrence.find({
    college_id: ctx.collegeId,
    _id: { $ne: occ._id },
    date: newDate,
    status: { $in: ['published', 'scheduled', 'rescheduled'] },
  }).lean();

  for (const p of peers) {
    const pT = parseRuleTime(p.start_time, p.end_time, p.time);
    if (!intervalsOverlap(parsed.startMinutes, parsed.endMinutes, pT.startMinutes, pT.endMinutes)) continue;
    if (newRoom && p.room === newRoom) return { status: 409, body: { detail: `Classroom ${newRoom} is already booked on ${newDate} ${p.time}.` } };
    if (newTeacher && p.teacher_email === newTeacher) return { status: 409, body: { detail: `Teacher ${newTeacher} already teaches on ${newDate} ${p.time}.` } };
    if (occ.user_id && p.user_id === occ.user_id && (!occ.batch_group || !p.batch_group || occ.batch_group === p.batch_group)) {
      return { status: 409, body: { detail: `Section ${occ.user_id} already has "${p.subject}" on ${newDate} ${p.time}.` } };
    }
  }

  // Also check room maintenance & faculty availability
  const check = await validateProposedRule(tenant, {
    user_id: occ.user_id,
    batch_group: occ.batch_group,
    section_id: occ.section_id,
    session_type: occ.session_type,
    days_of_week: [newDay],
    start_time: startTime,
    end_time: endTime,
    room: newRoom,
    teacher_email: newTeacher,
  }, { versionId: occ.timetable_version_id?.toString(), excludeRuleId: occ.rule_id?.toString() });
  if (!check.ok && !body.override_warnings) {
    return { status: 409, body: { detail: check.conflicts[0]?.detail || 'Reschedule conflict detected.', conflicts: check.conflicts } };
  }

  const prevSnap = { date: occ.date, day: occ.day, start_time: occ.start_time, end_time: occ.end_time, room: occ.room, teacher_email: occ.teacher_email };
  occ.rescheduled_from = `${occ.date} ${occ.time}`;
  occ.date = newDate;
  occ.day = newDay;
  occ.start_time = startTime;
  occ.end_time = endTime;
  occ.time = `${startTime}-${endTime}`;
  occ.duration_minutes = parsed.durationMinutes;
  occ.room = newRoom;
  occ.teacher_email = newTeacher;
  occ.status = 'rescheduled';
  occ.occurrence_key = `${occ.timetable_version_id}_${occ.rule_id || occ._id}_${newDate}_${startTime}_${occ._id.toString().slice(-4)}`;
  occ.version = (occ.version || 1) + 1;
  await occ.save();

  const exc = await ScheduleException.create({
    college_id: ctx.collegeId,
    timetable_version_id: occ.timetable_version_id,
    occurrence_id: occ._id,
    rule_id: occ.rule_id,
    exception_type: 'reschedule',
    effective_date: newDate,
    previous_snapshot: prevSnap,
    updated_snapshot: { date: newDate, day: newDay, time: occ.time, room: newRoom, teacher_email: newTeacher },
    reason,
    created_by: actor.email,
    approved_by: actor.email,
  });

  await logTimetableAuditAndEvent({
    action: 'LECTURE_RESCHEDULED',
    domainEvent: DOMAIN_EVENTS.LECTURE_RESCHEDULED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: occ._id.toString(),
    resourceType: 'scheduled_occurrence',
    details: { subject: occ.subject, from: prevSnap, to: { date: newDate, time: occ.time, room: newRoom } },
    targetEmails: [occ.teacher_email].filter(Boolean),
  });

  return { status: 200, body: { success: true, occurrence: serializeDoc(occ), exception: serializeDoc(exc) } };
}

async function cancelOrRestoreOccurrence(tenant, occId, mode, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(occId)) return { status: 400, body: { detail: 'Invalid occurrence ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const occ = await ScheduledOccurrence.findById(occId);
  if (!occ) return { status: 404, body: { detail: 'Occurrence not found.' } };
  if (!tenant.isSuperAdmin && occ.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  if (mode === 'cancel') {
    if (occ.status === 'completed') return { status: 409, body: { detail: 'Completed sessions cannot be cancelled.' } };
    if (occ.linked_session_id) {
      const sess = await Session.findById(occ.linked_session_id, 'status is_active').lean();
      if (sess && (sess.is_active || ['closed', 'under_review', 'finalised'].includes(sess.status)) && !body.confirm_session_intervention) {
        return { status: 409, body: { detail: `Attendance session (${sess.status}) exists; confirm explicit intervention before cancelling.` } };
      }
    }
    const reason = String(body.reason || 'Cancelled by administration').trim().slice(0, 300);
    occ.status = 'cancelled';
    occ.cancellation_reason = reason;
    occ.version = (occ.version || 1) + 1;
    await occ.save();

    await ScheduleException.create({
      college_id: ctx.collegeId,
      timetable_version_id: occ.timetable_version_id,
      occurrence_id: occ._id,
      rule_id: occ.rule_id,
      exception_type: 'cancellation',
      effective_date: occ.date,
      previous_snapshot: { status: 'published' },
      updated_snapshot: { status: 'cancelled', reason },
      reason,
      created_by: actor.email,
      approved_by: actor.email,
    });

    await logTimetableAuditAndEvent({
      action: 'LECTURE_CANCELLED',
      domainEvent: DOMAIN_EVENTS.LECTURE_CANCELLED,
      actorEmail: actor.email,
      actorRole: actor.role,
      ip: actor.ip,
      collegeId: ctx.collegeIdStr,
      entityId: occId,
      resourceType: 'scheduled_occurrence',
      details: { subject: occ.subject, date: occ.date, time: occ.time, reason },
      targetEmails: [occ.teacher_email].filter(Boolean),
    });
    return { status: 200, body: { success: true, occurrence: serializeDoc(occ) } };
  }

  // Restore
  if (!['cancelled', 'holiday_skipped'].includes(occ.status)) {
    return { status: 409, body: { detail: `Only cancelled or holiday-skipped lectures can be restored (current "${occ.status}").` } };
  }
  occ.status = 'published';
  occ.cancellation_reason = '';
  occ.version = (occ.version || 1) + 1;
  await occ.save();

  await ScheduleException.create({
    college_id: ctx.collegeId,
    timetable_version_id: occ.timetable_version_id,
    occurrence_id: occ._id,
    exception_type: 'restore',
    effective_date: occ.date,
    previous_snapshot: { status: 'cancelled' },
    updated_snapshot: { status: 'published' },
    reason: String(body.reason || 'Lecture restored by administration').slice(0, 300),
    created_by: actor.email,
    approved_by: actor.email,
  });

  await logTimetableAuditAndEvent({
    action: 'LECTURE_RESTORED',
    domainEvent: DOMAIN_EVENTS.LECTURE_RESTORED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: occId,
    resourceType: 'scheduled_occurrence',
    details: { subject: occ.subject, date: occ.date, time: occ.time },
    targetEmails: [occ.teacher_email].filter(Boolean),
  });
  return { status: 200, body: { success: true, occurrence: serializeDoc(occ) } };
}

async function assignSubstituteToOccurrence(tenant, occId, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(occId)) return { status: 400, body: { detail: 'Invalid occurrence ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const occ = await ScheduledOccurrence.findById(occId);
  if (!occ) return { status: 404, body: { detail: 'Occurrence not found.' } };
  if (!tenant.isSuperAdmin && occ.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };
  if (occ.status === 'cancelled' || occ.status === 'completed') {
    return { status: 409, body: { detail: `Cannot assign substitute to "${occ.status}" lecture.` } };
  }

  // Reuse Faculty Management's authoritative substitution engine
  const subRes = await confirmSubstitution(tenant, {
    original_faculty_id: occ.faculty_user_id || occ.teacher_email,
    substitute_faculty_id: body.substitute_faculty_id,
    subject_offering_id: occ.subject_offering_id,
    section_id: occ.section_id,
    subject_name: occ.subject,
    section_name: occ.user_id,
    substitute_date: occ.date,
    start_time: occ.start_time,
    end_time: occ.end_time,
    duration_minutes: occ.duration_minutes,
    reason: body.reason || 'Timetable substitute allocation',
    override_conflicts: Boolean(body.override_conflicts),
  }, actor);

  if (subRes.status >= 300) return subRes;

  const subDoc = subRes.body.substitution;
  occ.substitute_faculty_id = subDoc.substitute_faculty_id;
  occ.substitute_faculty = subDoc.substitute_faculty_email;
  occ.version = (occ.version || 1) + 1;
  await occ.save();

  await ScheduleException.create({
    college_id: ctx.collegeId,
    timetable_version_id: occ.timetable_version_id,
    occurrence_id: occ._id,
    exception_type: 'substitute',
    effective_date: occ.date,
    previous_snapshot: { teacher_email: occ.teacher_email },
    updated_snapshot: { substitute_faculty: occ.substitute_faculty },
    reason: body.reason || 'Substitute assigned',
    created_by: actor.email,
    approved_by: actor.email,
  });

  return { status: 200, body: { success: true, occurrence: serializeDoc(occ), substitution: subDoc } };
}

async function createMakeupOccurrence(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const dateKey = toDateKey(body.date);
  if (!dateKey || !body.subject || !body.start_time || !body.end_time) {
    return { status: 400, body: { detail: 'date, subject, start_time, and end_time are required for makeup sessions.' } };
  }

  let versionId = body.timetable_version_id;
  if (!versionId || !mongoose.Types.ObjectId.isValid(versionId)) {
    const pubVer = await TimetableVersion.findOne({ college_id: ctx.collegeId, status: 'published' }).sort({ published_at: -1 }).lean();
    versionId = pubVer?._id?.toString();
  }
  if (!versionId) return { status: 409, body: { detail: 'Publish or select a timetable version before adding makeup sessions.' } };

  const day = getDayNameUtc(dateKey) || 'Monday';
  const parsed = parseRuleTime(body.start_time, body.end_time);
  const teacherEmail = String(body.teacher_email || '').trim().toLowerCase();
  const room = String(body.room || '').trim().toUpperCase();
  const userId = String(body.user_id || 'GENERAL').trim().toUpperCase();

  const check = await validateProposedRule(tenant, {
    user_id: userId,
    batch_group: body.batch_group || '',
    section_id: body.section_id || null,
    session_type: body.session_type || 'special',
    days_of_week: [day],
    start_time: body.start_time,
    end_time: body.end_time,
    room,
    teacher_email: teacherEmail,
  }, { versionId });
  if (!check.ok && !body.override_warnings) {
    return { status: 409, body: { detail: check.conflicts[0]?.detail || 'Makeup session conflicts with existing schedule.', conflicts: check.conflicts } };
  }

  const facDoc = teacherEmail ? await User.findOne({ email: teacherEmail }, '_id').lean() : null;
  const occKey = `MAKEUP_${versionId}_${dateKey}_${body.start_time}_${Date.now()}`;
  const occ = await ScheduledOccurrence.create({
    college_id: ctx.collegeId,
    timetable_version_id: versionId,
    occurrence_key: occKey,
    user_id: userId,
    batch_group: String(body.batch_group || ''),
    section_id: body.section_id && mongoose.Types.ObjectId.isValid(body.section_id) ? body.section_id : null,
    subject_offering_id: body.subject_offering_id && mongoose.Types.ObjectId.isValid(body.subject_offering_id) ? body.subject_offering_id : null,
    subject: String(body.subject).trim(),
    subject_code: String(body.subject_code || '').trim().toUpperCase(),
    faculty_user_id: facDoc?._id || null,
    teacher_email: teacherEmail,
    room,
    session_type: body.session_type || 'special',
    date: dateKey,
    day,
    start_time: String(body.start_time).trim(),
    end_time: String(body.end_time).trim(),
    time: `${String(body.start_time).trim()}-${String(body.end_time).trim()}`,
    duration_minutes: parsed.durationMinutes,
    is_makeup: true,
    original_cancelled_occurrence_id: body.original_cancelled_occurrence_id && mongoose.Types.ObjectId.isValid(body.original_cancelled_occurrence_id)
      ? body.original_cancelled_occurrence_id
      : null,
    status: 'published',
  });

  await ScheduleException.create({
    college_id: ctx.collegeId,
    timetable_version_id: versionId,
    occurrence_id: occ._id,
    exception_type: 'makeup',
    effective_date: dateKey,
    updated_snapshot: { subject: occ.subject, date: dateKey, time: occ.time, room, original_cancelled_occurrence_id: occ.original_cancelled_occurrence_id },
    reason: String(body.reason || 'Approved makeup session').slice(0, 300),
    created_by: actor.email,
    approved_by: actor.email,
  });

  await logTimetableAuditAndEvent({
    action: 'MAKEUP_LECTURE_CREATED',
    domainEvent: DOMAIN_EVENTS.SCHEDULE_EXCEPTION_CREATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: occ._id.toString(),
    resourceType: 'scheduled_occurrence',
    details: { subject: occ.subject, date: dateKey, time: occ.time },
    targetEmails: [teacherEmail].filter(Boolean),
  });

  return { status: 201, body: { success: true, occurrence: serializeDoc(occ) } };
}

async function applyEmergencyOrHolidayClosure(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const startDate = toDateKey(body.start_date || body.date);
  const endDate = toDateKey(body.end_date || body.start_date || body.date);
  if (!startDate || !body.reason) {
    return { status: 400, body: { detail: 'start_date (or date) and reason are required.' } };
  }

  const filter = {
    college_id: ctx.collegeId,
    date: { $gte: startDate, $lte: endDate },
    status: { $in: ['published', 'scheduled', 'rescheduled'] },
    ...(body.campus_id && mongoose.Types.ObjectId.isValid(body.campus_id) ? { campus_id: body.campus_id } : {}),
  };
  const affected = await ScheduledOccurrence.find(filter).lean();

  if (body.preview) {
    return {
      status: 200,
      body: {
        success: true,
        preview: true,
        affected_count: affected.length,
        affected_occurrences: affected.slice(0, 50).map(serializeDoc),
      },
    };
  }

  const targetStatus = body.mode === 'holiday' ? 'holiday_skipped' : 'cancelled';
  const res = await ScheduledOccurrence.updateMany(filter, {
    $set: { status: targetStatus, cancellation_reason: String(body.reason).trim().slice(0, 300) },
    $inc: { version: 1 },
  });

  const exc = await ScheduleException.create({
    college_id: ctx.collegeId,
    exception_type: body.mode === 'holiday' ? 'holiday' : 'emergency_closure',
    effective_date: startDate,
    updated_snapshot: { start_date: startDate, end_date: endDate, affected_count: res.modifiedCount, status: targetStatus },
    reason: String(body.reason).trim().slice(0, 300),
    created_by: actor.email,
    approved_by: actor.email,
  });

  const targetEmails = [...new Set(affected.map((a) => a.teacher_email).filter(Boolean))];
  await logTimetableAuditAndEvent({
    action: body.mode === 'holiday' ? 'HOLIDAY_SCHEDULE_APPLIED' : 'EMERGENCY_SCHEDULE_CLOSURE',
    domainEvent: DOMAIN_EVENTS.SCHEDULE_EXCEPTION_CREATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: exc._id.toString(),
    resourceType: 'schedule_exception',
    details: { start_date: startDate, end_date: endDate, affected_count: res.modifiedCount },
    targetEmails,
  });

  return { status: 200, body: { success: true, modified_count: res.modifiedCount, exception: serializeDoc(exc) } };
}

async function applyBulkOccurrenceOperation(tenant, body, actor) {
  const { occurrence_ids = [], operation, payload = {} } = body || {};
  if (!Array.isArray(occurrence_ids) || occurrence_ids.length === 0) {
    return { status: 400, body: { detail: 'occurrence_ids array is required.' } };
  }
  const results = [];
  let succeeded = 0;
  let failed = 0;
  for (const id of occurrence_ids.slice(0, 100)) {
    let out;
    if (operation === 'cancel' || operation === 'restore') {
      out = await cancelOrRestoreOccurrence(tenant, id, operation, payload, actor);
    } else if (operation === 'reschedule') {
      out = await rescheduleOccurrence(tenant, id, payload, actor);
    } else {
      out = { status: 400, body: { detail: `Unsupported bulk operation "${operation}".` } };
    }
    if (out.status < 300) succeeded += 1;
    else failed += 1;
    results.push({ id, ok: out.status < 300, status: out.status, detail: out.body?.detail || 'ok' });
  }
  return { status: 200, body: { success: failed === 0, succeeded_count: succeeded, failed_count: failed, results } };
}

async function getClassroomUnavailableImpact(tenant, roomNumber) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const cleanRoom = String(roomNumber || '').trim().toUpperCase();
  const today = toDateKey(new Date());
  const affected = await ScheduledOccurrence.find({
    college_id: ctx.collegeId,
    room: cleanRoom,
    date: { $gte: today },
    status: { $in: ['published', 'scheduled', 'rescheduled'] },
  }).sort({ date: 1, start_time: 1 }).limit(100).lean();

  const altRooms = await Classroom.find({
    college_id: ctx.collegeId,
    room_number: { $ne: cleanRoom },
    availability: 'available',
  }).lean();

  return {
    status: 200,
    body: {
      success: true,
      room: cleanRoom,
      affected_future_count: affected.length,
      affected_occurrences: affected.map(serializeDoc),
      alternative_classrooms: altRooms.map(serializeDoc),
    },
  };
}

module.exports = {
  listExceptions,
  rescheduleOccurrence,
  cancelOrRestoreOccurrence,
  assignSubstituteToOccurrence,
  createMakeupOccurrence,
  applyEmergencyOrHolidayClosure,
  applyBulkOccurrenceOperation,
  getClassroomUnavailableImpact,
};
