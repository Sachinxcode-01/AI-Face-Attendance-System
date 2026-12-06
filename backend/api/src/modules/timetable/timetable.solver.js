'use strict';

const mongoose = require('mongoose');
const GenerationJob = require('../../models/GenerationJob');
const TimetableVersion = require('../../models/TimetableVersion');
const RecurringScheduleRule = require('../../models/RecurringScheduleRule');
const SubjectOffering = require('../../models/SubjectOffering');
const Subject = require('../../models/Subject');
const Section = require('../../models/Section');
const Classroom = require('../../models/Classroom');
const TimeSlot = require('../../models/TimeSlot');
const AcademicTerm = require('../../models/AcademicTerm');
const AcademicEnrolment = require('../../models/AcademicEnrolment');
const FacultyAvailability = require('../../models/FacultyAvailability');
const FacultyTeachingAssignment = require('../../models/FacultyTeachingAssignment');
const User = require('../../models/User');
const { DOMAIN_EVENTS } = require('../admin/interconnection.service');
const {
  resolveCollegeContext,
  serializeDoc,
  normalizeDayName,
  intervalsOverlap,
  logTimetableAuditAndEvent,
} = require('./timetable.helpers');
const { resolveConstraintProfile } = require('./timetable.constraints');
const { createVersion } = require('./timetable.engine');

const DEFAULT_SOLVER_SLOTS = [
  { name: 'Period 1', start_time: '09:00', end_time: '10:00', start_minutes: 540, end_minutes: 600, duration_minutes: 60, category: 'lecture' },
  { name: 'Period 2', start_time: '10:00', end_time: '11:00', start_minutes: 600, end_minutes: 660, duration_minutes: 60, category: 'lecture' },
  { name: 'Period 3', start_time: '11:15', end_time: '12:15', start_minutes: 675, end_minutes: 735, duration_minutes: 60, category: 'lecture' },
  { name: 'Period 4', start_time: '13:15', end_time: '14:15', start_minutes: 795, end_minutes: 855, duration_minutes: 60, category: 'lecture' },
  { name: 'Period 5', start_time: '14:15', end_time: '15:15', start_minutes: 855, end_minutes: 915, duration_minutes: 60, category: 'lecture' },
  { name: 'Period 6', start_time: '15:15', end_time: '16:15', start_minutes: 915, end_minutes: 975, duration_minutes: 60, category: 'lecture' },
];

const SOLVER_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function evaluateCandidateMetrics(rules, requirementsCount, softWeights, daysList) {
  const secDaySlots = new Map();
  const facDaySlots = new Map();
  const roomDayUsed = new Set();

  for (const r of rules) {
    for (const d of r.days_of_week || []) {
      const sk = `${r.user_id}_${d}`;
      if (!secDaySlots.has(sk)) secDaySlots.set(sk, []);
      secDaySlots.get(sk).push({ s: r._startMinutes, e: r._endMinutes });
      if (r.teacher_email) {
        const fk = `${r.teacher_email}_${d}`;
        if (!facDaySlots.has(fk)) facDaySlots.set(fk, []);
        facDaySlots.get(fk).push({ s: r._startMinutes, e: r._endMinutes });
      }
      if (r.room) roomDayUsed.add(`${r.room}_${d}_${r.start_time}`);
    }
  }

  let studentGaps = 0;
  for (const list of secDaySlots.values()) {
    list.sort((a, b) => a.s - b.s);
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].s - list[i - 1].e;
      if (gap > 60) studentGaps += Math.floor((gap - 30) / 60);
    }
  }

  let facultyGaps = 0;
  for (const list of facDaySlots.values()) {
    list.sort((a, b) => a.s - b.s);
    for (let i = 1; i < list.length; i++) {
      const gap = list[i].s - list[i - 1].e;
      if (gap > 60) facultyGaps += Math.floor((gap - 30) / 60);
    }
  }

  const assignedCount = rules.length;
  const unassignedCount = Math.max(0, requirementsCount - assignedCount);
  const coveragePct = requirementsCount > 0 ? Math.min(100, Math.round((assignedCount / requirementsCount) * 100)) : 100;
  const penalty = (studentGaps * (softWeights.minimise_student_gaps || 8) * 0.6)
    + (facultyGaps * (softWeights.minimise_faculty_gaps || 7) * 0.5)
    + (unassignedCount * 20);
  const preferenceScore = Math.max(0, Math.min(100, Math.round(100 - penalty)));

  return {
    hard_violations: 0,
    coverage_pct: coveragePct,
    preference_score: preferenceScore,
    student_gaps: studentGaps,
    faculty_gaps: facultyGaps,
    assigned_count: assignedCount,
    unassigned_count: unassignedCount,
    distinct_room_periods: roomDayUsed.size,
    publication_eligible: unassignedCount === 0,
  };
}

