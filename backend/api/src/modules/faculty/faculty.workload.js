'use strict';

const mongoose = require('mongoose');
const User = require('../../models/User');
const Timetable = require('../../models/Timetable');
const Session = require('../../models/Session');
const SubjectOffering = require('../../models/SubjectOffering');
const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const FacultySubjectEligibility = require('../../models/FacultySubjectEligibility');
const FacultyDepartmentAssignment = require('../../models/FacultyDepartmentAssignment');
const FacultyAvailability = require('../../models/FacultyAvailability');
const FacultyWorkloadPolicy = require('../../models/FacultyWorkloadPolicy');
const FacultySubstitution = require('../../models/FacultySubstitution');
const {
  resolveCollegeContext,
  assertFacultyInTenant,
  serializeDoc,
  parseTimeSlotRange,
  timeRangesOverlap,
  logFacultyAuditAndEvent,
} = require('./faculty.helpers');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');

const DEFAULT_WORKLOAD_POLICY = Object.freeze({
  standard_weekly_hours: 16,
  max_weekly_hours: 22,
  min_weekly_hours: 4,
  daily_limit_hours: 6,
  max_consecutive_hours: 3,
  theory_weight: 1.0,
  practical_weight: 1.0,
  admin_responsibility_hours: 2,
  substitute_counts_toward_limit: true,
});

async function resolveApplicablePolicy(collegeId, departmentId = null, facultyCategory = 'regular') {
  const now = new Date();
  const policies = await FacultyWorkloadPolicy.find({
    college_id: collegeId,
    status: 'published',
    $or: [{ effective_date: null }, { effective_date: { $lte: now } }],
  }).sort({ published_at: -1, created_at: -1 }).lean();

  const cat = facultyCategory || 'regular';
  const applicable = policies.filter((p) => !p.faculty_category || p.faculty_category === 'all' || p.faculty_category === cat);
  const deptPolicies = departmentId
    ? applicable.filter((p) => p.department_id && p.department_id.toString() === String(departmentId))
    : [];
  const globalPolicies = applicable.filter((p) => !p.department_id);
  const deptMatch = deptPolicies.find((p) => p.faculty_category === cat) || deptPolicies[0] || null;
  const globalMatch = globalPolicies.find((p) => p.faculty_category === cat) || globalPolicies[0] || null;
  const chosen = deptMatch || globalMatch || DEFAULT_WORKLOAD_POLICY;
  return { ...DEFAULT_WORKLOAD_POLICY, ...chosen, policy_id: chosen._id ? chosen._id.toString() : null };
}

/**
 * Deterministic faculty workload calculation separating assigned, scheduled,
 * conducted, cancelled, substitute, and administrative hours.
 */
