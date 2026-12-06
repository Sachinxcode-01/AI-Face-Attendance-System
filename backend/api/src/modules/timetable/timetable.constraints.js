'use strict';

const mongoose = require('mongoose');
const SchedulingConstraint = require('../../models/SchedulingConstraint');
const TimetableVersion = require('../../models/TimetableVersion');
const RecurringScheduleRule = require('../../models/RecurringScheduleRule');
const ScheduledOccurrence = require('../../models/ScheduledOccurrence');
const Timetable = require('../../models/Timetable');
const Classroom = require('../../models/Classroom');
const Holiday = require('../../models/Holiday');
const AcademicTerm = require('../../models/AcademicTerm');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const SubjectOffering = require('../../models/SubjectOffering');
const FacultyAvailability = require('../../models/FacultyAvailability');
const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const User = require('../../models/User');
const { calculateFacultyWorkload } = require('../faculty/faculty.workload');
const {
  resolveCollegeContext,
  serializeDoc,
  normalizeDayName,
  toDateKey,
  parseRuleTime,
  intervalsOverlap,
  datesOverlap,
  expandPatternDates,
  logTimetableAuditAndEvent,
} = require('./timetable.helpers');

const DEFAULT_CONSTRAINT_PROFILE = Object.freeze({
  name: 'Institutional Standard Constraints',
  hard_rules: {
    enforce_faculty_overlap: true,
    enforce_room_overlap: true,
    enforce_section_overlap: true,
    enforce_faculty_availability: true,
    enforce_workload_limit: true,
    enforce_room_capacity: true,
    enforce_lab_facility: true,
    respect_holidays: true,
    respect_locked_schedules: true,
    transition_buffer_minutes: 0,
  },
  soft_weights: {
    minimise_student_gaps: 8,
    minimise_faculty_gaps: 7,
    distribute_across_week: 8,
    avoid_consecutive_lectures: 6,
    classroom_stability: 5,
    prefer_morning_labs: 6,
    max_consecutive_hours: 3,
  },
});

async function resolveConstraintProfile(collegeId, constraintId = null) {
  if (constraintId && mongoose.Types.ObjectId.isValid(constraintId)) {
    const doc = await SchedulingConstraint.findOne({ _id: constraintId, college_id: collegeId, status: 'active' }).lean();
    if (doc) return doc;
  }
  const def = await SchedulingConstraint.findOne({ college_id: collegeId, status: 'active' }).sort({ is_default: -1, created_at: -1 }).lean();
  return def || DEFAULT_CONSTRAINT_PROFILE;
}

async function listConstraintProfiles(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const rows = await SchedulingConstraint.find({ college_id: ctx.collegeId, status: 'active' }).sort({ is_default: -1, created_at: -1 }).lean();
  return { status: 200, body: { success: true, constraints: rows.map(serializeDoc), default_profile: DEFAULT_CONSTRAINT_PROFILE } };
}

async function upsertConstraintProfile(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!body.name || !String(body.name).trim()) return { status: 400, body: { detail: 'Constraint profile name is required.' } };

  const payload = {
    college_id: ctx.collegeId,
    campus_id: body.campus_id && mongoose.Types.ObjectId.isValid(body.campus_id) ? body.campus_id : null,
    department_id: body.department_id && mongoose.Types.ObjectId.isValid(body.department_id) ? body.department_id : null,
    name: String(body.name).trim(),
    is_default: Boolean(body.is_default),
    hard_rules: { ...DEFAULT_CONSTRAINT_PROFILE.hard_rules, ...(body.hard_rules || {}) },
    soft_weights: { ...DEFAULT_CONSTRAINT_PROFILE.soft_weights, ...(body.soft_weights || {}) },
    created_by: actor.email,
  };

  if (payload.is_default) {
    await SchedulingConstraint.updateMany({ college_id: ctx.collegeId, is_default: true }, { $set: { is_default: false } });
  }

  const doc = body.id && mongoose.Types.ObjectId.isValid(body.id)
    ? await SchedulingConstraint.findOneAndUpdate({ _id: body.id, college_id: ctx.collegeId }, { $set: payload }, { returnDocument: 'after' }).lean()
    : await SchedulingConstraint.create(payload);

  await logTimetableAuditAndEvent({
    action: 'SCHEDULING_CONSTRAINT_SAVED',
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: (doc._id || doc.id).toString(),
    resourceType: 'scheduling_constraint',
    details: { name: doc.name },
  });

  return { status: 200, body: { success: true, constraint: serializeDoc(doc) } };
}

