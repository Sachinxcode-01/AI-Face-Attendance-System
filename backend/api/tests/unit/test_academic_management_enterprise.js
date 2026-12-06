'use strict';

process.env.NODE_ENV = 'test';
const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const { spawn } = require('child_process');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const College = require('../../src/models/College');
const User = require('../../src/models/User');
const Campus = require('../../src/models/Campus');
const Department = require('../../src/models/Department');
const Course = require('../../src/models/Course');
const Curriculum = require('../../src/models/Curriculum');
const Subject = require('../../src/models/Subject');
const SubjectOffering = require('../../src/models/SubjectOffering');
const Section = require('../../src/models/Section');
const Classroom = require('../../src/models/Classroom');
const AcademicYear = require('../../src/models/AcademicYear');
const AcademicTerm = require('../../src/models/AcademicTerm');
const AcademicCohort = require('../../src/models/AcademicCohort');
const AcademicCalendarEvent = require('../../src/models/AcademicCalendarEvent');
const Holiday = require('../../src/models/Holiday');
const Timetable = require('../../src/models/Timetable');
const Session = require('../../src/models/Session');
const Attendance = require('../../src/models/Attendance');
const Leave = require('../../src/models/Leave');
const SystemAuditLog = require('../../src/models/SystemAuditLog');
const UserSession = require('../../src/models/UserSession');
const AuthService = require('../../src/services/authService');

const PORT = process.env.TEST_PORT || '8059';
const BASE_URL = process.env.TEST_BASE_URL || `http://127.0.0.1:${PORT}`;