async function calculateFacultyWorkload(tenant, facultyIdentifier) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const facCheck = await assertFacultyInTenant(tenant, facultyIdentifier);
  if (!facCheck.ok) return { status: facCheck.status, body: { detail: facCheck.detail } };
  const faculty = facCheck.faculty;
  const email = faculty.email.toLowerCase();
  const now = new Date();

  const [assignments, timetableSlots, sessions, subs, deptAssigns] = await Promise.all([
    FacultyTeachingAssignment.find({
      college_id: ctx.collegeId,
      faculty_user_id: faculty._id,
      status: 'active',
      effective_start_date: { $lte: now },
      $or: [{ effective_end_date: null }, { effective_end_date: { $gte: now } }],
    }).lean(),
    Timetable.find({
      college_id: ctx.collegeIdStr,
      teacher_email: email,
      status: { $in: ['draft', 'published'] },
    }).lean(),
    Session.find({
      college_id: ctx.collegeIdStr,
      teacher_id: email,
    }).lean(),
    FacultySubstitution.find({
      college_id: ctx.collegeId,
      substitute_faculty_id: faculty._id,
      status: { $in: ['approved', 'scheduled', 'active', 'completed'] },
    }).lean(),
    FacultyDepartmentAssignment.find({
      college_id: ctx.collegeId,
      faculty_user_id: faculty._id,
      status: 'active',
    }).lean(),
  ]);

  const primaryDept = deptAssigns.find((d) => d.is_primary) || deptAssigns[0] || null;
  const facultyCategory = faculty.faculty_category && ['regular', 'part_time', 'visiting'].includes(faculty.faculty_category)
    ? faculty.faculty_category
    : (assignments.some((a) => a.responsibility === 'visiting_faculty') && !assignments.some((a) => ['primary_lecturer', 'co_teacher'].includes(a.responsibility)))
      ? 'visiting'
      : 'regular';
  const policy = await resolveApplicablePolicy(ctx.collegeId, primaryDept?.department_id, facultyCategory);

  // Scheduled hours strictly from non-cancelled timetable durations weighted by session_type
  let theoryMinutes = 0;
  let practicalMinutes = 0;
  let cancelledMinutes = 0;
  const dailyMinutes = {};

  for (const slot of timetableSlots) {
    const { durationMinutes } = parseTimeSlotRange(slot.time);
    if (slot.is_cancelled) {
      cancelledMinutes += durationMinutes;
      continue;
    }
    const isPractical = slot.session_type === 'lab' || slot.session_type === 'practical';
    if (isPractical) practicalMinutes += durationMinutes * policy.practical_weight;
    else theoryMinutes += durationMinutes * policy.theory_weight;
    const dayKey = String(slot.day || 'Mon').slice(0, 3);
    dailyMinutes[dayKey] = (dailyMinutes[dayKey] || 0) + durationMinutes;
  }

  // Fallback assigned weekly hours from explicit teaching assignments
  let assignedWeeklyHours = 0;
  let adminHours = 0;
  for (const a of assignments) {
    if (['class_coordinator', 'assistant_coordinator', 'academic_coordinator'].includes(a.responsibility)) {
      adminHours += policy.admin_responsibility_hours;
    } else {
      assignedWeeklyHours += Number(a.weekly_hours || (a.theory_hours || 0) + (a.practical_hours || 0));
    }
  }
  if (deptAssigns.some((d) => d.role_type === 'hod' || d.role_type === 'acting_hod')) {
    adminHours += policy.admin_responsibility_hours;
  }

  // Conducted teaching minutes (explicitly excluding cancelled, draft/scheduled, unstarted)
  let conductedMinutes = 0;
  let cancelledSessionCount = 0;
  for (const s of sessions) {
    if (s.status === 'cancelled') {
      cancelledSessionCount += 1;
      continue;
    }
    if (['scheduled', 'ready'].includes(s.status)) continue;
    conductedMinutes += Number(s.duration_minutes || 60);
  }

  const recentWeekStart = new Date(now.getTime() - 7 * 86400000);
  const recentWeekEnd = new Date(now.getTime() + 7 * 86400000);
  const subMinutes = subs
    .filter((s) => {
      const subDt = new Date(s.substitute_date);
      return !Number.isNaN(subDt.getTime()) && subDt >= recentWeekStart && subDt <= recentWeekEnd;
    })
    .reduce((acc, s) => acc + Number(s.duration_minutes || 60), 0);

  const theoryHours = +(theoryMinutes / 60).toFixed(2);
  const practicalHours = +(practicalMinutes / 60).toFixed(2);
  const substituteHours = +(subMinutes / 60).toFixed(2);
  const scheduledTeachingHours = +(theoryHours + practicalHours + (policy.substitute_counts_toward_limit ? substituteHours : 0)).toFixed(2);
  const effectiveWeeklyHours = Math.max(scheduledTeachingHours, assignedWeeklyHours) + adminHours;
  const remainingCapacityHours = +Math.max(0, policy.max_weekly_hours - effectiveWeeklyHours).toFixed(2);
  const dailyMaxHours = +(Math.max(0, ...Object.values(dailyMinutes)) / 60).toFixed(2);

  return {
    status: 200,
    body: {
      success: true,
      faculty_user_id: faculty._id.toString(),
      faculty_email: email,
      faculty_name: faculty.full_name,
      policy: {
        policy_id: policy.policy_id,
        standard_weekly_hours: policy.standard_weekly_hours,
        max_weekly_hours: policy.max_weekly_hours,
        min_weekly_hours: policy.min_weekly_hours,
        daily_limit_hours: policy.daily_limit_hours,
      },
      workload: {
        assigned_weekly_hours: +assignedWeeklyHours.toFixed(2),
        theory_scheduled_hours: theoryHours,
        practical_scheduled_hours: practicalHours,
        scheduled_teaching_hours: scheduledTeachingHours,
        substitute_hours: substituteHours,
        admin_responsibility_hours: +adminHours.toFixed(2),
        total_committed_hours: +effectiveWeeklyHours.toFixed(2),
        remaining_scheduled_capacity: remainingCapacityHours,
        conducted_teaching_hours: +(conductedMinutes / 60).toFixed(2),
        cancelled_scheduled_hours: +(cancelledMinutes / 60).toFixed(2),
        cancelled_session_count: cancelledSessionCount,
        daily_max_scheduled_hours: dailyMaxHours,
        over_limit: effectiveWeeklyHours > policy.max_weekly_hours,
        under_minimum: effectiveWeeklyHours < policy.min_weekly_hours,
        active_assignments_count: assignments.length,
        weekly_timetable_slots: timetableSlots.filter((t) => !t.is_cancelled).length,
      },
    },
  };
}