/**
 * Authoritative single-rule conflict validation against version peers,
 * other published schedules sharing resources, FacultyAvailability, Classroom status/capacity,
 * AcademicTerm dates, and Student batch overlap.
 */
async function validateProposedRule(tenant, proposed, { versionId = null, excludeRuleId = null, constraintId = null } = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { ok: false, conflicts: [{ severity: 'high', category: 'tenant', detail: 'Institution tenant required.' }] };

  const profile = await resolveConstraintProfile(ctx.collegeId, constraintId);
  const hard = profile.hard_rules || DEFAULT_CONSTRAINT_PROFILE.hard_rules;
  const buffer = Number(hard.transition_buffer_minutes || 0);
  const conflicts = [];

  const days = (Array.isArray(proposed.days_of_week) ? proposed.days_of_week : [proposed.day])
    .map(normalizeDayName)
    .filter(Boolean);
  const pTime = parseRuleTime(proposed.start_time, proposed.end_time, proposed.time);
  const userId = String(proposed.user_id || '').trim().toUpperCase();
  const batchGroup = String(proposed.batch_group || '').trim();
  const teacherEmail = String(proposed.teacher_email || '').trim().toLowerCase();
  const roomNum = String(proposed.room || '').trim().toUpperCase();

  if (proposed.effective_start_date && proposed.effective_end_date && new Date(proposed.effective_end_date) < new Date(proposed.effective_start_date)) {
    conflicts.push({ severity: 'high', category: 'invalid_dates', detail: 'Effective end date precedes start date.' });
  }

  // Academic Term check
  if (proposed.term_id && mongoose.Types.ObjectId.isValid(proposed.term_id)) {
    const term = await AcademicTerm.findOne({ _id: proposed.term_id, college_id: ctx.collegeId }).lean();
    if (!term || term.status === 'closed' || term.status === 'archived') {
      conflicts.push({ severity: 'high', category: 'invalid_term', detail: 'Selected academic term is closed, archived, or missing.' });
    } else if (proposed.effective_start_date && new Date(proposed.effective_start_date) < new Date(term.start_date)) {
      conflicts.push({ severity: 'medium', category: 'outside_term', detail: `Rule start date precedes term "${term.name}" start.` });
    }
  }

  // Classroom availability, capacity & lab check
  if (roomNum) {
    const roomDoc = await Classroom.findOne({ college_id: ctx.collegeId, room_number: roomNum }).lean();
    if (roomDoc) {
      if (roomDoc.availability !== 'available') {
        conflicts.push({ severity: 'high', category: 'classroom_unavailable', detail: `Classroom "${roomDoc.name}" (${roomNum}) is currently ${roomDoc.availability}.` });
      }
      if (hard.enforce_lab_facility && ['lab', 'practical'].includes(proposed.session_type) && roomDoc.category !== 'laboratory') {
        conflicts.push({ severity: 'high', category: 'incompatible_facility', detail: `${proposed.session_type} session requires a laboratory; "${roomNum}" is ${roomDoc.category}.` });
      }
      if (hard.enforce_room_capacity && proposed.section_id && mongoose.Types.ObjectId.isValid(proposed.section_id)) {
        const enrolledCount = await AcademicEnrolment.countDocuments({ college_id: ctx.collegeId, section_id: proposed.section_id, status: 'active' });
        if (enrolledCount > roomDoc.capacity) {
          conflicts.push({ severity: 'high', category: 'capacity_exceeded', detail: `Section enrolment (${enrolledCount}) exceeds classroom "${roomNum}" capacity (${roomDoc.capacity}).` });
        }
      }
    }
  }

  // Faculty existence, tenant & availability check
  if (teacherEmail) {
    const fac = await User.findOne({ email: teacherEmail, role: { $in: ['teacher', 'hod', 'principal', 'admin'] } }, '_id college_id account_status').lean();
    if (!fac || (fac.account_status && fac.account_status !== 'active')) {
      conflicts.push({ severity: 'high', category: 'invalid_faculty', detail: `Assigned faculty "${teacherEmail}" is not active.` });
    } else if (fac.college_id && String(fac.college_id) !== ctx.collegeIdStr) {
      conflicts.push({ severity: 'high', category: 'cross_tenant_faculty', detail: `Faculty "${teacherEmail}" belongs to another institution.` });
    } else {
      if (hard.enforce_workload_limit) {
        const wlRes = await calculateFacultyWorkload(tenant, fac._id.toString()).catch(() => null);
        if (wlRes?.status === 200) {
          const addedHours = (days.length * (pTime.durationMinutes || 60)) / 60;
          if (wlRes.body.workload.total_committed_hours + addedHours > wlRes.body.policy.max_weekly_hours) {
            conflicts.push({
              severity: 'high',
              category: 'workload_violation',
              detail: `Scheduling "${proposed.subject}" adds ${addedHours.toFixed(1)}h, pushing ${teacherEmail} (${wlRes.body.workload.total_committed_hours}h) over policy maximum (${wlRes.body.policy.max_weekly_hours}h).`,
            });
          }
        }
      }
      if (hard.enforce_faculty_availability) {
        const avail = await FacultyAvailability.findOne({ college_id: ctx.collegeId, faculty_user_id: fac._id }).lean();
        if (avail) {
          for (const d of days) {
            const dShort = d.slice(0, 3).toLowerCase();
            if ((avail.working_days || []).length > 0 && !avail.working_days.some((wd) => String(wd).slice(0, 3).toLowerCase() === dShort)) {
              conflicts.push({ severity: 'high', category: 'faculty_unavailable', detail: `Faculty ${teacherEmail} is unavailable on ${d}.` });
            }
            for (const unav of avail.unavailable_slots || []) {
              if (String(unav.day).slice(0, 3).toLowerCase() === dShort) {
                const uR = parseRuleTime(unav.start_time, unav.end_time);
                if (intervalsOverlap(pTime.startMinutes, pTime.endMinutes, uR.startMinutes, uR.endMinutes)) {
                  conflicts.push({ severity: 'high', category: 'faculty_unavailable', detail: `Requested ${proposed.start_time}-${proposed.end_time} overlaps ${teacherEmail}'s blocked window ${unav.start_time}-${unav.end_time} on ${d}.` });
                }
              }
            }
          }
        }
      }
    }
  }

  // Peer rule checks: rules in the SAME version + rules in OTHER published active versions sharing faculty/classroom/section
  const publishedVersions = await TimetableVersion.find(
    { college_id: ctx.collegeId, status: 'published', ...(versionId ? { _id: { $ne: versionId } } : {}) },
    '_id'
  ).lean();
  const checkVersionIds = [
    ...(versionId ? [versionId] : []),
    ...publishedVersions.map((v) => v._id),
  ];

  if (checkVersionIds.length > 0) {
    const peerRules = await RecurringScheduleRule.find({
      college_id: ctx.collegeId,
      timetable_version_id: { $in: checkVersionIds },
      status: { $in: ['draft', 'active'] },
      ...(excludeRuleId && mongoose.Types.ObjectId.isValid(excludeRuleId) ? { _id: { $ne: excludeRuleId } } : {}),
    }).lean();

    for (const r of peerRules) {
      if (!datesOverlap(proposed.effective_start_date, proposed.effective_end_date, r.effective_start_date, r.effective_end_date)) continue;
      const rDays = (r.days_of_week || []).map(normalizeDayName).filter(Boolean);
      const commonDays = days.filter((d) => rDays.includes(d));
      if (commonDays.length === 0) continue;
      const rTime = parseRuleTime(r.start_time, r.end_time);
      if (!intervalsOverlap(pTime.startMinutes, pTime.endMinutes, rTime.startMinutes, rTime.endMinutes, buffer)) continue;

      if (hard.enforce_faculty_overlap && teacherEmail && r.teacher_email === teacherEmail) {
        conflicts.push({
          severity: 'high',
          category: 'faculty_conflict',
          conflicting_rule_id: r._id.toString(),
          detail: `Faculty ${teacherEmail} is already teaching "${r.subject}" (${r.user_id}) on ${commonDays.join(', ')} ${r.start_time}-${r.end_time}.`,
        });
      }
      if (hard.enforce_room_overlap && roomNum && r.room === roomNum) {
        conflicts.push({
          severity: 'high',
          category: 'classroom_conflict',
          conflicting_rule_id: r._id.toString(),
          detail: `Classroom ${roomNum} is already booked for "${r.subject}" (${r.user_id}) on ${commonDays.join(', ')} ${r.start_time}-${r.end_time}.`,
        });
      }
      if (hard.enforce_section_overlap && userId && r.user_id === userId) {
        const bothSplitBatches = batchGroup && r.batch_group && batchGroup !== r.batch_group;
        if (!bothSplitBatches) {
          conflicts.push({
            severity: 'high',
            category: 'section_conflict',
            conflicting_rule_id: r._id.toString(),
            detail: `Section/Group ${userId}${batchGroup ? ` (${batchGroup})` : ''} already has "${r.subject}" on ${commonDays.join(', ')} ${r.start_time}-${r.end_time}.`,
          });
        }
      }
    }
  }

  return {
    ok: conflicts.filter((c) => c.severity === 'high').length === 0,
    conflicts,
  };
}

