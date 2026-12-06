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
const AcademicTerm = require('../../src/models/AcademicTerm');
const AcademicYear = require('../../src/models/AcademicYear');
const Timetable = require('../../src/models/Timetable');
const Session = require('../../src/models/Session');
const SystemAuditLog = require('../../src/models/SystemAuditLog');
const FacultyDepartmentAssignment = require('../../src/models/FacultyDepartmentAssignment');
const FacultySubjectEligibility = require('../../src/models/FacultySubjectEligibility');
const FacultyTeachingAssignment = require('../../src/models/FacultyTeachingAssignment');
const FacultyAvailability = require('../../src/models/FacultyAvailability');
const FacultyWorkloadPolicy = require('../../src/models/FacultyWorkloadPolicy');
const FacultySubstitution = require('../../src/models/FacultySubstitution');
const FacultyTransfer = require('../../src/models/FacultyTransfer');
const AuthService = require('../../src/services/authService');
const nexaRegistry = require('../../src/modules/nexa/tools');

const PORT = process.env.TEST_PORT || '8065';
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

    colA = await College.create({ name: `FacColA_${ts}`, code: `FCA${ts}` });
    colB = await College.create({ name: `FacColB_${ts}`, code: `FCB${ts}` });

    const admA = `fac_adm_a_${ts}@test.edu`;
    const admB = `fac_adm_b_${ts}@test.edu`;
    const mgmtA = `fac_mgmt_a_${ts}@test.edu`;
    const prof1Email = `fac_prof1_${ts}@test.edu`;
    const prof2Email = `fac_prof2_${ts}@test.edu`;
    const coordEmail = `fac_coord_${ts}@test.edu`;
    emails.push(admA, admB, mgmtA, prof1Email, prof2Email, coordEmail);

    const [, , , prof1, prof2, coordUser] = await User.insertMany([
      { email: admA, full_name: 'Fac Admin A', role: 'admin', college: colA.name, college_id: colA._id.toString() },
      { email: admB, full_name: 'Fac Admin B', role: 'admin', college: colB.name, college_id: colB._id.toString() },
      { email: mgmtA, full_name: 'Fac Mgmt A', role: 'management', college: colA.name, college_id: colA._id.toString() },
      { email: prof1Email, full_name: 'Dr. Primary Faculty', role: 'teacher', college: colA.name, college_id: colA._id.toString(), employee_id: `EMP1_${ts}` },
      { email: prof2Email, full_name: 'Prof. Substitute Faculty', role: 'teacher', college: colA.name, college_id: colA._id.toString(), employee_id: `EMP2_${ts}` },
      { email: coordEmail, full_name: 'Coordinator Teacher', role: 'teacher', college: colA.name, college_id: colA._id.toString(), employee_id: `EMP3_${ts}` },
    ]);

    const tokA = AuthService.createAccessToken({ sub: admA, role: 'admin' });
    const tokB = AuthService.createAccessToken({ sub: admB, role: 'admin' });
    const tokMgmt = AuthService.createAccessToken({ sub: mgmtA, role: 'management' });
    const tokProf1 = AuthService.createAccessToken({ sub: prof1Email, role: 'teacher' });
    const tokProf2 = AuthService.createAccessToken({ sub: prof2Email, role: 'teacher' });
    const tokCoord = AuthService.createAccessToken({ sub: coordEmail, role: 'teacher' });

    console.log('🧪 Running Enterprise Faculty Assignment & Workload E2E & Security Tests...');

    const campus = await Campus.create({ college_id: colA._id, name: 'Main Campus', code: `FMC${ts}` });
    const dept1 = await Department.create({ college_id: colA._id, campus_id: campus._id, name: 'Computer Science', code: 'CSE' });
    const dept2 = await Department.create({ college_id: colA._id, campus_id: campus._id, name: 'Data Science', code: 'DS' });
    const progIns = await Course.collection.insertOne({
      department_id: dept1._id, name: `B.Tech CSE ${ts}`, code: `FCSE${ts}`, course_code: `FCSE${ts}`,
      credits: 3, duration_years: 4, total_semesters: 8, status: 'active', version: 1, created_at: new Date(), updated_at: new Date(),
    });
    const prog = await Course.findById(progIns.insertedId);
    const ay = await AcademicYear.create({ college_id: colA._id, name: `2026-2027-${ts}`, start_date: new Date('2026-08-01'), end_date: new Date('2027-06-01'), status: 'active' });
    const term1 = await AcademicTerm.create({ college_id: colA._id, academic_year_id: ay._id, academic_year: ay.name, name: 'Sem 3', term_number: 3, start_date: new Date('2026-08-01'), end_date: new Date('2026-12-20'), status: 'active' });
    const secA = await Section.create({ course_id: prog._id, campus_id: campus._id, name: 'A', semester: 3, academic_year: ay.name, capacity: 60 });
    const subDS = await Subject.create({ college_id: colA._id, department_id: dept1._id, name: 'Data Structures', code: `DS_${ts}`, semester: 3, theory_hours: 3, practical_hours: 2 });
    const subLab = await Subject.create({ college_id: colA._id, department_id: dept1._id, name: 'Systems Lab', code: `LAB_${ts}`, semester: 3, theory_hours: 0, practical_hours: 2 });
    const offDS = await SubjectOffering.create({ college_id: colA._id, subject_id: subDS._id, programme_id: prog._id, term_id: term1._id, section_id: secA._id, semester: 3 });

    // 1. RBAC & Cross-Tenant Isolation + HOD Appointment without Escalating Admin Role
    const mgmtDenied = await reqJson('POST', `/api/v1/admin/faculty/${prof1._id}/departments`, tokMgmt, { department_id: dept1._id, role_type: 'hod' });
    assert.strictEqual(mgmtDenied.status, 403, 'Management cannot appoint HOD');
    const crossDept = await reqJson('POST', `/api/v1/admin/faculty/${prof1._id}/departments`, tokB, { department_id: dept1._id });
    assert.strictEqual(crossDept.status, 403, 'Cross-tenant department assignment rejected');

    const hodAppt = await reqJson('POST', `/api/v1/admin/faculty/${prof1._id}/departments`, tokA, {
      department_id: dept1._id, campus_id: campus._id, is_primary: true, role_type: 'hod', reason: 'Department chair term',
    });
    assert.strictEqual(hodAppt.status, 201);
    const deptAfterHod = await Department.findById(dept1._id).lean();
    assert.strictEqual(deptAfterHod.hod_email, prof1Email);
    const prof1AfterHod = await User.findById(prof1._id).lean();
    assert.strictEqual(prof1AfterHod.role, 'teacher', 'HOD appointment must NOT escalate User.role to admin');

    // 2. Subject Eligibility Gate & Workload Policy Enforcement
    const eligGrant = await reqJson('POST', `/api/v1/admin/faculty/${prof1._id}/eligibility`, tokA, {
      subject_id: subDS._id, category: 'core', qualification_note: 'PhD Algorithms',
    });
    assert.strictEqual(eligGrant.status, 201);

    const ineligibleAssign = await reqJson('POST', `/api/v1/admin/faculty/${prof2._id}/assignments`, tokA, {
      subject_id: subDS._id, subject_offering_id: offDS._id, section_id: secA._id, responsibility: 'primary_lecturer', weekly_hours: 4,
    });
    assert.strictEqual(ineligibleAssign.status, 409, 'Teacher lacking configured subject eligibility must be blocked without override');

    const polRes = await reqJson('POST', '/api/v1/admin/faculty/policies', tokA, {
      name: 'Standard Limit 10h', standard_weekly_hours: 8, max_weekly_hours: 10, min_weekly_hours: 2, daily_limit_hours: 6, admin_responsibility_hours: 2, publish: true,
    });
    assert.strictEqual(polRes.status, 201);

    const assignOk = await reqJson('POST', `/api/v1/admin/faculty/${prof1._id}/assignments`, tokA, {
      department_id: dept1._id, subject_id: subDS._id, subject_offering_id: offDS._id, section_id: secA._id, responsibility: 'primary_lecturer', weekly_hours: 4,
    });
    assert.strictEqual(assignOk.status, 201);
    const assignId = assignOk.body.assignment.id;

    // Duplicate assignment check (409) & Max Workload breach (2 + 4 + 6 = 12 > 10 -> 409)
    const dupAssign = await reqJson('POST', `/api/v1/admin/faculty/${prof1._id}/assignments`, tokA, {
      department_id: dept1._id, subject_id: subDS._id, subject_offering_id: offDS._id, section_id: secA._id, responsibility: 'primary_lecturer', weekly_hours: 4,
    });
    assert.strictEqual(dupAssign.status, 409);

    const overMaxAssign = await reqJson('POST', `/api/v1/admin/faculty/${prof1._id}/assignments`, tokA, {
      department_id: dept1._id, subject_id: subLab._id, section_id: secA._id, responsibility: 'lab_instructor', weekly_hours: 6,
    });
    assert.strictEqual(overMaxAssign.status, 409, 'Workload policy maximum must reject overload');

    // 3. Deterministic Duration Workload Calculation & Availability -> Timetable Conflict
    await Timetable.create({
      college_id: colA._id.toString(), user_id: `CSE_3_A_${ts}`, subject: subDS.name, day: 'Monday', time: '09:00-11:00',
      teacher_email: prof1Email, session_type: 'lab', academic_year: ay.name, status: 'published',
    });
    await Timetable.create({
      college_id: colA._id.toString(), user_id: `CSE_3_A_C_${ts}`, subject: subDS.name, day: 'Tuesday', time: '09:00-10:00',
      teacher_email: prof1Email, session_type: 'lecture', is_cancelled: true, academic_year: ay.name, status: 'published',
    });
    const wlRes = await reqJson('GET', `/api/v1/admin/faculty/${prof1._id}/workload`, tokA);
    assert.strictEqual(wlRes.status, 200);
    assert.strictEqual(wlRes.body.workload.practical_scheduled_hours, 2, '2h Monday lab slot calculated accurately');
    assert.strictEqual(wlRes.body.workload.cancelled_scheduled_hours, 1, 'Cancelled session tracked separately, excluded from scheduled active');

    const availPut = await reqJson('PUT', `/api/v1/admin/faculty/${prof1._id}/availability`, tokA, {
      working_days: ['Mon', 'Tue', 'Wed', 'Thu'],
      unavailable_slots: [{ day: 'Wed', start_time: '14:00', end_time: '16:00' }],
    });
    assert.strictEqual(availPut.status, 200);

    const badTt = await reqJson('POST', '/api/academic/timetable', tokA, {
      user_id: `CSE_3_B_${ts}`, subject: subDS.name, day: 'Friday', time: '10:00-11:00', teacher_email: prof1Email,
    });
    assert.strictEqual(badTt.status, 409, 'Scheduling outside working days blocked with 409');

    // 4. Explainable Recommendations
    const recRes = await reqJson('POST', '/api/v1/admin/faculty/recommendations', tokA, {
      subject_id: subDS._id, day: 'Wednesday', time: '10:00-11:00',
    });
    assert.strictEqual(recRes.status, 200);
    assert.strictEqual(recRes.body.advisory_only, true);
    assert(recRes.body.recommendations.find((r) => r.faculty_email === prof1Email && r.eligible === true));

    // 5. Real-time Session Authority: Coordinator-only denied, Lecturer allowed, Substitute allowed only during approved window, Revoked denied
    const coordAssign = await reqJson('POST', `/api/v1/admin/faculty/${coordUser._id}/assignments`, tokA, {
      section_id: secA._id, responsibility: 'class_coordinator',
    });
    assert.strictEqual(coordAssign.status, 201);
    const coordStart = await reqJson('POST', '/api/sessions/start', tokCoord, { subject: subDS.name, section: 'A' });
    assert.strictEqual(coordStart.status, 403, 'Class coordinator appointment alone does not grant teaching session creation');

    const prof1Start = await reqJson('POST', '/api/sessions/start', tokProf1, { subject: subDS.name, section: 'A' });
    assert.strictEqual(prof1Start.status, 200, `Authorised lecturer start failed: ${prof1Start.rawText}`);

    // Substitute preview + confirm for today -> grants session start without altering prof1's original assignment
    const todayIso = new Date().toISOString().slice(0, 10);
    const subPrev = await reqJson('POST', '/api/v1/admin/faculty/substitutions/preview', tokA, {
      original_faculty_id: prof1._id, substitute_faculty_id: prof2._id, subject_name: subDS.name,
      substitute_date: todayIso, start_time: '12:00', end_time: '13:00', reason: 'Faculty conference',
    });
    assert.strictEqual(subPrev.status, 200);
    assert.strictEqual(subPrev.body.compatible, true);

    const subConf = await reqJson('POST', '/api/v1/admin/faculty/substitutions/confirm', tokA, {
      original_faculty_id: prof1._id, substitute_faculty_id: prof2._id, subject_name: subDS.name, section_id: secA._id,
      substitute_date: todayIso, start_time: '12:00', end_time: '13:00', reason: 'Faculty conference',
    });
    assert.strictEqual(subConf.status, 201);
    const prof2Start = await reqJson('POST', '/api/sessions/start', tokProf2, { subject: subDS.name });
    assert.strictEqual(prof2Start.status, 200, 'Approved substitute teacher allowed to start session today');

    await reqJson('POST', `/api/v1/admin/faculty/substitutions/${subConf.body.substitution.id}/cancel`, tokA, { reason: 'Ended' });
    const prof2Cancelled = await reqJson('POST', '/api/sessions/start', tokProf2, { subject: 'Systems Lab' });
    assert.strictEqual(prof2Cancelled.status, 403, 'Cancelled substitute loses session authority immediately');

    // 6. Dependencies Inspection + Replace & Revoke + Transfer + Timeline + Dashboard + Nexa Tool
    const depCheck = await reqJson('GET', `/api/v1/admin/faculty/assignments/${assignId}/dependencies`, tokA);
    assert.strictEqual(depCheck.status, 200);
    assert.strictEqual(depCheck.body.safe_to_delete, false);

    const revAssign = await reqJson('POST', `/api/v1/admin/faculty/assignments/${assignId}/revoke`, tokA, { reason: 'Term reassignment' });
    assert.strictEqual(revAssign.status, 200);
    const prof1Revoked = await reqJson('POST', '/api/sessions/start', tokProf1, { subject: 'Compiler Design' });
    assert.strictEqual(prof1Revoked.status, 403, 'Revoked teacher cannot start unrelated subject sessions');

    const trConf = await reqJson('POST', '/api/v1/admin/faculty/transfers/confirm', tokA, {
      faculty_user_id: prof2._id, to_department_id: dept2._id, reason: 'Inter-department mobility',
    });
    assert.strictEqual(trConf.status, 200);

    const histRes = await reqJson('GET', `/api/v1/admin/faculty/${prof1._id}/history`, tokA);
    assert.strictEqual(histRes.status, 200);
    assert(histRes.body.timeline.length >= 2);

    const dashRes = await reqJson('GET', '/api/v1/admin/faculty/dashboard', tokA);
    assert.strictEqual(dashRes.status, 200);
    assert(dashRes.body.metrics.total_active_faculty >= 3);

    const nexaRes = await nexaRegistry.execute('get_faculty_workload_summary', { facultyEmail: prof1Email }, { userEmail: admA, userRole: 'admin' });
    assert.strictEqual(nexaRes.ok, true);
    assert.strictEqual(nexaRes.data.available, true);

    console.log('✅ All Enterprise Faculty Assignment & Workload E2E, Security & Conflict tests passed!');
  } finally {
    try {
      if (colA) {
        const cid = colA._id;
        await Promise.all([
          Session.deleteMany({ college_id: cid.toString() }),
          Timetable.deleteMany({ college_id: cid.toString() }),
          FacultyTransfer.deleteMany({ college_id: cid }),
          FacultySubstitution.deleteMany({ college_id: cid }),
          FacultyWorkloadPolicy.deleteMany({ college_id: cid }),
          FacultyAvailability.deleteMany({ college_id: cid }),
          FacultyTeachingAssignment.deleteMany({ college_id: cid }),
          FacultySubjectEligibility.deleteMany({ college_id: cid }),
          FacultyDepartmentAssignment.deleteMany({ college_id: cid }),
          SubjectOffering.deleteMany({ college_id: cid }),
          Subject.deleteMany({ college_id: cid }),
          Section.deleteMany({ academic_year: { $regex: String(ts) } }),
          AcademicTerm.deleteMany({ college_id: cid }),
          AcademicYear.deleteMany({ college_id: cid }),
          Course.deleteMany({ code: `FCSE${ts}` }),
          Department.deleteMany({ college_id: cid }),
          Campus.deleteMany({ college_id: cid }),
          UserSession.deleteMany({ userId: { $in: emails } }),
          User.deleteMany({ email: { $in: emails } }),
          SystemAuditLog.deleteMany({ 'details.college_id': { $in: [colA._id.toString(), colB?._id?.toString()] } }),
        ]);
      }
      await College.deleteMany({ _id: { $in: [colA?._id, colB?._id].filter(Boolean) } });
      await mongoose.disconnect();
    } catch {}
    try { proc.kill('SIGTERM'); } catch {}
  }
}

run().catch(async (err) => {
  console.error('❌ Faculty Enterprise Test Failed:', err);
  try { await mongoose.disconnect(); } catch {}
  process.exit(1);
});