// ─── Workload Policies CRUD ─────────────────────────────────────────────────
async function listWorkloadPolicies(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const policies = await FacultyWorkloadPolicy.find({ college_id: ctx.collegeId }).sort({ created_at: -1 }).lean();
  return { status: 200, body: { success: true, policies: policies.map(serializeDoc) } };
}

async function createWorkloadPolicy(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  if (!body.name || !String(body.name).trim()) return { status: 400, body: { detail: 'Policy name is required.' } };
  const stdH = Number(body.standard_weekly_hours ?? 16);
  const maxH = Number(body.max_weekly_hours ?? 22);
  const minH = Number(body.min_weekly_hours ?? 4);
  const dailyH = Number(body.daily_limit_hours ?? 6);
  const maxConsecH = Number(body.max_consecutive_hours ?? 3);
  const theoryW = Number(body.theory_weight ?? 1.0);
  const practicalW = Number(body.practical_weight ?? 1.0);
  const adminH = Number(body.admin_responsibility_hours ?? 2);
  if (
    ![minH, stdH, maxH, dailyH, maxConsecH, theoryW, practicalW, adminH].every(Number.isFinite) ||
    minH < 0 || stdH <= 0 || maxH < stdH || minH > stdH ||
    dailyH <= 0 || maxConsecH <= 0 || theoryW <= 0 || practicalW <= 0 || adminH < 0
  ) {
    return { status: 400, body: { detail: 'Invalid workload hours: require finite values with 0 <= min <= standard <= max.' } };
  }

  let departmentId = null;
  if (body.department_id !== undefined && body.department_id !== null && String(body.department_id).trim() !== '') {
    const rawDept = String(body.department_id).trim();
    if (!mongoose.Types.ObjectId.isValid(rawDept)) {
      return { status: 400, body: { detail: 'Invalid department_id.' } };
    }
    departmentId = rawDept;
  }

  const allowedCategories = ['all', 'regular', 'part_time', 'visiting'];
  const facultyCategory = body.faculty_category ? String(body.faculty_category).trim() : 'all';
  if (!allowedCategories.includes(facultyCategory)) {
    return { status: 400, body: { detail: `Invalid faculty_category "${facultyCategory}".` } };
  }

  const created = await FacultyWorkloadPolicy.create({
    college_id: ctx.collegeId,
    department_id: departmentId,
    name: String(body.name).trim(),
    faculty_category: facultyCategory,
    standard_weekly_hours: stdH,
    max_weekly_hours: maxH,
    min_weekly_hours: minH,
    daily_limit_hours: dailyH,
    max_consecutive_hours: maxConsecH,
    theory_weight: theoryW,
    practical_weight: practicalW,
    admin_responsibility_hours: adminH,
    substitute_counts_toward_limit: body.substitute_counts_toward_limit !== false,
    effective_date: body.effective_date ? new Date(body.effective_date) : new Date(),
    status: body.publish ? 'published' : 'draft',
    published_at: body.publish ? new Date() : null,
    published_by: body.publish ? actor.email : null,
    created_by: actor.email,
  });

  await logFacultyAuditAndEvent({
    action: body.publish ? 'FACULTY_WORKLOAD_POLICY_PUBLISHED' : 'FACULTY_WORKLOAD_POLICY_CREATED',
    domainEvent: DOMAIN_EVENTS.FACULTY_WORKLOAD_POLICY_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: created._id.toString(),
    details: { name: created.name, status: created.status, max_weekly_hours: created.max_weekly_hours },
  });

  return { status: 201, body: { success: true, policy: serializeDoc(created) } };
}

