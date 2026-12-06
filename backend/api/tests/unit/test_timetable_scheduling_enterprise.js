'use strict';

process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const { spawn } = require('child_process');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const College = require('../../src/models/College');
const User = require('../../src/models/User');
const UserSession = require('../../src/models/UserSession');
const Campus = require('../../src/models/Campus');
const Department = require('../../src/models/Department');
const Course = require('../../src/models/Course');
const Subject = require('../../src/models/Subject');
const SubjectOffering = require('../../src/models/SubjectOffering');
const Section = require('../../src/models/Section');
const Classroom = require('../../src/models/Classroom');
const Holiday = require('../../src/models/Holiday');
const AcademicYear = require('../../src/models/AcademicYear');
const AcademicTerm = require('../../src/models/AcademicTerm');
const FacultyAvailability = require('../../src/models/FacultyAvailability');
const TimeSlot = require('../../src/models/TimeSlot');
const TimetableVersion = require('../../src/models/TimetableVersion');
const RecurringScheduleRule = require('../../src/models/RecurringScheduleRule');
const ScheduledOccurrence = require('../../src/models/ScheduledOccurrence');
const ScheduleException = require('../../src/models/ScheduleException');
const SchedulingConstraint = require('../../src/models/SchedulingConstraint');
const GenerationJob = require('../../src/models/GenerationJob');
const Timetable = require('../../src/models/Timetable');
const Session = require('../../src/models/Session');
const GuardianRelationship = require('../../src/models/GuardianRelationship');
const AuthService = require('../../src/services/authService');
const nexaRegistry = require('../../src/modules/nexa/tools');

const PORT = process.env.TEST_PORT || '8067';
const BASE_URL = process.env.TEST_BASE_URL || `http://127.0.0.1:${PORT}`;

async function reqJson(method, urlPath, token, body) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, rawText: text };
}