/**
 * Constraint Satisfaction Backtracking Solver for a single priority strategy.
 */
function solveWithBacktracking({
  requirements,
  slotGrid,
  rooms,
  lockedOccupied,
  availByEmail,
  enrolledBySection,
  hardRules,
  softWeights,
  strategy,
  deadlineMs,
}) {
  // Order variables (MRV heuristic: labs/practicals first, constrained rooms/faculty next)
  const ordered = [...requirements].sort((a, b) => {
    const aLab = ['lab', 'practical'].includes(a.session_type) ? 0 : 1;
    const bLab = ['lab', 'practical'].includes(b.session_type) ? 0 : 1;
    if (aLab !== bLab) return aLab - bLab;
    return (b.duration_periods || 1) - (a.duration_periods || 1);
  });

  // Track mutable occupied sets initialized with locked/published external rules
  const teacherBusy = new Map(lockedOccupied.teacherBusy); // day_email -> [{s,e}]
  const roomBusy = new Map(lockedOccupied.roomBusy); // day_room -> [{s,e}]
  const sectionBusy = new Map(lockedOccupied.sectionBusy); // day_userId -> [{s,e}]
  const sectionDayLoad = new Map(); // day_userId -> count
  const sectionSubRoom = new Map(); // userId_subId -> room_number

  const cloneIntervals = (map) => {
    const m = new Map();
    for (const [k, v] of map.entries()) m.set(k, [...v]);
    return m;
  };
  const tBusy = cloneIntervals(teacherBusy);
  const rBusy = cloneIntervals(roomBusy);
  const sBusy = cloneIntervals(sectionBusy);

  let timedOut = false;
  const solution = new Array(ordered.length).fill(null);
  let bestPartial = [];
  let backtracks = 0;
  const buffer = Number(hardRules.transition_buffer_minutes || 0);

  function isIntervalFree(map, key, s, e) {
    const list = map.get(key) || [];
    for (const item of list) {
      if (intervalsOverlap(s, e, item.s, item.e, buffer)) return false;
    }
    return true;
  }

  function isTeacherAvailable(email, day, s, e) {
    if (!hardRules.enforce_faculty_availability || !email) return true;
    const av = availByEmail.get(email.toLowerCase());
    if (!av) return true;
    const dShort = day.slice(0, 3).toLowerCase();
    if ((av.working_days || []).length > 0 && !av.working_days.some((w) => String(w).slice(0, 3).toLowerCase() === dShort)) {
      return false;
    }
    for (const un of av.unavailable_slots || []) {
      if (String(un.day).slice(0, 3).toLowerCase() === dShort) {
        const [uh, um] = String(un.start_time || '00:00').split(':').map(Number);
        const [eh, em] = String(un.end_time || '23:59').split(':').map(Number);
        if (intervalsOverlap(s, e, uh * 60 + um, eh * 60 + em)) return false;
      }
    }
    return true;
  }

  function candidateAssignmentsForReq(req) {
    const isLab = ['lab', 'practical'].includes(req.session_type);
    const minCap = enrolledBySection.get(String(req.section_id || '')) || 0;
    const eligibleRooms = rooms.filter((rm) => {
      if (rm.availability !== 'available') return false;
      if (hardRules.enforce_lab_facility && isLab && rm.category !== 'laboratory') return false;
      if (!isLab && rm.category === 'laboratory' && rooms.some((c) => c.category === 'classroom' && c.availability === 'available')) return false;
      if (hardRules.enforce_room_capacity && minCap > 0 && rm.capacity < minCap) return false;
      if (req.campus_id && rm.campus_id && String(rm.campus_id) !== String(req.campus_id)) return false;
      return true;
    });

    const pairs = [];
    for (const cell of slotGrid) {
      for (const rm of eligibleRooms) {
        let score = 0;
        if (strategy === 'balanced_workload') {
          const dayCount = sectionDayLoad.get(`${cell.day}_${req.user_id}`) || 0;
          score += dayCount * 10; // prefer less loaded days
        } else if (strategy === 'minimal_gaps') {
          const dayList = sBusy.get(`${cell.day}_${req.user_id}`) || [];
          const adjacent = dayList.some((x) => Math.abs(x.e - cell.start_minutes) <= 20 || Math.abs(cell.end_minutes - x.s) <= 20);
          score += adjacent ? -15 : (dayList.length === 0 ? 5 : 15);
        } else if (strategy === 'lab_room_stability') {
          const prevRoom = sectionSubRoom.get(`${req.user_id}_${req.subject_id}`);
          if (prevRoom && prevRoom === rm.room_number) score -= 12;
          if (isLab && cell.start_minutes < 780) score -= 8;
        }
        pairs.push({ cell, rm, score });
      }
    }
    pairs.sort((a, b) => a.score - b.score);
    return pairs;
  }

  function backtrack(idx) {
    if (Date.now() > deadlineMs) {
      timedOut = true;
      return false;
    }
    if (idx > bestPartial.length) {
      bestPartial = solution.slice(0, idx).filter(Boolean);
    }
    if (idx === ordered.length) return true;

    const req = ordered[idx];
    const candidates = candidateAssignmentsForReq(req);
    const sKeyBase = req.user_id;
    const tEmail = (req.teacher_email || '').toLowerCase();

    for (const { cell, rm } of candidates) {
      if (Date.now() > deadlineMs) { timedOut = true; return false; }
      const d = cell.day;
      const s = cell.start_minutes;
      const e = cell.end_minutes;

      const sKey = `${d}_${sKeyBase}`;
      const rKey = `${d}_${rm.room_number}`;
      const tKey = tEmail ? `${d}_${tEmail}` : null;

      if (hardRules.enforce_section_overlap && !isIntervalFree(sBusy, sKey, s, e)) continue;
      if (hardRules.enforce_room_overlap && !isIntervalFree(rBusy, rKey, s, e)) continue;
      if (hardRules.enforce_faculty_overlap && tKey && !isIntervalFree(tBusy, tKey, s, e)) continue;
      if (tEmail && !isTeacherAvailable(tEmail, d, s, e)) continue;

      // Commit choice
      const secArr = sBusy.get(sKey) || [];
      secArr.push({ s, e });
      sBusy.set(sKey, secArr);

      const rmArr = rBusy.get(rKey) || [];
      rmArr.push({ s, e });
      rBusy.set(rKey, rmArr);

      let facArr = null;
      if (tKey) {
        facArr = tBusy.get(tKey) || [];
        facArr.push({ s, e });
        tBusy.set(tKey, facArr);
      }

      sectionDayLoad.set(sKey, (sectionDayLoad.get(sKey) || 0) + 1);
      const prevStableRoom = sectionSubRoom.get(`${req.user_id}_${req.subject_id}`);
      if (!prevStableRoom) sectionSubRoom.set(`${req.user_id}_${req.subject_id}`, rm.room_number);

      solution[idx] = {
        ...req,
        classroom_id: rm._id.toString(),
        room: rm.room_number,
        days_of_week: [d],
        start_time: cell.start_time,
        end_time: cell.end_time,
        duration_minutes: cell.duration_minutes,
        _startMinutes: s,
        _endMinutes: e,
      };

      if (backtrack(idx + 1)) return true;

      // Backtrack
      secArr.pop();
      rmArr.pop();
      if (facArr) facArr.pop();
      sectionDayLoad.set(sKey, (sectionDayLoad.get(sKey) || 1) - 1);
      if (!prevStableRoom) sectionSubRoom.delete(`${req.user_id}_${req.subject_id}`);
      solution[idx] = null;
      backtracks += 1;
      if (backtracks > 6000) break;
    }
    return false;
  }

  const solved = backtrack(0);
  const finalRules = solved ? solution.filter(Boolean) : bestPartial;
  const metrics = evaluateCandidateMetrics(finalRules, ordered.length, softWeights, SOLVER_DAYS);
  return { solved, timedOut, rules: finalRules, metrics };
}