async function publishWorkloadPolicy(tenant, id, actor) {
  if (!mongoose.Types.ObjectId.isValid(id)) return { status: 400, body: { detail: 'Invalid policy ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const policy = await FacultyWorkloadPolicy.findById(id);
  if (!policy) return { status: 404, body: { detail: 'Workload policy not found.' } };
  if (!tenant.isSuperAdmin && policy.college_id.toString() !== ctx.collegeIdStr) {
    return { status: 403, body: { detail: 'Forbidden.' } };
  }
  policy.status = 'published';
  policy.published_at = new Date();
  policy.published_by = actor.email;
  policy.version = (policy.version || 1) + 1;
  await policy.save();

  await logFacultyAuditAndEvent({
    action: 'FACULTY_WORKLOAD_POLICY_PUBLISHED',
    domainEvent: DOMAIN_EVENTS.FACULTY_WORKLOAD_POLICY_UPDATED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: id,
    details: { name: policy.name },
  });
  return { status: 200, body: { success: true, policy: serializeDoc(policy) } };
}

// ─── Conflict Detection Engine ──────────────────────────────────────────────
async function detectFacultyConflictsWithWorkloads(tenant, query = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' }, workloads: new Map() };
  const conflicts = [];
  const workloadsByFaculty = new Map();

  const hasFacultyFilter = Boolean(query.faculty_user_id && mongoose.Types.ObjectId.isValid(query.faculty_user_id));
  const facFilter = { college_id: ctx.collegeIdStr, role: { $in: ['teacher', 'hod'] }, account_status: 'active' };
  if (hasFacultyFilter) facFilter._id = query.faculty_user_id;

  const assignFilter = { college_id: ctx.collegeId, status: { $in: ['active', 'scheduled'] } };
  const subFilter = { college_id: ctx.collegeId, status: { $in: ['approved', 'scheduled', 'active'] } };
  if (hasFacultyFilter) {
    assignFilter.faculty_user_id = query.faculty_user_id;
    subFilter.substitute_faculty_id = query.faculty_user_id;
  }

  const [facultyList, activeSlots, activeAssigns, availabilities, subs] = await Promise.all([
    User.find(facFilter, 'email full_name department').lean(),
    Timetable.find({ college_id: ctx.collegeIdStr, is_cancelled: { $ne: true }, status: { $in: ['draft', 'published'] } }).lean(),
    FacultyTeachingAssignment.find(assignFilter).lean(),
    FacultyAvailability.find({ college_id: ctx.collegeId }).lean(),
    FacultySubstitution.find(subFilter).lean(),
  ]);

  const availMap = new Map(availabilities.map((a) => [a.faculty_user_id.toString(), a]));

  // 1. Overlapping timetable slots per teacher
  const slotsByTeacher = new Map();
  for (const s of activeSlots) {
    const email = String(s.teacher_email || '').toLowerCase();
    if (!email) continue;
    if (!slotsByTeacher.has(email)) slotsByTeacher.set(email, []);
    slotsByTeacher.get(email).push(s);
  }

  for (const fac of facultyList) {
    const email = fac.email.toLowerCase();
    const tSlots = slotsByTeacher.get(email) || [];
    for (let i = 0; i < tSlots.length; i++) {
      for (let j = i + 1; j < tSlots.length; j++) {
        if (String(tSlots[i].day).toLowerCase() === String(tSlots[j].day).toLowerCase()) {
          const rA = parseTimeSlotRange(tSlots[i].time);
          const rB = parseTimeSlotRange(tSlots[j].time);
          if (timeRangesOverlap(rA.startMinutes, rA.endMinutes, rB.startMinutes, rB.endMinutes)) {
            conflicts.push({
              severity: 'high',
              category: 'timetable_double_booking',
              faculty_email: email,
              faculty_name: fac.full_name,
              detail: `Overlapping classes on ${tSlots[i].day}: "${tSlots[i].subject}" (${tSlots[i].time}) and "${tSlots[j].subject}" (${tSlots[j].time}).`,
            });
          }
        }
      }

      // Check outside working days / unavailable slots
      const avail = availMap.get(fac._id.toString());
      if (avail) {
        const dayPrefix = String(tSlots[i].day || '').slice(0, 3).toLowerCase();
        const workDays = (avail.working_days || []).map((d) => String(d).slice(0, 3).toLowerCase());
        if (workDays.length > 0 && !workDays.includes(dayPrefix)) {
          conflicts.push({
            severity: 'medium',
            category: 'outside_availability_day',
            faculty_email: email,
            faculty_name: fac.full_name,
            detail: `Scheduled "${tSlots[i].subject}" on ${tSlots[i].day} outside faculty configured working days.`,
          });
        }
        const slotRange = parseTimeSlotRange(tSlots[i].time);
        for (const unav of avail.unavailable_slots || []) {
          if (String(unav.day).slice(0, 3).toLowerCase() === dayPrefix) {
            const uRange = parseTimeSlotRange(`${unav.start_time}-${unav.end_time}`);
            if (timeRangesOverlap(slotRange.startMinutes, slotRange.endMinutes, uRange.startMinutes, uRange.endMinutes)) {
              conflicts.push({
                severity: 'medium',
                category: 'unavailable_period_conflict',
                faculty_email: email,
                faculty_name: fac.full_name,
                detail: `Class "${tSlots[i].subject}" (${tSlots[i].day} ${tSlots[i].time}) overlaps unavailable window ${unav.start_time}-${unav.end_time}.`,
              });
            }
          }
        }
      }
    }

    // 2. Workload limits check
    const wlRes = await calculateFacultyWorkload(tenant, fac._id.toString());
    if (wlRes.status === 200) {
      workloadsByFaculty.set(fac._id.toString(), wlRes.body);
      const wl = wlRes.body.workload;
      if (wl.over_limit) {
        conflicts.push({
          severity: 'high',
          category: 'max_workload_violation',
          faculty_email: email,
          faculty_name: fac.full_name,
          detail: `Total committed hours (${wl.total_committed_hours}h) exceeds policy maximum (${wlRes.body.policy.max_weekly_hours}h).`,
        });
      }
      if (wl.daily_max_scheduled_hours > wlRes.body.policy.daily_limit_hours) {
        conflicts.push({
          severity: 'medium',
          category: 'daily_limit_violation',
          faculty_email: email,
          faculty_name: fac.full_name,
          detail: `Single-day teaching (${wl.daily_max_scheduled_hours}h) exceeds daily limit (${wlRes.body.policy.daily_limit_hours}h).`,
        });
      }
    }
  }

  // 3. Inactive offerings or invalid date ranges on teaching assignments
  const offeringIds = activeAssigns.map((a) => a.subject_offering_id).filter(Boolean);
  const offDocs = offeringIds.length ? await SubjectOffering.find({ _id: { $in: offeringIds } }, 'status').lean() : [];
  const offMap = new Map(offDocs.map((o) => [o._id.toString(), o.status]));
  for (const a of activeAssigns) {
    if (a.effective_end_date && new Date(a.effective_end_date) < new Date(a.effective_start_date)) {
      conflicts.push({
        severity: 'high',
        category: 'invalid_effective_date_range',
        faculty_email: a.faculty_email,
        assignment_id: a._id.toString(),
        detail: `Assignment "${a.subject_name}" has end date earlier than start date.`,
      });
    }
    if (a.subject_offering_id && offMap.get(a.subject_offering_id.toString()) && offMap.get(a.subject_offering_id.toString()) !== 'active') {
      conflicts.push({
        severity: 'medium',
        category: 'inactive_subject_offering',
        faculty_email: a.faculty_email,
        assignment_id: a._id.toString(),
        detail: `Assigned subject offering "${a.subject_name}" is currently "${offMap.get(a.subject_offering_id.toString())}".`,
      });
    }
  }

  // 4. Overlapping substitute assignments on same date/time
  const subsByFacultyAndDate = new Map();
  for (const sub of subs) {
    const dateKey = new Date(sub.substitute_date).toISOString().slice(0, 10);
    const groupKey = `${sub.substitute_faculty_id.toString()}:${dateKey}`;
    if (!subsByFacultyAndDate.has(groupKey)) subsByFacultyAndDate.set(groupKey, []);
    subsByFacultyAndDate.get(groupKey).push(sub);
  }
  for (const [, group] of subsByFacultyAndDate) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const aR = parseTimeSlotRange(`${group[i].start_time}-${group[i].end_time}`);
        const bR = parseTimeSlotRange(`${group[j].start_time}-${group[j].end_time}`);
        if (timeRangesOverlap(aR.startMinutes, aR.endMinutes, bR.startMinutes, bR.endMinutes)) {
          conflicts.push({
            severity: 'high',
            category: 'substitute_overlap',
            faculty_email: group[i].substitute_faculty_email,
            detail: `Overlapping substitute bookings on ${new Date(group[i].substitute_date).toISOString().slice(0, 10)}.`,
          });
        }
      }
    }
  }

  return { status: 200, body: { success: true, total_conflicts: conflicts.length, conflicts: conflicts.slice(0, 150) }, workloads: workloadsByFaculty };
}