async function request(method, pathUrl, token, body) {
  const res = await fetch(`${BASE_URL}${pathUrl}`, {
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
    try { const r = await fetch(`${BASE_URL}/liveness`); if (r.ok) return; } catch { }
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
      try { require('dns').setServers(['8.8.8.8', '1.1.1.1']); } catch { }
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

  try {
    await waitForServer();
    await connectMongo(process.env.MONGODB_URL || process.env.MONGO_URI);

    const ts = Date.now();
    const colA = await College.create({ name: `AcadColA_${ts}`, code: `ACA${ts}` });
    const colB = await College.create({ name: `AcadColB_${ts}`, code: `ACB${ts}` });

    const admA = `acad_adm_a_${ts}@test.edu`;
    const admB = `acad_adm_b_${ts}@test.edu`;
    const facA = `acad_fac_a_${ts}@test.edu`;
    const stuA = `acad_stu_a_${ts}@test.edu`;

    const [, , teacherDoc] = await User.insertMany([
      { email: admA, full_name: 'Acad Admin A', role: 'admin', college: colA.name, college_id: colA._id.toString() },
      { email: admB, full_name: 'Acad Admin B', role: 'admin', college: colB.name, college_id: colB._id.toString() },
      { email: facA, full_name: 'Prof Acad A', role: 'teacher', college: colA.name, college_id: colA._id.toString(), department: 'CSE' },
      { email: stuA, full_name: 'Stu Acad A', role: 'student', college: colA.name, college_id: colA._id.toString(), department: 'CSE', semester: '1', section: 'A', student_id: `ACSTU${ts}` },
    ]);

    const tokA = AuthService.createAccessToken({ sub: admA, role: 'admin' });
    const tokB = AuthService.createAccessToken({ sub: admB, role: 'admin' });
    const tokFac = AuthService.createAccessToken({ sub: facA, role: 'teacher' });
    const tokStu = AuthService.createAccessToken({ sub: stuA, role: 'student' });

    const createdIds = { courseIds: [] };
    try {
      console.log('🧪 Running Enterprise Academic Structure Management E2E & Security Tests...');

      // 1-2. Campus + Department + cross-tenant block
      const campRes = await request('POST', '/api/v1/admin/academics/campuses', tokA, { name: 'North Campus', code: `NC${ts}` });
      assert.strictEqual(campRes.status, 201);
      const campusId = campRes.body.record.id;

      const deptRes = await request('POST', '/api/v1/admin/academics/departments', tokA, { campus_id: campusId, name: 'Computer Science', code: `CSE${ts}` });
      assert.strictEqual(deptRes.status, 201);
      const deptId = deptRes.body.record.id;

      // Duplicate code check
      const dupDept = await request('POST', '/api/v1/admin/academics/departments', tokA, { name: 'Dup CS', code: `CSE${ts}` });
      assert.strictEqual(dupDept.status, 409);

      // 3-7. Programme -> Subject -> Curriculum Draft -> Validate & Publish (immutable + duplicate draft)
      const progRes = await request('POST', '/api/v1/admin/academics/programmes', tokA, {
        department_id: deptId, name: 'B.E. CSE', code: `BECSE${ts}`, total_semesters: 8,
      });
      assert.strictEqual(progRes.status, 201);
      const progId = progRes.body.record.id;
      createdIds.courseIds.push(progId);

      const subRes = await request('POST', '/api/v1/admin/academics/subjects', tokA, {
        department_id: deptId, course_id: progId, name: 'Algorithms', code: `CS301_${ts}`, semester: 1, category: 'core', credits: 4,
      });
      assert.strictEqual(subRes.status, 201);
      const subId = subRes.body.record.id;

      const curRes = await request('POST', '/api/v1/admin/academics/curricula', tokA, {
        programme_id: progId, name: 'R2026 CSE', version_label: '2026', subjects: [{ subject_id: subId, semester: 1, credits: 4 }],
      });
      assert.strictEqual(curRes.status, 201);
      const curId = curRes.body.record.id;

      const pubCur = await request('POST', `/api/v1/admin/academics/curricula/${curId}/publish`, tokA);
      assert.strictEqual(pubCur.status, 200);
      const mutPub = await request('PATCH', `/api/v1/admin/academics/curricula/${curId}`, tokA, { name: 'Tamper' });
      assert.strictEqual(mutPub.status, 409, 'Published curriculum must be immutable');
      const dupCur = await request('POST', `/api/v1/admin/academics/curricula/${curId}/duplicate`, tokA, { version_label: '2027' });
      assert.strictEqual(dupCur.status, 201);

      // 8-13. Academic Year -> Term -> Cohort -> Classroom -> Section -> Subject Offering
      const yrRes = await request('POST', '/api/v1/admin/academics/academic-years', tokA, { name: `2026-2027-${ts}`, start_date: '2026-07-01', end_date: '2027-05-31' });
      assert.strictEqual(yrRes.status, 201);
      const yrId = yrRes.body.record.id;
      await request('POST', `/api/v1/admin/academics/academic-years/${yrId}/activate`, tokA);

      const termRes = await request('POST', '/api/v1/admin/academics/terms', tokA, {
        academic_year_id: yrId, programme_id: progId, name: 'Semester 1', academic_year: `2026-2027-${ts}`, term_number: 1, start_date: '2026-08-01', end_date: '2026-12-15', status: 'active',
      });
      assert.strictEqual(termRes.status, 201);
      const termId = termRes.body.record.id;

      const cohRes = await request('POST', '/api/v1/admin/academics/cohorts', tokA, {
        programme_id: progId, curriculum_id: curId, term_id: termId, name: 'BE CSE 2026-2030', code: `COH${ts}`, admission_year: 2026, expected_completion_year: 2030,
      });
      assert.strictEqual(cohRes.status, 201);

      const roomRes = await request('POST', '/api/v1/admin/academics/classrooms', tokA, {
        campus_id: campusId, name: 'Lecture Hall 201', room_number: `LH201_${ts}`, capacity: 70,
      });
      assert.strictEqual(roomRes.status, 201);
      const roomId = roomRes.body.record.id;

      const secRes = await request('POST', '/api/v1/admin/academics/sections', tokA, {
        course_id: progId, term_id: termId, classroom_id: roomId, name: 'A', semester: 1, academic_year: `2026-2027-${ts}`, classroom: `LH201_${ts}`,
      });
      assert.strictEqual(secRes.status, 201);
      const secId = secRes.body.record.id;

      const offRes = await request('POST', '/api/v1/admin/academics/offerings', tokA, {
        subject_id: subId, programme_id: progId, academic_year_id: yrId, term_id: termId, section_id: secId, curriculum_id: curId, academic_year: `2026-2027-${ts}`, semester: 1, teacher_email: facA,
      });
      assert.strictEqual(offRes.status, 201);

      // 14. Teacher & Student cross-portal access + QR attendance + historical preservation
      await request('POST', `/api/v1/admin/teachers/${teacherDoc._id}/assign`, tokA, { department: 'CSE', assigned_subjects: ['Algorithms'], assigned_sections: ['A'] });
      const ttOk = await request('POST', '/academic/timetable', tokA, {
        user_id: 'CSE_1_A', subject: 'Algorithms', day: 'Monday', time: '09:00-10:00', room: `LH201_${ts}`, teacher_email: facA,
      });
      assert.strictEqual(ttOk.status, 201);

      // Putting classroom under maintenance blocks new timetable scheduling
      await request('POST', `/api/v1/admin/academics/classrooms/${roomId}/maintenance`, tokA);
      const ttBlocked = await request('POST', '/academic/timetable', tokA, {
        user_id: 'CSE_1_B', subject: 'Algorithms', day: 'Tuesday', time: '10:00-11:00', room: `LH201_${ts}`, teacher_email: facA,
      });
      assert.strictEqual(ttBlocked.status, 409, 'Under-maintenance facility must reject new scheduling (409)');

      // Calendar publish & Holiday sync
      const calRes = await request('POST', '/api/v1/admin/academics/calendar', tokA, {
        campus_id: campusId, title: 'Foundation Holiday', category: 'holiday', start_date: '2026-10-02', end_date: '2026-10-02',
      });
      assert.strictEqual(calRes.status, 201);
      const calPub = await request('POST', `/api/v1/admin/academics/calendar/${calRes.body.record.id}/publish`, tokA);
      assert.strictEqual(calPub.status, 200);

      // Student & Teacher see timetable/holidays
      const stuTt = await request('GET', '/academic/timetable', tokStu);
      assert.strictEqual(stuTt.status, 200);

      // Attendance session + pending leave block term closure
      const sess = await Session.create({ subject: 'Algorithms', teacher_id: facA, qr_code: crypto.randomBytes(32).toString('hex'), is_active: true, status: 'active', college_id: colA._id.toString() });
      const qr = await request('GET', `/sessions/${sess._id}/qr-token`, tokFac);
      const mark = await request('POST', '/attendance/mark', tokStu, { session_id: sess._id.toString(), qr_code: qr.body.token });
      assert.strictEqual(mark.status, 200);

      // Term closure blocked with 409 while active session exists
      const closeBlocked = await request('POST', `/api/v1/admin/academics/terms/${termId}/close`, tokA);
      assert.strictEqual(closeBlocked.status, 409, 'Active open session must block silent term closure');

      // Archiving campus with active departments/classrooms must return 409
      const campArchBlocked = await request('POST', `/api/v1/admin/academics/campuses/${campusId}/archive`, tokA);
      assert.strictEqual(campArchBlocked.status, 409, 'Campus with active departments/classrooms must block unsafe archival');

      // Configuration validation + hierarchy dropdowns + optimistic concurrency check
      const valRes = await request('GET', '/api/v1/admin/academics/validation', tokA);
      assert.strictEqual(valRes.status, 200);
      assert.ok(valRes.body.issues.some((i) => i.category === 'timetable'), 'Validation detects timetable in maintenance room');

      const optsRes = await request('GET', `/api/v1/admin/academics/hierarchy-options?campus_id=${campusId}&department_id=${deptId}`, tokA);
      assert.strictEqual(optsRes.status, 200);
      assert.strictEqual(optsRes.body.programmes.length, 1);

      const staleUpd = await request('PATCH', `/api/v1/admin/academics/departments/${deptId}`, tokA, { name: 'Stale', if_version: 999 });
      assert.strictEqual(staleUpd.status, 409, 'Stale if_version must return 409');

      // Cross-tenant rejection & student RBAC block
      const crossDept = await request('PATCH', `/api/v1/admin/academics/departments/${deptId}`, tokB, { name: 'Hack' });
      assert.strictEqual(crossDept.status, 403);
      const stuBlock = await request('GET', '/api/v1/admin/academics/dashboard', tokStu);
      assert.strictEqual(stuBlock.status, 403);

      // CSV Import formula neutralization & partial error + Export
      const impPrev = await request('POST', '/api/v1/admin/academics/import/preview', tokA, {
        resource_type: 'departments',
        csv_text: `name,code\n=cmd|calc,EVIL\nElectronics,ECE${ts}\n`,
      });
      assert.strictEqual(impPrev.status, 200);
      assert.strictEqual(impPrev.body.valid_count, 1);
      assert.strictEqual(impPrev.body.error_count, 1);

      const expRes = await request('GET', '/api/v1/admin/academics/export?resource_type=departments&format=csv', tokA);
      assert.strictEqual(expRes.status, 200);
      assert.ok(expRes.rawText.includes('Computer Science'));

      console.log('✅ All Enterprise Academic Structure Management E2E, Integrity & Security tests passed!');
    } finally {
      await Timetable.deleteMany({ college_id: colA._id.toString() });
      await Attendance.deleteMany({ student_email: stuA });
      await Session.deleteMany({ teacher_id: facA });
      await Leave.deleteMany({ college_id: colA._id.toString() });
      await Holiday.deleteMany({ college_id: colA._id.toString() });
      await AcademicCalendarEvent.deleteMany({ college_id: colA._id });
      await SubjectOffering.deleteMany({ college_id: colA._id });
      await AcademicCohort.deleteMany({ college_id: colA._id });
      await AcademicTerm.deleteMany({ college_id: colA._id });
      await AcademicYear.deleteMany({ college_id: colA._id });
      await Classroom.deleteMany({ college_id: colA._id });
      await Curriculum.deleteMany({ college_id: colA._id });
      await Subject.deleteMany({ college_id: colA._id });
      await Section.deleteMany({ course_id: { $in: createdIds.courseIds } });
      await Course.deleteMany({ _id: { $in: createdIds.courseIds } });
      await Department.deleteMany({ college_id: colA._id });
      await Campus.deleteMany({ college_id: colA._id });
      await UserSession.deleteMany({ userId: { $in: [admA, admB, facA, stuA] } });
      await User.deleteMany({ email: { $in: [admA, admB, facA, stuA] } });
      await SystemAuditLog.deleteMany({ 'details.college_id': { $in: [colA._id.toString(), colB._id.toString()] } });
      await College.deleteMany({ _id: { $in: [colA._id, colB._id] } });
      await mongoose.disconnect();
    }
  } finally {
    try { proc.kill('SIGTERM'); } catch { }
  }
}

run().catch(async (e) => {
  console.error('❌ Academic Management Test Failed:', e);
  try { await mongoose.disconnect(); } catch { }
  process.exit(1);
});
