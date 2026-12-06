'use strict';

const mongoose = require('mongoose');
const College = require('../../models/College');
const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const FacultySubstitution = require('../../models/FacultySubstitution');
const { parseTimeSlotRange } = require('./faculty.helpers');

function getDateAndMinutesInTz(now, timeZone) {
  const tz = timeZone || process.env.TZ || 'UTC';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      minutes: Number(map.hour) * 60 + Number(map.minute),
    };
  } catch {
    return {
      dateStr: now.toISOString().slice(0, 10),
      minutes: now.getUTCHours() * 60 + now.getUTCMinutes(),
    };
  }
}

/**
 * Authoritative runtime faculty teaching authority checker invoked before
 * session creation and attendance modifications. Enforces active unexpired
 * assignments and active substitute approvals, while keeping graceful legacy
 * fallback only when no authoritative assignment records exist for a fixture.
 */
async function evaluateFacultySessionAuthority({ teacherUser, subject, section, now: nowInput, timeZone: tzInput }) {
  if (!teacherUser) return { allowed: false, status: 404, detail: 'Faculty account not found.' };
  if ((teacherUser.account_status || 'active') !== 'active') {
    return { allowed: false, status: 403, detail: `Faculty account status "${teacherUser.account_status}" cannot initiate sessions.` };
  }

  const role = String(teacherUser.role || '').toLowerCase();
  if (['admin', 'super_admin', 'principal'].includes(role)) {
    return { allowed: true, privileged: true };
  }

  const teacherId = teacherUser._id;
  const now = nowInput ? new Date(nowInput) : new Date();

  let collegeTz = tzInput || null;
  if (!collegeTz && teacherUser.college_id) {
    const collegeDoc = mongoose.Types.ObjectId.isValid(teacherUser.college_id)
      ? await College.findById(teacherUser.college_id, 'attendance_policy.timezone').lean().catch(() => null)
      : await College.findOne({ code: String(teacherUser.college_id).toUpperCase() }, 'attendance_policy.timezone').lean().catch(() => null);
    collegeTz = collegeDoc?.attendance_policy?.timezone || null;
  }
  const { dateStr: todayStr, minutes: nowMinutes } = getDateAndMinutesInTz(now, collegeTz);

  const [allAssigns, allSubs] = await Promise.all([
    FacultyTeachingAssignment.find({ faculty_user_id: teacherId }).lean(),
    FacultySubstitution.find({ substitute_faculty_id: teacherId }).lean(),
  ]);

  if (allAssigns.length === 0 && allSubs.length === 0) {
    // Graceful compatibility for pre-existing fixtures without explicit assignments
    return { allowed: true, legacyFallback: true };
  }

  const targetSub = String(subject || '').trim().toLowerCase();
  const targetSec = String(section || '').trim().toLowerCase();

  const matchingActiveAssignment = allAssigns.find((a) => {
    if (a.status !== 'active') return false;
    if (['class_coordinator', 'assistant_coordinator', 'academic_coordinator'].includes(a.responsibility)) return false; // Coordinator role alone is not teaching permission
    if (a.effective_start_date && new Date(a.effective_start_date) > now) return false;
    if (a.effective_end_date && new Date(a.effective_end_date) < now) return false;
    if (targetSub && a.subject_name && a.subject_name.trim().toLowerCase() !== targetSub) return false;
    if (a.section_name && a.section_name.trim()) {
      if (!targetSec || a.section_name.trim().toLowerCase() !== targetSec) return false;
    }
    return true;
  });

  if (matchingActiveAssignment) {
    return { allowed: true, source: 'teaching_assignment', responsibility: matchingActiveAssignment.responsibility, assignment: matchingActiveAssignment };
  }

  // Check valid non-expired substitute approval for today and within the approved time slot
  const matchingActiveSub = allSubs.find((s) => {
    if (!['approved', 'scheduled', 'active'].includes(s.status)) return false;
    if (new Date(s.substitute_date).toISOString().slice(0, 10) !== todayStr) return false;
    const slotRange = parseTimeSlotRange(`${s.start_time || ''}-${s.end_time || ''}`);
    if (slotRange.startMinutes == null || slotRange.endMinutes == null) return false;
    if (nowMinutes < slotRange.startMinutes || nowMinutes >= slotRange.endMinutes) return false;
    if (targetSub && s.subject_name && s.subject_name.trim().toLowerCase() !== targetSub) return false;
    if (targetSec && s.section_name && s.section_name.trim().toLowerCase() !== targetSec) return false;
    return true;
  });

  if (matchingActiveSub) {
    return { allowed: true, source: 'substitute', responsibility: 'substitute', substitution: matchingActiveSub };
  }

  return {
    allowed: false,
    status: 403,
    detail: `Access denied: you do not hold an active, unexpired teaching assignment or approved substitution for "${subject || 'this class'}".`,
  };
}

module.exports = {
  evaluateFacultySessionAuthority,
};