async function detectFacultyConflicts(tenant, query = {}) {
  const { status, body } = await detectFacultyConflictsWithWorkloads(tenant, query);
  return { status, body };
}

// ─── Explainable Faculty Recommendation Engine ────────────────────────────────
async function recommendFacultyForOffering(tenant, body = {}) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const offering = body.subject_offering_id && mongoose.Types.ObjectId.isValid(body.subject_offering_id)
    ? await SubjectOffering.findOne({ _id: body.subject_offering_id, college_id: ctx.collegeId }).lean()
    : null;
  const targetSubjectId = body.subject_id || offering?.subject_id || null;
  const targetDay = body.day || null;
  const targetTime = body.time || null;
  const now = new Date();

  const [facultyList, eligList, availList, slots] = await Promise.all([
    User.find({ college_id: ctx.collegeIdStr, role: { $in: ['teacher', 'hod'] }, account_status: 'active' }, 'email full_name department').lean(),
    targetSubjectId ? FacultySubjectEligibility.find({
      college_id: ctx.collegeId,
      subject_id: targetSubjectId,
      status: 'active',
      $and: [
        { $or: [{ effective_from: null }, { effective_from: { $lte: now } }] },
        { $or: [{ effective_to: null }, { effective_to: { $gte: now } }] },
      ],
    }).lean() : [],
    FacultyAvailability.find({ college_id: ctx.collegeId }).lean(),
    targetDay && targetTime ? Timetable.find({ college_id: ctx.collegeIdStr, is_cancelled: { $ne: true }, status: { $in: ['draft', 'published'] } }).lean() : [],
  ]);

  const hasSubjectEligRestrictions = Boolean(targetSubjectId) && eligList.length > 0;
  const eligSet = new Set(eligList.map((e) => e.faculty_user_id.toString()));
  const availMap = new Map(availList.map((a) => [a.faculty_user_id.toString(), a]));

  const recommendations = [];
  for (const fac of facultyList) {
    const fid = fac._id.toString();
    const email = fac.email.toLowerCase();
    const eligible = hasSubjectEligRestrictions ? eligSet.has(fid) : true;
    const wlRes = await calculateFacultyWorkload(tenant, fid);
    const wlOk = wlRes.status === 200 && Boolean(wlRes.body?.workload);
    const remainingCap = wlOk ? wlRes.body.workload.remaining_scheduled_capacity : null;

    let timetableOverlap = false;
    if (targetDay && targetTime) {
      const targetR = parseTimeSlotRange(targetTime);
      for (const s of slots) {
        if (String(s.teacher_email || '').toLowerCase() === email && String(s.day).toLowerCase() === String(targetDay).toLowerCase()) {
          const sR = parseTimeSlotRange(s.time);
          if (timeRangesOverlap(targetR.startMinutes, targetR.endMinutes, sR.startMinutes, sR.endMinutes)) timetableOverlap = true;
        }
      }
    }

    const avail = availMap.get(fid);
    const workingDays = avail?.working_days || [];
    const workingDayOk = !avail || !targetDay || workingDays.length === 0 || workingDays.some((d) => String(d).slice(0, 3).toLowerCase() === String(targetDay).slice(0, 3).toLowerCase());
    let blockedWindow = null;
    if (avail && targetDay && targetTime) {
      const dayPrefix = String(targetDay).slice(0, 3).toLowerCase();
      const targetR = parseTimeSlotRange(targetTime);
      for (const unav of avail.unavailable_slots || []) {
        if (String(unav.day).slice(0, 3).toLowerCase() === dayPrefix) {
          const uR = parseTimeSlotRange(`${unav.start_time}-${unav.end_time}`);
          if (timeRangesOverlap(targetR.startMinutes, targetR.endMinutes, uR.startMinutes, uR.endMinutes)) {
            blockedWindow = `${unav.start_time}-${unav.end_time}`;
            break;
          }
        }
      }
    }

    const available = !timetableOverlap && workingDayOk && !blockedWindow && wlOk && remainingCap > 0;
    const capScore = remainingCap !== null ? Math.min(20, Math.max(0, remainingCap)) : 0;
    const score = (eligible ? 50 : 0) + (available ? 30 : 0) + capScore;
    const conflictSummary = timetableOverlap
      ? 'Existing timetable overlap'
      : !workingDayOk
        ? 'Outside working days'
        : blockedWindow
          ? `Unavailable window (${blockedWindow})`
          : !wlOk
            ? 'Workload lookup unavailable'
            : remainingCap <= 0
              ? 'At maximum workload limit'
              : 'None';

    recommendations.push({
      faculty_user_id: fid,
      faculty_email: email,
      faculty_name: fac.full_name,
      department: fac.department || '—',
      eligible,
      available,
      remaining_scheduled_capacity: remainingCap,
      conflict_summary: conflictSummary,
      score,
    });
  }

  recommendations.sort((a, b) => b.score - a.score);
  return { status: 200, body: { success: true, advisory_only: true, recommendations: recommendations.slice(0, 25) } };
}