async function detectVersionConflicts(tenant, versionId = null, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const ruleFilter = { college_id: ctx.collegeId, status: { $in: ['draft', 'active'] } };
  if (versionId && mongoose.Types.ObjectId.isValid(versionId)) {
    ruleFilter.timetable_version_id = versionId;
  } else {
    const activeVers = await TimetableVersion.find({ college_id: ctx.collegeId, status: { $in: ['draft', 'validated', 'pending_approval', 'approved', 'published'] } }, '_id').lean();
    ruleFilter.timetable_version_id = { $in: activeVers.map((v) => v._id) };
  }

  const [rules, holidays, unavailRooms, avails, activeFaculty] = await Promise.all([
    RecurringScheduleRule.find(ruleFilter).lean(),
    Holiday.find({ $or: [{ college_id: ctx.collegeIdStr }, { college_id: null }], status: { $ne: 'archived' } }).lean(),
    Classroom.find({ college_id: ctx.collegeId, availability: { $ne: 'available' } }, 'room_number name availability').lean(),
    FacultyAvailability.find({ college_id: ctx.collegeId }).lean(),
    User.find({ college_id: ctx.collegeIdStr, role: { $in: ['teacher', 'hod', 'principal', 'admin'] }, account_status: 'active' }, '_id email').lean(),
  ]);

  const conflicts = [];
  const roomUnavailMap = new Map(unavailRooms.map((r) => [r.room_number.toUpperCase(), r]));
  const facEmailToId = new Map(activeFaculty.map((u) => [u.email.toLowerCase(), u._id.toString()]));
  const availMap = new Map(avails.map((a) => [a.faculty_user_id.toString(), a]));
  const holidaySet = new Set(holidays.map((h) => toDateKey(h.date)).filter(Boolean));

  // Pairwise interval overlap detection
  for (let i = 0; i < rules.length; i++) {
    const a = rules[i];
    const aDays = (a.days_of_week || []).map(normalizeDayName).filter(Boolean);
    const aTime = parseRuleTime(a.start_time, a.end_time);

    if (a.room && roomUnavailMap.has(a.room.toUpperCase())) {
      const rm = roomUnavailMap.get(a.room.toUpperCase());
      conflicts.push({
        id: `room_maint_${a._id}`,
        severity: 'high',
        category: 'classroom_unavailable',
        rule_id: a._id.toString(),
        detail: `Rule "${a.subject}" references ${rm.availability} classroom ${a.room}.`,
      });
    }

    if (a.teacher_email) {
      const fid = facEmailToId.get(a.teacher_email.toLowerCase());
      if (!fid) {
        conflicts.push({
          id: `fac_inactive_${a._id}`,
          severity: 'high',
          category: 'faculty_inactive',
          rule_id: a._id.toString(),
          detail: `Assigned teacher ${a.teacher_email} for "${a.subject}" is not active.`,
        });
      } else {
        const av = availMap.get(fid);
        if (av) {
          for (const d of aDays) {
            if ((av.working_days || []).length && !av.working_days.some((w) => String(w).slice(0, 3).toLowerCase() === d.slice(0, 3).toLowerCase())) {
              conflicts.push({
                id: `fac_av_day_${a._id}_${d}`,
                severity: 'medium',
                category: 'faculty_availability',
                rule_id: a._id.toString(),
                detail: `${a.teacher_email} scheduled on ${d} outside working days.`,
              });
            }
          }
        }
      }
    }

    // Single-date holiday warning
    if (a.pattern === 'single_date' && a.effective_start_date && holidaySet.has(toDateKey(a.effective_start_date))) {
      conflicts.push({
        id: `hol_single_${a._id}`,
        severity: 'high',
        category: 'holiday_conflict',
        rule_id: a._id.toString(),
        detail: `Single-date lecture "${a.subject}" falls on institutional holiday ${toDateKey(a.effective_start_date)}.`,
      });
    }

    for (let j = i + 1; j < rules.length; j++) {
      const b = rules[j];
      if (!datesOverlap(a.effective_start_date, a.effective_end_date, b.effective_start_date, b.effective_end_date)) continue;
      const bDays = (b.days_of_week || []).map(normalizeDayName).filter(Boolean);
      const sharedDays = aDays.filter((d) => bDays.includes(d));
      if (sharedDays.length === 0) continue;
      const bTime = parseRuleTime(b.start_time, b.end_time);
      if (!intervalsOverlap(aTime.startMinutes, aTime.endMinutes, bTime.startMinutes, bTime.endMinutes)) continue;

      if (a.teacher_email && b.teacher_email && a.teacher_email === b.teacher_email) {
        conflicts.push({
          id: `fac_${a._id}_${b._id}`,
          severity: 'high',
          category: 'faculty_conflict',
          rule_id: a._id.toString(),
          conflicting_rule_id: b._id.toString(),
          detail: `Teacher ${a.teacher_email} double-booked on ${sharedDays.join(', ')}: "${a.subject}" (${a.start_time}-${a.end_time}) & "${b.subject}" (${b.start_time}-${b.end_time}).`,
        });
      }
      if (a.room && b.room && a.room === b.room) {
        conflicts.push({
          id: `room_${a._id}_${b._id}`,
          severity: 'high',
          category: 'classroom_conflict',
          rule_id: a._id.toString(),
          conflicting_rule_id: b._id.toString(),
          detail: `Room ${a.room} double-booked on ${sharedDays.join(', ')}: "${a.subject}" (${a.start_time}-${a.end_time}) & "${b.subject}" (${b.start_time}-${b.end_time}).`,
        });
      }
      if (a.user_id && b.user_id && a.user_id === b.user_id && a.timetable_version_id.toString() === b.timetable_version_id.toString()) {
        const differentBatches = a.batch_group && b.batch_group && a.batch_group !== b.batch_group;
        if (!differentBatches) {
          conflicts.push({
            id: `sec_${a._id}_${b._id}`,
            severity: 'high',
            category: 'section_conflict',
            rule_id: a._id.toString(),
            conflicting_rule_id: b._id.toString(),
            detail: `Section ${a.user_id} overlap on ${sharedDays.join(', ')}: "${a.subject}" (${a.start_time}-${a.end_time}) & "${b.subject}" (${b.start_time}-${b.end_time}).`,
          });
        }
      }
    }
  }

  let filtered = conflicts;
  if (query.category && query.category !== 'all') filtered = filtered.filter((c) => c.category === query.category);
  if (query.severity && query.severity !== 'all') filtered = filtered.filter((c) => c.severity === query.severity);

  return {
    status: 200,
    body: {
      success: true,
      hard_violations: filtered.filter((c) => c.severity === 'high').length,
      total_conflicts: filtered.length,
      conflicts: filtered.slice(0, 200),
    },
  };
}