async function startGenerationJob(tenant, body, actor) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };

  const startedAt = new Date();
  const maxDurationMs = Math.min(20000, Math.max(1000, Number(body.max_duration_ms || 6000)));
  const scope = body.scope || {
    campus_id: body.campus_id || null,
    department_id: body.department_id || null,
    programme_id: body.programme_id || null,
    term_id: body.term_id || null,
    section_id: body.section_id || null,
  };

  const job = await GenerationJob.create({
    college_id: ctx.collegeId,
    name: String(body.name || 'Intelligent Schedule Generation').trim(),
    scope,
    constraint_id: body.constraint_id && mongoose.Types.ObjectId.isValid(body.constraint_id) ? body.constraint_id : null,
    status: 'validating',
    progress_pct: 15,
    max_duration_ms: maxDurationMs,
    created_by: actor.email,
    started_at: startedAt,
  });

  // Load real institutional data
  const offFilter = { college_id: ctx.collegeId, status: 'active' };
  if (scope.programme_id && mongoose.Types.ObjectId.isValid(scope.programme_id)) offFilter.programme_id = scope.programme_id;
  if (scope.term_id && mongoose.Types.ObjectId.isValid(scope.term_id)) offFilter.term_id = scope.term_id;
  if (scope.section_id && mongoose.Types.ObjectId.isValid(scope.section_id)) offFilter.section_id = scope.section_id;

  const [profile, offerings, sections, rooms, dbSlots, avails, facAssigns, lockedRules, publishedVers] = await Promise.all([
    resolveConstraintProfile(ctx.collegeId, body.constraint_id),
    SubjectOffering.find(offFilter).populate('subject_id', 'name code theory_hours practical_hours').lean(),
    Section.find({ ...(scope.section_id && mongoose.Types.ObjectId.isValid(scope.section_id) ? { _id: scope.section_id } : {}) }).lean(),
    Classroom.find({ college_id: ctx.collegeId, availability: 'available' }).lean(),
    TimeSlot.find({ college_id: ctx.collegeId, status: 'active', is_teaching: true }).sort({ start_minutes: 1 }).lean(),
    FacultyAvailability.find({ college_id: ctx.collegeId }).lean(),
    FacultyTeachingAssignment.find({ college_id: ctx.collegeId, status: 'active' }).lean(),
    body.draft_version_id && mongoose.Types.ObjectId.isValid(body.draft_version_id)
      ? RecurringScheduleRule.find({ college_id: ctx.collegeId, timetable_version_id: body.draft_version_id, locked: true, status: { $in: ['draft', 'active'] } }).lean()
      : [],
    TimetableVersion.find({ college_id: ctx.collegeId, status: 'published' }, '_id').lean(),
  ]);

  const externalRules = publishedVers.length > 0
    ? await RecurringScheduleRule.find({
        college_id: ctx.collegeId,
        timetable_version_id: { $in: publishedVers.map((v) => v._id) },
        status: 'active',
        ...(scope.section_id && mongoose.Types.ObjectId.isValid(scope.section_id) ? { section_id: { $ne: scope.section_id } } : {}),
      }).lean()
    : [];

  const secMap = new Map(sections.map((s) => [s._id.toString(), s]));
  const availByEmail = new Map(avails.map((a) => [String(a.faculty_email || '').toLowerCase(), a]));
  const assignByOff = new Map(facAssigns.filter((a) => a.subject_offering_id && a.responsibility === 'primary_lecturer').map((a) => [a.subject_offering_id.toString(), a.faculty_email]));
  const enrolCounts = await AcademicEnrolment.aggregate([
    { $match: { college_id: ctx.collegeId, status: 'active' } },
    { $group: { _id: '$section_id', count: { $sum: 1 } } },
  ]);
  const enrolledBySection = new Map(enrolCounts.filter((e) => e._id).map((e) => [e._id.toString(), e.count]));

  const slotsSource = dbSlots.length > 0 ? dbSlots : DEFAULT_SOLVER_SLOTS;
  const slotGrid = [];
  for (const day of SOLVER_DAYS.slice(0, 5)) { // Mon-Fri primary grid, plus Sat if needed
    for (const sl of slotsSource) {
      const daysAllowed = Array.isArray(sl.applicable_days) && sl.applicable_days.length ? sl.applicable_days : SOLVER_DAYS;
      if (daysAllowed.some((d) => normalizeDayName(d) === day)) {
        slotGrid.push({
          day,
          slot_id: sl._id ? sl._id.toString() : null,
          start_time: sl.start_time,
          end_time: sl.end_time,
          start_minutes: sl.start_minutes,
          end_minutes: sl.end_minutes,
          duration_minutes: sl.duration_minutes,
          category: sl.category,
        });
      }
    }
  }

  // Expand requirements from offerings (subtract locked rules already satisfied)
  const lockedCovered = new Map();
  for (const lr of lockedRules) {
    const k = `${lr.subject_offering_id}_${lr.session_type}`;
    lockedCovered.set(k, (lockedCovered.get(k) || 0) + 1);
  }

  const requirements = [];
  for (const off of offerings) {
    const sub = off.subject_id || {};
    const sec = secMap.get(String(off.section_id || ''));
    const userId = (sec ? `${sec.name}_SEM${sec.semester}` : `OFF_${off._id.toString().slice(-4)}`).toUpperCase();
    const tEmail = assignByOff.get(off._id.toString()) || off.teacher_email || '';
    const theoryHrs = Math.min(6, Math.max(1, Number(sub.theory_hours ?? 2)));
    const practHrs = Math.min(4, Math.max(0, Number(sub.practical_hours ?? 0)));

    const coveredLec = lockedCovered.get(`${off._id}_lecture`) || 0;
    for (let i = coveredLec; i < theoryHrs; i++) {
      requirements.push({
        campus_id: scope.campus_id || sec?.campus_id || null,
        department_id: scope.department_id || null,
        programme_id: off.programme_id || null,
        term_id: off.term_id || null,
        section_id: off.section_id || null,
        subject_id: sub._id || null,
        subject_offering_id: off._id.toString(),
        user_id: userId,
        subject: sub.name || 'Subject',
        subject_code: sub.code || '',
        teacher_email: tEmail,
        session_type: 'lecture',
      });
    }
    const coveredLab = lockedCovered.get(`${off._id}_lab`) || 0;
    for (let i = coveredLab; i < Math.ceil(practHrs / 2); i++) {
      requirements.push({
        campus_id: scope.campus_id || sec?.campus_id || null,
        department_id: scope.department_id || null,
        programme_id: off.programme_id || null,
        term_id: off.term_id || null,
        section_id: off.section_id || null,
        subject_id: sub._id || null,
        subject_offering_id: off._id.toString(),
        user_id: userId,
        subject: sub.name || 'Lab',
        subject_code: sub.code || '',
        teacher_email: tEmail,
        session_type: 'lab',
      });
    }
  }

  // Feasibility & Resource Shortage Analysis BEFORE solving
  const shortages = [];
  if (requirements.length === 0) {
    shortages.push({ resource: 'subject_offerings', detail: 'No active unscheduled subject offerings found in the selected scope.' });
  }
  if (rooms.length === 0) {
    shortages.push({ resource: 'classrooms', required: requirements.length, available: 0, detail: 'No available classrooms/laboratories configured for institution.' });
  }
  const labReqs = requirements.filter((r) => ['lab', 'practical'].includes(r.session_type)).length;
  const labRooms = rooms.filter((r) => r.category === 'laboratory');
  if (profile.hard_rules?.enforce_lab_facility && labReqs > 0 && labRooms.length === 0) {
    shortages.push({
      resource: 'laboratory',
      required_sessions: labReqs,
      available_laboratories: 0,
      detail: `Required ${labReqs} laboratory session(s), but 0 compatible available laboratories exist.`,
    });
  } else if (labReqs > labRooms.length * slotGrid.length) {
    shortages.push({
      resource: 'laboratory_capacity',
      required_sessions: labReqs,
      available_capacity: labRooms.length * slotGrid.length,
      detail: `Required laboratory periods (${labReqs}) exceed total compatible laboratory period supply (${labRooms.length * slotGrid.length}).`,
    });
  }
  if (requirements.length > rooms.length * slotGrid.length && rooms.length > 0) {
    shortages.push({
      resource: 'teaching_periods',
      required_sessions: requirements.length,
      available_supply: rooms.length * slotGrid.length,
      detail: `Required teaching sessions (${requirements.length}) exceed room x slot capacity (${rooms.length * slotGrid.length}).`,
    });
  }

  if (shortages.length > 0) {
    job.status = 'infeasible';
    job.progress_pct = 100;
    job.diagnostics = { shortages, warnings: [], notes: ['Proven resource shortage detected prior to search.'] };
    job.finished_at = new Date();
    job.execution_ms = Date.now() - startedAt.getTime();
    await job.save();
    return { status: 200, body: { success: true, job: serializeDoc(job) } };
  }

  // Build locked occupied tables
  const lockedOccupied = { teacherBusy: new Map(), roomBusy: new Map(), sectionBusy: new Map() };
  for (const lr of [...lockedRules, ...externalRules]) {
    const [sh, sm] = String(lr.start_time || '09:00').split(':').map(Number);
    const [eh, em] = String(lr.end_time || '10:00').split(':').map(Number);
    const s = sh * 60 + sm;
    const e = eh * 60 + em;
    for (const d of lr.days_of_week || []) {
      if (lr.teacher_email) {
        const k = `${d}_${lr.teacher_email.toLowerCase()}`;
        lockedOccupied.teacherBusy.set(k, [...(lockedOccupied.teacherBusy.get(k) || []), { s, e }]);
      }
      if (lr.room) {
        const k = `${d}_${lr.room.toUpperCase()}`;
        lockedOccupied.roomBusy.set(k, [...(lockedOccupied.roomBusy.get(k) || []), { s, e }]);
      }
      if (lr.user_id) {
        const k = `${d}_${lr.user_id.toUpperCase()}`;
        lockedOccupied.sectionBusy.set(k, [...(lockedOccupied.sectionBusy.get(k) || []), { s, e }]);
      }
    }
  }

  job.status = 'generating';
  job.progress_pct = 45;
  await job.save();

  const STRATEGIES = [
    { key: 'balanced_workload', label: 'Candidate A — Balanced Weekly Load' },
    { key: 'minimal_gaps', label: 'Candidate B — Minimal Student & Faculty Gaps' },
    { key: 'lab_room_stability', label: 'Candidate C — Morning Labs & Room Stability' },
  ];

  const candidates = [];
  let anyTimedOut = false;
  const perStrategyBudget = Math.floor(maxDurationMs / STRATEGIES.length);

  for (const st of STRATEGIES) {
    const res = solveWithBacktracking({
      requirements,
      slotGrid,
      rooms,
      lockedOccupied,
      availByEmail,
      enrolledBySection,
      hardRules: profile.hard_rules || {},
      softWeights: profile.soft_weights || {},
      strategy: st.key,
      deadlineMs: Date.now() + perStrategyBudget,
    });
    if (res.timedOut) anyTimedOut = true;
    const cleanRules = [
      ...lockedRules.map((lr) => ({ ...lr, locked: true })),
      ...res.rules.map(({ _startMinutes, _endMinutes, ...clean }) => clean),
    ];
    candidates.push({
      strategy: st.key,
      label: st.label,
      solved_complete: res.solved,
      timed_out: res.timedOut,
      quality: res.metrics,
      rules: cleanRules,
    });
  }

  const validComplete = candidates.filter((c) => c.solved_complete);
  job.candidates = candidates;
  job.progress_pct = 100;
  job.finished_at = new Date();
  job.execution_ms = Date.now() - startedAt.getTime();
  if (validComplete.length > 0) {
    job.status = 'completed';
  } else if (anyTimedOut) {
    job.status = 'timed_out';
    job.diagnostics = { shortages: [], warnings: ['Solver time budget reached before full assignment; partial candidates preserved.'], notes: [] };
  } else {
    job.status = candidates.some((c) => c.rules.length > 0) ? 'partial_result' : 'infeasible';
    job.diagnostics = {
      shortages: [{ resource: 'constraints', detail: 'Could not simultaneously satisfy all active teacher/room/availability constraints across the period grid.' }],
      warnings: [],
      notes: ['Constraint backtracking exhausted without complete valid placement.'],
    };
  }
  await job.save();

  await logTimetableAuditAndEvent({
    action: 'TIMETABLE_GENERATION_FINISHED',
    domainEvent: DOMAIN_EVENTS.TIMETABLE_GENERATION_COMPLETED,
    actorEmail: actor.email,
    actorRole: actor.role,
    ip: actor.ip,
    collegeId: ctx.collegeIdStr,
    entityId: job._id.toString(),
    resourceType: 'generation_job',
    details: { status: job.status, candidates_count: candidates.length, requirements: requirements.length, execution_ms: job.execution_ms },
  });

  return { status: 200, body: { success: true, job: serializeDoc(job) } };
}

