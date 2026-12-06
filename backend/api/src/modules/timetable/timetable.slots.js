'use strict';

const mongoose = require('mongoose');
const TimeSlot = require('../../models/TimeSlot');
const { validateRelationshipRefs } = require('../academics/academics.relationships');
const {
  resolveCollegeContext,
  serializeDoc,
  normalizeDayName,
  parseTimeSlotRange,
  intervalsOverlap,
  logTimetableAuditAndEvent,
} = require('./timetable.helpers');

const NON_TEACHING_CATEGORIES = new Set(['break', 'lunch', 'non_teaching']);

async function listTimeSlots(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const filter = { college_id: ctx.collegeId };
  if (query.campus_id && mongoose.Types.ObjectId.isValid(query.campus_id)) filter.campus_id = query.campus_id;
  if (query.category && query.category !== 'all') filter.category = String(query.category);
  if (query.status && query.status !== 'all') filter.status = String(query.status);
  else filter.status = { $ne: 'archived' };

  const slots = await TimeSlot.find(filter).sort({ display_order: 1, start_minutes: 1 }).lean();
  return { status: 200, body: { success: true, slots: slots.map(serializeDoc) } };
}

async function createTimeSlot(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!body.name || !body.start_time || !body.end_time) {
    return { status: 400, body: { detail: 'name, start_time, and end_time are required.' } };
  }

  const parsed = parseTimeSlotRange(`${body.start_time}-${body.end_time}`);
  if (parsed.startMinutes === null || parsed.endMinutes === null || parsed.endMinutes <= parsed.startMinutes) {
    return { status: 400, body: { detail: 'Invalid start_time / end_time ordering.' } };
  }

  const refCheck = await validateRelationshipRefs(tenant, {
    campus_id: body.campus_id,
    department_id: body.department_id,
    programme_id: body.programme_id,
  });
  if (!refCheck.ok) return { status: refCheck.status, body: { detail: refCheck.detail } };

  const category = String(body.category || 'lecture').toLowerCase();
  const days = Array.isArray(body.applicable_days) && body.applicable_days.length
    ? body.applicable_days.map(normalizeDayName).filter(Boolean)
    : ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const status = ['draft', 'active', 'inactive'].includes(body.status) ? body.status : 'active';
  if (status === 'active') {
    const existing = await TimeSlot.find({
      college_id: ctx.collegeId,
      campus_id: body.campus_id || null,
      department_id: body.department_id || null,
      status: 'active',
    }).lean();
    for (const s of existing) {
      const sharesDay = (s.applicable_days || []).some((d) => days.includes(d));
      if (sharesDay && intervalsOverlap(parsed.startMinutes, parsed.endMinutes, s.start_minutes, s.end_minutes)) {
        const incompatible = NON_TEACHING_CATEGORIES.has(s.category) !== NON_TEACHING_CATEGORIES.has(category)
          || s.category === category;
        if (incompatible && !body.allow_parallel_categories) {
          return {
            status: 409,
            body: { detail: `Time slot overlaps existing active "${s.name}" (${s.start_time}-${s.end_time}).` },
          };
        }
      }
    }
  }

  const created = await TimeSlot.create({
    college_id: ctx.collegeId,
    campus_id: body.campus_id || null,
    department_id: body.department_id || null,
    programme_id: body.programme_id || null,
    name: String(body.name).trim(),
    code: String(body.code || '').trim().toUpperCase(),
    start_time: String(body.start_time).trim(),
    end_time: String(body.end_time).trim(),
    start_minutes: parsed.startMinutes,
    end_minutes: parsed.endMinutes,
    duration_minutes: parsed.durationMinutes,
    category,
    applicable_days: days,
    is_teaching: !NON_TEACHING_CATEGORIES.has(category),
    display_order: Number(body.display_order || 1),
    status,
    created_by: actor.email,
  });

  await logTimetableAuditAndEvent({
    action: 'TIME_SLOT_CREATED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: created._id.toString(),
    resourceType: 'time_slot',
    details: { name: created.name, start_time: created.start_time, end_time: created.end_time },
  });

  return { status: 201, body: { success: true, slot: serializeDoc(created) } };
}