/**
 * Computes genuine quality & coverage metrics from actual rules + offerings.
 */
async function evaluateVersionQuality(tenant, versionId) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { hard_violations: 0, coverage_pct: 0, preference_score: 0, unassigned_count: 0 };

  const ver = await TimetableVersion.findById(versionId).lean();
  if (!ver) return { hard_violations: 0, coverage_pct: 0, preference_score: 0, unassigned_count: 0 };

  const [rules, conflictRes, offCount] = await Promise.all([
    RecurringScheduleRule.find({ college_id: ctx.collegeId, timetable_version_id: versionId, status: { $in: ['draft', 'active'] } }).lean(),
    detectVersionConflicts(tenant, versionId),
    SubjectOffering.countDocuments({
      college_id: ctx.collegeId,
      status: 'active',
      ...(ver.section_id ? { section_id: ver.section_id } : {}),
      ...(ver.term_id ? { term_id: ver.term_id } : {}),
    }),
  ]);

  const scheduledOfferingIds = new Set(rules.map((r) => r.subject_offering_id?.toString()).filter(Boolean));
  const coveragePct = offCount > 0
    ? Math.min(100, Math.round((scheduledOfferingIds.size / offCount) * 100))
    : (rules.length > 0 ? 100 : 0);

  // Measure student gap penalty across section days
  const bySectionDay = new Map();
  for (const r of rules) {
    const t = parseRuleTime(r.start_time, r.end_time);
    for (const d of r.days_of_week || []) {
      const k = `${r.user_id}_${d}`;
      if (!bySectionDay.has(k)) bySectionDay.set(k, []);
      bySectionDay.get(k).push(t);
    }
  }
  let gapCount = 0;
  for (const list of bySectionDay.values()) {
    list.sort((a, b) => a.startMinutes - b.startMinutes);
    for (let i = 1; i < list.length; i++) {
      const diff = list[i].startMinutes - list[i - 1].endMinutes;
      if (diff > 60) gapCount += Math.floor((diff - 30) / 60);
    }
  }

  const hardViolations = conflictRes.body.hard_violations || 0;
  const preferenceScore = Math.max(0, Math.min(100, Math.round(100 - (gapCount * 4) - (hardViolations * 15))));

  return {
    hard_violations: hardViolations,
    total_conflicts: conflictRes.body.total_conflicts || 0,
    scheduled_rules: rules.length,
    coverage_pct: coveragePct,
    student_gaps: gapCount,
    preference_score: preferenceScore,
    unassigned_offerings_estimated: Math.max(0, offCount - scheduledOfferingIds.size),
    publication_eligible: hardViolations === 0 && rules.length > 0,
  };
}