async function getFacultyDashboard(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const [facultyList, activeAssigns, pendingSubs, pendingHod, unassignedOfferingsCount, conflictRes] = await Promise.all([
    User.find({ college_id: ctx.collegeIdStr, role: { $in: ['teacher', 'hod'] }, account_status: 'active' }, '_id email').lean(),
    FacultyTeachingAssignment.find({ college_id: ctx.collegeId, status: 'active' }, 'faculty_user_id').lean(),
    FacultySubstitution.countDocuments({ college_id: ctx.collegeId, status: { $in: ['pending', 'approved', 'scheduled'] } }),
    FacultyDepartmentAssignment.countDocuments({ college_id: ctx.collegeId, role_type: { $in: ['hod', 'acting_hod'] }, status: 'scheduled' }),
    SubjectOffering.countDocuments({ college_id: ctx.collegeId, status: 'active', $or: [{ teacher_email: null }, { teacher_email: '' }] }),
    detectFacultyConflictsWithWorkloads(tenant),
  ]);

  const assignedFacSet = new Set(activeAssigns.map((a) => a.faculty_user_id.toString()));
  let totalScheduledHours = 0;
  let overLimitCount = 0;
  let underMinCount = 0;

  for (const f of facultyList) {
    const wlBody = conflictRes.workloads?.get(f._id.toString());
    if (wlBody?.workload) {
      totalScheduledHours += wlBody.workload.scheduled_teaching_hours;
      if (wlBody.workload.over_limit) overLimitCount += 1;
      if (wlBody.workload.under_minimum) underMinCount += 1;
    }
  }

  return {
    status: 200,
    body: {
      success: true,
      metrics: {
        total_active_faculty: facultyList.length,
        faculty_with_assignments: facultyList.filter((f) => assignedFacSet.has(f._id.toString())).length,
        faculty_without_assignments: facultyList.filter((f) => !assignedFacSet.has(f._id.toString())).length,
        total_scheduled_hours: +totalScheduledHours.toFixed(2),
        avg_scheduled_hours: facultyList.length > 0 ? +(totalScheduledHours / facultyList.length).toFixed(2) : 0,
        over_workload_limit: overLimitCount,
        under_workload_minimum: underMinCount,
        unassigned_offerings: unassignedOfferingsCount,
        pending_substitutions: pendingSubs,
        assignment_conflicts: conflictRes.body.total_conflicts || 0,
        pending_department_appointments: pendingHod,
      },
    },
  };
}

module.exports = {
  calculateFacultyWorkload,
  listWorkloadPolicies,
  createWorkloadPolicy,
  publishWorkloadPolicy,
  detectFacultyConflicts,
  recommendFacultyForOffering,
  getFacultyDashboard,
};