async function getGenerationJob(tenant, jobId) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) return { status: 400, body: { detail: 'Invalid job ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const job = await GenerationJob.findById(jobId).lean();
  if (!job) return { status: 404, body: { detail: 'Generation job not found.' } };
  if (!tenant.isSuperAdmin && job.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };
  return { status: 200, body: { success: true, job: serializeDoc(job) } };
}

async function listGenerationJobs(tenant) {
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const jobs = await GenerationJob.find({ college_id: ctx.collegeId }).sort({ created_at: -1 }).limit(30).lean();
  return { status: 200, body: { success: true, jobs: jobs.map(serializeDoc) } };
}

async function cancelGenerationJob(tenant, jobId) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) return { status: 400, body: { detail: 'Invalid job ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const job = await GenerationJob.findById(jobId);
  if (!job) return { status: 404, body: { detail: 'Generation job not found.' } };
  if (!tenant.isSuperAdmin && job.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };
  job.status = 'cancelled';
  job.finished_at = new Date();
  await job.save();
  return { status: 200, body: { success: true, job: serializeDoc(job) } };
}

async function selectCandidateAsDraft(tenant, jobId, body, actor) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) return { status: 400, body: { detail: 'Invalid job ID.' } };
  const ctx = await resolveCollegeContext(tenant);
  if (!ctx) return { status: 400, body: { detail: 'Institution tenant required.' } };
  const job = await GenerationJob.findById(jobId);
  if (!job) return { status: 404, body: { detail: 'Generation job not found.' } };
  if (!tenant.isSuperAdmin && job.college_id.toString() !== ctx.collegeIdStr) return { status: 403, body: { detail: 'Forbidden.' } };

  const idx = Number(body.candidate_index ?? 0);
  const cand = (job.candidates || [])[idx];
  if (!cand) return { status: 404, body: { detail: 'Candidate schedule not found at specified index.' } };

  const verRes = await createVersion(tenant, {
    name: body.name || `${job.name} (${cand.label || `Candidate ${idx + 1}`})`,
    campus_id: job.scope?.campus_id || null,
    department_id: job.scope?.department_id || null,
    programme_id: job.scope?.programme_id || null,
    term_id: job.scope?.term_id || null,
    section_id: job.scope?.section_id || null,
    change_summary: `Generated draft from solver strategy "${cand.strategy}"`,
  }, actor);
  if (verRes.status >= 300) return verRes;

  const draftId = verRes.body.version.id;
  await TimetableVersion.updateOne(
    { _id: draftId },
    { $set: { generation_job_id: job._id, candidate_label: cand.label, quality_summary: cand.quality } }
  );

  if (Array.isArray(cand.rules) && cand.rules.length > 0) {
    await RecurringScheduleRule.insertMany(cand.rules.map((r) => ({
      college_id: ctx.collegeId,
      timetable_version_id: draftId,
      campus_id: r.campus_id || job.scope?.campus_id || null,
      department_id: r.department_id || job.scope?.department_id || null,
      programme_id: r.programme_id || null,
      term_id: r.term_id || job.scope?.term_id || null,
      section_id: r.section_id || job.scope?.section_id || null,
      subject_id: r.subject_id || null,
      subject_offering_id: r.subject_offering_id || null,
      classroom_id: r.classroom_id || null,
      user_id: r.user_id || 'GENERAL',
      subject: r.subject || 'Subject',
      subject_code: r.subject_code || '',
      teacher_email: r.teacher_email || '',
      room: r.room || '',
      session_type: r.session_type || 'lecture',
      days_of_week: r.days_of_week || ['Monday'],
      start_time: r.start_time || '09:00',
      end_time: r.end_time || '10:00',
      duration_minutes: r.duration_minutes || 60,
      locked: Boolean(r.locked),
      status: 'draft',
      created_by: actor.email,
    })));
  }

  job.selected_candidate_index = idx;
  job.saved_draft_version_id = draftId;
  await job.save();

  return { status: 201, body: { success: true, version: verRes.body.version, rules_saved: (cand.rules || []).length } };
}

module.exports = {
  startGenerationJob,
  getGenerationJob,
  listGenerationJobs,
  cancelGenerationJob,
  selectCandidateAsDraft,
};