async function findAvailableResources(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const day = normalizeDayName(query.day) || 'Monday';
  const reqT = parseRuleTime(query.start_time || '09:00', query.end_time || '10:00');
  const minCap = Number(query.min_capacity || 0);
  const category = query.category && query.category !== 'all' ? String(query.category) : null;

  const [rooms, busyRules, teachers, avails] = await Promise.all([
    Classroom.find({ college_id: ctx.collegeId, availability: 'available', ...(category ? { category } : {}) }).lean(),
    RecurringScheduleRule.find({ college_id: ctx.collegeId, status: { $in: ['draft', 'active'] }, days_of_week: day }).lean(),
    User.find({ college_id: ctx.collegeIdStr, role: { $in: ['teacher', 'hod'] }, account_status: 'active' }, '_id full_name email department').lean(),
    FacultyAvailability.find({ college_id: ctx.collegeId }).lean(),
  ]);

  const busyRooms = new Set();
  const busyTeachers = new Set();
  for (const r of busyRules) {
    const rT = parseRuleTime(r.start_time, r.end_time);
    if (intervalsOverlap(reqT.startMinutes, reqT.endMinutes, rT.startMinutes, rT.endMinutes)) {
      if (r.room) busyRooms.add(r.room.toUpperCase());
      if (r.teacher_email) busyTeachers.add(r.teacher_email.toLowerCase());
    }
  }

  const avMap = new Map(avails.map((a) => [a.faculty_user_id.toString(), a]));
  const availableRooms = rooms
    .filter((rm) => rm.capacity >= minCap && !busyRooms.has(rm.room_number.toUpperCase()))
    .map(serializeDoc);

  const availableFaculty = [];
  for (const f of teachers) {
    const email = f.email.toLowerCase();
    if (busyTeachers.has(email)) continue;
    const av = avMap.get(f._id.toString());
    let blocked = false;
    if (av) {
      const dShort = day.slice(0, 3).toLowerCase();
      if ((av.working_days || []).length && !av.working_days.some((w) => String(w).slice(0, 3).toLowerCase() === dShort)) blocked = true;
      for (const un of av.unavailable_slots || []) {
        if (String(un.day).slice(0, 3).toLowerCase() === dShort) {
          const uT = parseRuleTime(un.start_time, un.end_time);
          if (intervalsOverlap(reqT.startMinutes, reqT.endMinutes, uT.startMinutes, uT.endMinutes)) blocked = true;
        }
      }
    }
    if (!blocked) {
      availableFaculty.push({
        id: f._id.toString(),
        full_name: f.full_name,
        email,
        department: f.department || '',
      });
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      day,
      time: `${query.start_time || '09:00'}-${query.end_time || '10:00'}`,
      available_classrooms: availableRooms,
      available_faculty: availableFaculty,
    },
  };
}

module.exports = {
  DEFAULT_CONSTRAINT_PROFILE,
  resolveConstraintProfile,
  listConstraintProfiles,
  upsertConstraintProfile,
  validateProposedRule,
  detectVersionConflicts,
  evaluateVersionQuality,
  findAvailableResources,
};