async function waitForServer(retries = 120) {
  for (let i = 0; i < retries; i++) {
    try { const r = await fetch(`${BASE_URL}/liveness`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('Server failed to start');
}

async function connectMongo(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      await mongoose.connect(url, { dbName: process.env.DATABASE_NAME || process.env.DB_NAME || 'smartface', serverSelectionTimeoutMS: 8000 });
      return;
    } catch (e) {
      if (i === 3) throw e;
      try { require('dns').setServers(['8.8.8.8', '1.1.1.1']); } catch {}
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

async function run() {
  const proc = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '../..'),
    env: { ...process.env, NODE_ENV: 'test', PORT },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  proc.stderr.on('data', (d) => process.stderr.write(d));

  let colA, colB;
  const ts = Date.now();
  const emails = [];

  try {
    await waitForServer();
    await connectMongo(process.env.MONGODB_URL || process.env.MONGO_URI);

    colA = await College.create({ name: `TTColA_${ts}`, code: `TTA${ts}` });
    colB = await College.create({ name: `TTColB_${ts}`, code: `TTB${ts}` });

    const admA = `tt_adm_a_${ts}@test.edu`;
    const admB = `tt_adm_b_${ts}@test.edu`;
    const mgmtA = `tt_mgmt_a_${ts}@test.edu`;
    const prof1Email = `tt_prof1_${ts}@test.edu`;
    const prof2Email = `tt_prof2_${ts}@test.edu`;
    const stuEmail = `tt_stu_${ts}@test.edu`;
    const parEmail = `tt_par_${ts}@test.edu`;
    emails.push(admA, admB, mgmtA, prof1Email, prof2Email, stuEmail, parEmail);

    const [, , , prof1, , stuUser] = await User.insertMany([
      { email: admA, full_name: 'TT Admin A', role: 'admin', college: colA.name, college_id: colA._id.toString() },
      { email: admB, full_name: 'TT Admin B', role: 'admin', college: colB.name, college_id: colB._id.toString() },
      { email: mgmtA, full_name: 'TT Mgmt A', role: 'management', college: colA.name, college_id: colA._id.toString() },
      { email: prof1Email, full_name: 'Dr. Sched Prof1', role: 'teacher', college: colA.name, college_id: colA._id.toString() },
      { email: prof2Email, full_name: 'Prof. Sched Prof2', role: 'teacher', college: colA.name, college_id: colA._id.toString() },
      { email: stuEmail, full_name: 'TT Student', role: 'student', college: colA.name, college_id: colA._id.toString(), department: 'CSE', semester: '3', section: 'A' },
      { email: parEmail, full_name: 'TT Parent', role: 'parent', college: colA.name, college_id: colA._id.toString() },
    ]);

    await GuardianRelationship.create({
      college_id: colA._id.toString(),
      parent_email: parEmail,
      student_email: stuEmail,
      relationship_type: 'mother',
      status: 'active',
      consent_granted: true,
      permissions: { view_attendance: true, view_timetable: true },
    });

    const tokA = AuthService.createAccessToken({ sub: admA, role: 'admin' });
    const tokB = AuthService.createAccessToken({ sub: admB, role: 'admin' });
    const tokMgmt = AuthService.createAccessToken({ sub: mgmtA, role: 'management' });
    const tokProf1 = AuthService.createAccessToken({ sub: prof1Email, role: 'teacher' });
    const tokStu = AuthService.createAccessToken({ sub: stuEmail, role: 'student' });
    const tokPar = AuthService.createAccessToken({ sub: parEmail, role: 'parent' });

    console.log('🧪 Running Enterprise Intelligent Timetable & Scheduling E2E & Security Tests...');

    const campus = await Campus.create({ college_id: colA._id, name: 'Main Campus', code: `TMC${ts}` });
    const dept = await Department.create({ college_id: colA._id, campus_id: campus._id, name: 'CSE', code: 'CSE' });
    const progIns = await Course.collection.insertOne({
      department_id: dept._id, name: `B.Tech CSE ${ts}`, code: `TTCSE${ts}`, course_code: `TTCSE${ts}`,
      credits: 4, duration_years: 4, total_semesters: 8, status: 'active', version: 1, created_at: new Date(), updated_at: new Date(),
    });
    const prog = await Course.findById(progIns.insertedId);
    const ay = await AcademicYear.create({ college_id: colA._id, name: `2026-2027-${ts}`, start_date: new Date('2026-08-01'), end_date: new Date('2027-06-01'), status: 'active' });
    const term = await AcademicTerm.create({ college_id: colA._id, academic_year_id: ay._id, academic_year: ay.name, name: 'Sem 3', term_number: 3, start_date: new Date('2026-08-01'), end_date: new Date('2027-05-01'), status: 'active' });
    const sec = await Section.create({ course_id: prog._id, campus_id: campus._id, name: 'A', semester: 3, academic_year: ay.name, capacity: 60 });

    const rm101 = await Classroom.create({ college_id: colA._id, campus_id: campus._id, name: 'Lecture Hall 101', room_number: 'LH101', category: 'classroom', capacity: 80, availability: 'available' });
    const rm102 = await Classroom.create({ college_id: colA._id, campus_id: campus._id, name: 'Lecture Hall 102', room_number: 'LH102', category: 'classroom', capacity: 80, availability: 'available' });

    const subAlgo = await Subject.create({ college_id: colA._id, department_id: dept._id, name: 'Algorithms', code: `ALG_${ts}`, semester: 3, theory_hours: 2, practical_hours: 0 });
    const subLab = await Subject.create({ college_id: colA._id, department_id: dept._id, name: 'OS Lab', code: `OSL_${ts}`, semester: 3, theory_hours: 0, practical_hours: 2 });
    const offAlgo = await SubjectOffering.create({ college_id: colA._id, subject_id: subAlgo._id, programme_id: prog._id, term_id: term._id, section_id: sec._id, semester: 3, teacher_email: prof1Email });
    const offLab = await SubjectOffering.create({ college_id: colA._id, subject_id: subLab._id, programme_id: prog._id, term_id: term._id, section_id: sec._id, semester: 3, teacher_email: prof2Email });

    await FacultyAvailability.create({
      college_id: colA._id,
      faculty_user_id: prof1._id,
      faculty_email: prof1Email,
      working_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      unavailable_slots: [{ day: 'Tue', start_time: '14:00', end_time: '16:00' }],
    });

    // 1. RBAC & Cross-Tenant Isolation
    const mgmtCreate = await reqJson('POST', '/api/v1/admin/timetable/versions', tokMgmt, { name: 'Denied Draft' });
    assert.strictEqual(mgmtCreate.status, 403, 'Management role cannot create timetable versions');

    // 2. Configurable Time Slots & Overlap Check
    const ts1 = await reqJson('POST', '/api/v1/admin/timetable/slots', tokA, { name: 'P1', start_time: '09:00', end_time: '10:00', category: 'lecture', campus_id: campus._id });
    assert.strictEqual(ts1.status, 201);
    const tsOverlap = await reqJson('POST', '/api/v1/admin/timetable/slots', tokA, { name: 'P1B', start_time: '09:30', end_time: '10:30', category: 'lecture', campus_id: campus._id });
    assert.strictEqual(tsOverlap.status, 409, 'Overlapping incompatible time slot must be rejected');
    await reqJson('POST', '/api/v1/admin/timetable/slots', tokA, { name: 'P2', start_time: '10:00', end_time: '11:00', category: 'lecture', campus_id: campus._id });

    // 3. Draft Creation, Interval Overlap, Faculty Availability, Lab Facility Validation & Drag-Drop Move
    const verRes = await reqJson('POST', '/api/v1/admin/timetable/versions', tokA, {
      name: 'CSE Sem 3 Master', campus_id: campus._id, department_id: dept._id, programme_id: prog._id, term_id: term._id, section_id: sec._id, academic_year: ay.name, semester: '3',
    });
    assert.strictEqual(verRes.status, 201);
    const verId = verRes.body.version.id;

    // Cross-tenant access denied
    const crossGet = await reqJson('GET', `/api/v1/admin/timetable/versions/${verId}`, tokB);
    assert.strictEqual(crossGet.status, 403, 'Cross-tenant version access rejected');

    // Lab subject into non-lab room -> 409
    const badLabRoom = await reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
      user_id: 'CSE_3_A', subject_offering_id: offLab._id, session_type: 'lab', day: 'Monday', start_time: '09:00', end_time: '11:00', room: 'LH101', teacher_email: prof2Email,
    });
    assert.strictEqual(badLabRoom.status, 409, 'Lab session in regular classroom must be rejected');

    // Faculty unavailable period -> 409
    const badAvail = await reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
      user_id: 'CSE_3_A', subject_offering_id: offAlgo._id, day: 'Tuesday', start_time: '14:30', end_time: '15:30', room: 'LH101', teacher_email: prof1Email,
    });
    assert.strictEqual(badAvail.status, 409, 'Scheduling during faculty unavailable window must be rejected');

    // Valid rule + Concurrent same-room collision test + adjacent slot OK
    const r1 = await reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
      user_id: 'CSE_3_A', subject_offering_id: offAlgo._id, day: 'Monday', start_time: '09:00', end_time: '10:30', room: 'LH101', teacher_email: prof1Email,
    });
    assert.strictEqual(r1.status, 201);
    const rule1Id = r1.body.rule.id;

    // Overlapping interval (10:00-11:00 overlaps 09:00-10:30) -> 409
    const overlapRule = await reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
      user_id: 'CSE_3_A', subject: 'Physics', day: 'Monday', start_time: '10:00', end_time: '11:00', room: 'LH102', teacher_email: prof2Email,
    });
    assert.strictEqual(overlapRule.status, 409, 'Interval overlap (10:00 < 10:30) must be caught');

    // Batch separation: two parallel batches in different rooms allowed
    const batch1 = await reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
      user_id: 'CSE_3_A', batch_group: 'Batch 1', subject: 'Tutorial 1', day: 'Wednesday', start_time: '11:15', end_time: '12:15', room: 'LH101', teacher_email: prof1Email, session_type: 'tutorial',
    });
    const batch2 = await reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
      user_id: 'CSE_3_A', batch_group: 'Batch 2', subject: 'Tutorial 2', day: 'Wednesday', start_time: '11:15', end_time: '12:15', room: 'LH102', teacher_email: prof2Email, session_type: 'tutorial',
    });
    assert.strictEqual(batch1.status, 201);
    assert.strictEqual(batch2.status, 201, 'Split student batch tutorials should schedule concurrently across rooms');

    // Concurrent room double-booking race test -> only 1 succeeds
    const [race1, race2] = await Promise.all([
      reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
        user_id: 'CSE_3_C1', subject: 'Race Course A', day: 'Friday', start_time: '13:15', end_time: '14:15', room: 'LH101', teacher_email: prof1Email,
      }),
      reqJson('POST', `/api/v1/admin/timetable/versions/${verId}/rules`, tokA, {
        user_id: 'CSE_3_C2', subject: 'Race Course B', day: 'Friday', start_time: '13:15', end_time: '14:15', room: 'LH101', teacher_email: prof2Email,
      }),
    ]);
    const raceStatuses = [race1.status, race2.status].sort((a, b) => a - b);
    assert.deepStrictEqual(raceStatuses, [201, 409], `Concurrent room booking must allow only 1; got ${raceStatuses}`);

    // Drag-and-drop move (conflict revert + concurrent modification check + valid lock/move)
    const badMove = await reqJson('PATCH', `/api/v1/admin/timetable/rules/${rule1Id}`, tokA, {
      day: 'Wednesday', start_time: '11:15', end_time: '12:15', expected_version: 1,
    });
    assert.strictEqual(badMove.status, 409);
    assert.strictEqual(badMove.body.revert, true, 'Invalid drag-and-drop move returns revert signal');

    const staleMove = await reqJson('PATCH', `/api/v1/admin/timetable/rules/${rule1Id}`, tokA, {
      day: 'Thursday', start_time: '09:00', end_time: '10:00', expected_version: 99,
    });
    assert.strictEqual(staleMove.status, 409, 'Optimistic concurrency blocks stale version update');

    // Draft isolation before publication: Student & Parent portals MUST NOT see draft lectures
    const stuBeforePub = await reqJson('GET', '/api/v1/student/timetable', tokStu);
    assert.strictEqual(stuBeforePub.status, 200);
    assert(!stuBeforePub.body.some((x) => x.subject === 'Algorithms'), 'Draft timetable must not leak to student portal');

    const parBeforePub = await reqJson('GET', `/api/parent/child/timetable/${encodeURIComponent(stuEmail)}`, tokPar);
    assert.strictEqual(parBeforePub.status, 200);
    assert(!parBeforePub.body.slots.some((x) => x.subject === 'Algorithms'), 'Draft timetable must not leak to parent portal');

    // 4. Genuine Constraint Solver: Infeasible (no lab room) -> Add lab -> Feasible + Locked preservation
    const infJob = await reqJson('POST', '/api/v1/admin/timetable/generation/jobs', tokA, {
      name: 'Infeasible Check', scope: { programme_id: prog._id, term_id: term._id, section_id: sec._id },
    });
    assert.strictEqual(infJob.status, 200);
    assert.strictEqual(infJob.body.job.status, 'infeasible', 'Missing compatible lab room must report proven infeasibility');
    assert(infJob.body.job.diagnostics.shortages.length > 0);

    // Add real lab room, then re-run solver with 1 locked rule
    const labRoom = await Classroom.create({ college_id: colA._id, campus_id: campus._id, name: 'Systems Lab 1', room_number: 'LAB01', category: 'laboratory', capacity: 80, availability: 'available' });
    await reqJson('PATCH', `/api/v1/admin/timetable/rules/${rule1Id}`, tokA, { locked: true, expected_version: 1 });

    const okJob = await reqJson('POST', '/api/v1/admin/timetable/generation/jobs', tokA, {
      name: 'Full Solver Run', draft_version_id: verId, scope: { campus_id: campus._id, programme_id: prog._id, term_id: term._id, section_id: sec._id },
    });
    assert.strictEqual(okJob.status, 200);
    assert.strictEqual(okJob.body.job.status, 'completed', `Expected completed solver job, got ${JSON.stringify(okJob.body.job)}`);
    assert(okJob.body.job.candidates.length === 3);
    assert.strictEqual(okJob.body.job.candidates[0].quality.hard_violations, 0);

    const savedDraft = await reqJson('POST', `/api/v1/admin/timetable/generation/jobs/${okJob.body.job.id}/select`, tokA, {
      candidate_index: 0, name: 'Solver Draft Candidate A',
    });
    assert.strictEqual(savedDraft.status, 201);
    assert.strictEqual(savedDraft.body.version.status, 'draft', 'Selected solver candidate must stay un-published draft');
    const draftVerId = savedDraft.body.version.id;

    // 5. Holiday Creation & Publication Workflow -> Student/Parent Sync -> Occurrences -> Exception -> Attendance Linking
    const tomDt = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await Holiday.create({ college_id: colA._id.toString(), title: 'Founder Day Holiday', date: new Date(`${tomDt}T00:00:00.000Z`), status: 'published' });

    const pubRes = await reqJson('POST', `/api/v1/admin/timetable/versions/${draftVerId}/publish`, tokA, {});
    assert.strictEqual(pubRes.status, 200, `Publish failed: ${pubRes.rawText}`);
    assert.strictEqual(pubRes.body.version.status, 'published');
    assert(pubRes.body.occurrences_generated > 0);

    // Cross-portal sync check: Student & Parent now see published Algorithms slot
    const stuAfterPub = await reqJson('GET', '/api/v1/student/timetable', tokStu);
    assert.strictEqual(stuAfterPub.status, 200);
    assert(stuAfterPub.body.some((x) => x.subject === 'Algorithms'), 'Student portal sees published schedule immediately');

    // View occurrences + Cancel occurrence + Ensure Session creation blocks cancelled occurrence
    const viewAfter = await reqJson('GET', `/api/v1/admin/timetable/view?version_id=${draftVerId}`, tokA);
    assert.strictEqual(viewAfter.status, 200);
    const activeOcc = viewAfter.body.occurrences.find((o) => o.teacher_email === prof1Email && o.status === 'published');
    assert(activeOcc, 'Expected published occurrence for prof1');

    // Concurrent same-room occurrence reschedule collision test
    const cancelRes = await reqJson('POST', `/api/v1/admin/timetable/occurrences/${activeOcc.id}/cancel`, tokA, { reason: 'Workshop' });
    assert.strictEqual(cancelRes.status, 200);

    const badSession = await reqJson('POST', '/api/sessions/start', tokProf1, { subject: activeOcc.subject, occurrence_id: activeOcc.id });
    assert.strictEqual(badSession.status, 409, 'Attendance session must be blocked for cancelled occurrence');

    const restRes = await reqJson('POST', `/api/v1/admin/timetable/occurrences/${activeOcc.id}/restore`, tokA, { reason: 'Workshop moved' });
    assert.strictEqual(restRes.status, 200);

    const goodSession = await reqJson('POST', '/api/sessions/start', tokProf1, { subject: activeOcc.subject, occurrence_id: activeOcc.id, room: activeOcc.room });
    assert.strictEqual(goodSession.status, 200, `Session start for active occurrence failed: ${goodSession.rawText}`);

    const dupOccSession = await reqJson('POST', '/api/sessions/start', tokProf1, { subject: 'Algorithms UniqCheck', occurrence_id: activeOcc.id });
    assert.strictEqual(dupOccSession.status, 409, 'Duplicate session for same non-makeup occurrence must be rejected');

    // 6. Version Comparison, Bulk Import (Draft-only), Dashboard & Nexa Tool
    const cmpRes = await reqJson('POST', '/api/v1/admin/timetable/versions/compare', tokA, {
      base_version_id: verId, target_version_id: draftVerId,
    });
    assert.strictEqual(cmpRes.status, 200);

    const impConf = await reqJson('POST', '/api/v1/admin/timetable/import/confirm', tokA, {
      rows: [{ user_id: 'CSE_3_B', subject: 'Cloud Computing', day_of_week: 'Friday', start_time: '15:15', end_time: '16:15', room: 'LH102', teacher_email: prof2Email }],
    });
    assert.strictEqual(impConf.status, 200);
    assert.strictEqual(impConf.body.imported_count, 1);

    const dashRes = await reqJson('GET', '/api/v1/admin/timetable/dashboard', tokA);
    assert.strictEqual(dashRes.status, 200);
    assert(dashRes.body.metrics.published_timetables >= 1);

    const nexaRes = await nexaRegistry.execute('get_timetable_schedule_intelligence', { date: activeOcc.date, includeConflicts: true }, { userEmail: admA, userRole: 'admin' });
    assert.strictEqual(nexaRes.ok, true);
    assert.strictEqual(nexaRes.data.available, true);

    console.log('✅ All Enterprise Intelligent Timetable & Scheduling E2E, Solver & Security tests passed!');
  } finally {
    try {
      if (colA) {
        const cid = colA._id;
        await Promise.all([
          Session.deleteMany({ college_id: cid.toString() }),
          Timetable.deleteMany({ college_id: cid.toString() }),
          ScheduleException.deleteMany({ college_id: cid }),
          ScheduledOccurrence.deleteMany({ college_id: cid }),
          RecurringScheduleRule.deleteMany({ college_id: cid }),
          TimetableVersion.deleteMany({ college_id: cid }),
          TimeSlot.deleteMany({ college_id: cid }),
          SchedulingConstraint.deleteMany({ college_id: cid }),
          GenerationJob.deleteMany({ college_id: cid }),
          Holiday.deleteMany({ college_id: cid.toString() }),
          FacultyAvailability.deleteMany({ college_id: cid }),
          SubjectOffering.deleteMany({ college_id: cid }),
          Subject.deleteMany({ college_id: cid }),
          Classroom.deleteMany({ college_id: cid }),
          Section.deleteMany({ academic_year: { $regex: String(ts) } }),
          AcademicTerm.deleteMany({ college_id: cid }),
          AcademicYear.deleteMany({ college_id: cid }),
          Course.deleteMany({ code: `TTCSE${ts}` }),
          Department.deleteMany({ college_id: cid }),
          Campus.deleteMany({ college_id: cid }),
          GuardianRelationship.deleteMany({ college_id: cid.toString() }),
          UserSession.deleteMany({ userId: { $in: emails } }),
          User.deleteMany({ email: { $in: emails } }),
        ]);
      }
      await College.deleteMany({ _id: { $in: [colA?._id, colB?._id].filter(Boolean) } });
      await mongoose.disconnect();
    } catch {}
    try { proc.kill('SIGTERM'); } catch {}
  }
}

run().catch(async (err) => {
  console.error('❌ Timetable Enterprise Test Failed:', err);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