async function updateTimeSlot(tenant, id, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid slot ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const slot = await TimeSlot.findById(id);
  if (!slot) return { status: 404, body: { detail: 'Time slot not found.' } };
  if (!tenant.isSuperAdmin && slot.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden.' } };
  }

  const nextStart = body.start_time ? String(body.start_time).trim() : slot.start_time;
  const nextEnd = body.end_time ? String(body.end_time).trim() : slot.end_time;
  const parsed = parseTimeSlotRange(`${nextStart}-${nextEnd}`);
  if (parsed.startMinutes === null || parsed.endMinutes === null || parsed.endMinutes <= parsed.startMinutes) {
    return { status: 400, body: { detail: 'Invalid time range.' } };
  }

  if (body.name) slot.name = String(body.name).trim();
  if (body.code !== undefined) slot.code = String(body.code || '').trim().toUpperCase();
  slot.start_time = nextStart;
  slot.end_time = nextEnd;
  slot.start_minutes = parsed.startMinutes;
  slot.end_minutes = parsed.endMinutes;
  slot.duration_minutes = parsed.durationMinutes;
  if (body.category) {
    slot.category = String(body.category).toLowerCase();
    slot.is_teaching = !NON_TEACHING_CATEGORIES.has(slot.category);
  }
  if (Array.isArray(body.applicable_days)) {
    slot.applicable_days = body.applicable_days.map(normalizeDayName).filter(Boolean);
  }
  if (body.display_order !== undefined) slot.display_order = Number(body.display_order) || slot.display_order;
  slot.version = (slot.version || 1) + 1;
  await slot.save();

  await logTimetableAuditAndEvent({
    action: 'TIME_SLOT_UPDATED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: id,
    resourceType: 'time_slot',
    details: { name: slot.name },
  });

  return { status: 200, body: { success: true, slot: serializeDoc(slot) } };
}

async function transitionTimeSlot(tenant, id, action, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid slot ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const slot = await TimeSlot.findById(id);
  if (!slot) return { status: 404, body: { detail: 'Time slot not found.' } };
  if (!tenant.isSuperAdmin && slot.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden.' } };
  }

  if (action === 'duplicate') {
    const dup = await TimeSlot.create({
      college_id: slot.college_id,
      campus_id: slot.campus_id,
      department_id: slot.department_id,
      programme_id: slot.programme_id,
      name: `${slot.name} (Copy)`,
      code: slot.code ? `${slot.code}_COPY` : '',
      start_time: slot.start_time,
      end_time: slot.end_time,
      start_minutes: slot.start_minutes,
      end_minutes: slot.end_minutes,
      duration_minutes: slot.duration_minutes,
      category: slot.category,
      applicable_days: slot.applicable_days,
      is_teaching: slot.is_teaching,
      display_order: (slot.display_order || 1) + 1,
      status: 'draft',
      created_by: actor.email,
    });
    return { status: 201, body: { success: true, slot: serializeDoc(dup) } };
  }

  const nextStatus = action === 'activate' ? 'active' : action === 'deactivate' ? 'inactive' : action === 'archive' ? 'archived' : null;
  if (!nextStatus) return { status: 400, body: { detail: `Unsupported time-slot action "${action}".` } };

  slot.status = nextStatus;
  slot.version = (slot.version || 1) + 1;
  await slot.save();

  return { status: 200, body: { success: true, slot: serializeDoc(slot) } };
}

async function deleteTimeSlot(tenant, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid slot ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const slot = await TimeSlot.findById(id).lean();
  if (!slot) return { status: 404, body: { detail: 'Time slot not found.' } };
  if (!tenant.isSuperAdmin && slot.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden.' } };
  }
  if (slot.status !== 'draft') {
    return { status: 409, body: { detail: 'Only draft time slots can be deleted. Deactivate or archive instead.' } };
  }
  await TimeSlot.deleteOne({ _id: id });
  return { status: 200, body: { success: true } };
}

module.exports = {
  listTimeSlots,
  createTimeSlot,
  updateTimeSlot,
  transitionTimeSlot,
  deleteTimeSlot,
};
