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
const Curriculum = require('../../src/models/Curriculum');
const Subject = require('../../src/models/Subject');
const SubjectOffering = require('../../src/models/SubjectOffering');
const Section = require('../../src/models/Section');
const AcademicYear = require('../../src/models/AcademicYear');
const AcademicTerm = require('../../src/models/AcademicTerm');
const AcademicCohort = require('../../src/models/AcademicCohort');
const Session = require('../../src/models/Session');
const Attendance = require('../../src/models/Attendance');
const Invitation = require('../../src/models/Invitation');
const StudentAdmission = require('../../src/models/StudentAdmission');
const AcademicEnrolment = require('../../src/models/AcademicEnrolment');
const SectionAssignment = require('../../src/models/SectionAssignment');
const SubjectRegistration = require('../../src/models/SubjectRegistration');
const AcademicTransfer = require('../../src/models/AcademicTransfer');
const AcademicProgression = require('../../src/models/AcademicProgression');
const AcademicHold = require('../../src/models/AcademicHold');
const ProgrammeCompletion = require('../../src/models/ProgrammeCompletion');
const StudentIdentifierRecord = require('../../src/models/StudentIdentifierRecord');
const IdentifierCounter = require('../../src/models/IdentifierCounter');
const SystemAuditLog = require('../../src/models/SystemAuditLog');
const AuthService = require('../../src/services/authService');
const { issueAttendanceQrToken } = require('../../src/utils/attendanceQr');
const nexaRegistry = require('../../src/modules/nexa/tools');

const PORT = process.env.TEST_PORT || '8063';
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

  let colA, colB;
  const ts = Date.now();
  const emails = [];

  try {
    await waitForServer();
    await connectMongo(process.env.MONGODB_URL || process.env.MONGO_URI);

    colA = await College.create({ name: `EnrColA_${ts}`, code: `ECA${ts}` });
    colB = await College.create({ name: `EnrColB_${ts}`, code: `ECB${ts}` });

    const admA = `enr_adm_a_${ts}@test.edu`;
    const admB = `enr_adm_b_${ts}@test.edu`;
    const mgmtA = `enr_mgmt_a_${ts}@test.edu`;
    const profA = `enr_prof_a_${ts}@test.edu`;
    const stu2Email = `enr_stu2_${ts}@test.edu`;
    const stu3Email = `enr_stu3_${ts}@test.edu`;
    emails.push(admA, admB, mgmtA, profA, stu2Email, stu3Email);

    const [, , , , stu2, stu3] = await User.insertMany([
      { email: admA, full_name: 'Enr Admin A', role: 'admin', college: colA.name, college_id: colA._id.toString() },
      { email: admB, full_name: 'Enr Admin B', role: 'admin', college: colB.name, college_id: colB._id.toString() },
      { email: mgmtA, full_name: 'Enr Mgmt A', role: 'management', college: colA.name, college_id: colA._id.toString() },
      { email: profA, full_name: 'Prof Enr A', role: 'teacher', college: colA.name, college_id: colA._id.toString(), department: 'Computer Science' },
      { email: stu2Email, full_name: 'Student Two', role: 'student', college: colA.name, college_id: colA._id.toString(), department: 'Computer Science', semester: '1', academic_year: '2026-2027' },
      { email: stu3Email, full_name: 'Student Three', role: 'student', college: colA.name, college_id: colA._id.toString(), department: 'Computer Science', semester: '1', academic_year: '2026-2027' },
    ]);

    const tokA = AuthService.createAccessToken({ sub: admA, role: 'admin' });
    const tokB = AuthService.createAccessToken({ sub: admB, role: 'admin' });
    const tokMgmt = AuthService.createAccessToken({ sub: mgmtA, role: 'management' });

    console.log('🧪 Running Enterprise Student Enrolment & Academic Progression E2E & Security Tests...');

    // Seed clean institutional academic hierarchy
    const campus = await Campus.create({ college_id: colA._id, name: 'Main Campus', code: `MC${ts}` });
    const dept = await Department.create({ college_id: colA._id, campus_id: campus._id, name: 'Computer Science', code: 'CSE' });
    const progIns = await Course.collection.insertOne({
      department_id: dept._id, name: `B.Tech CSE ${ts}`, code: `CSE${ts}`, course_code: `CSE${ts}`,
      credits: 3, duration_years: 4, total_semesters: 8, status: 'active', version: 1, created_at: new Date(), updated_at: new Date(),
    });
    const prog = await Course.findById(progIns.insertedId);
    const curr = await Curriculum.create({ college_id: colA._id, programme_id: prog._id, name: 'R26', version_label: `R26_${ts}`, status: 'published' });
    const ay = await AcademicYear.create({ college_id: colA._id, name: `2026-2027-${ts}`, start_date: new Date('2026-08-01'), end_date: new Date('2027-06-01'), status: 'active' });
    const term1 = await AcademicTerm.create({ college_id: colA._id, academic_year_id: ay._id, academic_year: ay.name, name: 'Sem 1', term_number: 1, start_date: new Date('2026-08-01'), end_date: new Date('2026-12-20'), status: 'active' });
    const term2 = await AcademicTerm.create({ college_id: colA._id, academic_year_id: ay._id, academic_year: ay.name, name: 'Sem 2', term_number: 2, start_date: new Date('2027-01-10'), end_date: new Date('2027-05-30'), status: 'draft' });
    const cohort = await AcademicCohort.create({ college_id: colA._id, programme_id: prog._id, curriculum_id: curr._id, name: 'Batch 2026', code: `B26_${ts}`, admission_year: 2026, expected_completion_year: 2030 });
    const secA = await Section.create({ course_id: prog._id, campus_id: campus._id, name: 'A', semester: 1, academic_year: ay.name, capacity: 2, enrolled_count: 0 });
    const secCap1 = await Section.create({ course_id: prog._id, campus_id: campus._id, name: 'B', semester: 1, academic_year: ay.name, capacity: 1, enrolled_count: 0 });
    const secSem2 = await Section.create({ course_id: prog._id, campus_id: campus._id, name: 'A', semester: 2, academic_year: ay.name, capacity: 5, enrolled_count: 0 });
    const sub1 = await Subject.create({ college_id: colA._id, department_id: dept._id, name: 'Algorithms', code: `CS101_${ts}`, semester: 1 });
    const sub2 = await Subject.create({ college_id: colA._id, department_id: dept._id, name: 'Compiler Design', code: `CS102_${ts}`, semester: 1 });
    const off1 = await SubjectOffering.create({ college_id: colA._id, subject_id: sub1._id, programme_id: prog._id, term_id: term1._id, semester: 1, teacher_email: profA });
    await SubjectOffering.create({ college_id: colA._id, subject_id: sub2._id, programme_id: prog._id, term_id: term1._id, semester: 1, teacher_email: profA });

    // 1. Create Student Admission (auto admission number + pending state + RBAC + cross-tenant checks)
    const stu1Email = `enr_stu1_${ts}@test.edu`;
    emails.push(stu1Email);

    const mgmtDenied = await reqJson('POST', '/api/v1/admin/enrolment/admissions', tokMgmt, {
      full_name: 'Blocked Applicant', email: stu1Email, department_id: dept._id, programme_id: prog._id,
    });
    assert.strictEqual(mgmtDenied.status, 403, 'Management role cannot create/approve admissions');

    const admRes = await reqJson('POST', '/api/v1/admin/enrolment/admissions', tokA, {
      full_name: 'Student One',
      email: stu1Email,
      campus_id: campus._id,
      department_id: dept._id,
      programme_id: prog._id,
      curriculum_id: curr._id,
      cohort_id: cohort._id,
      admission_academic_year: ay.name,
      entry_semester: 1,
    });
    assert.strictEqual(admRes.status, 201, `Admission create failed: ${admRes.rawText}`);
    const admissionId = admRes.body.admission.id;
    const stu1Id = admRes.body.admission.student_user_id;
    assert(admRes.body.admission.admission_number, 'Auto admission number must be allocated');

    // Duplicate admission for same student/programme rejected with 409
    const dupAdm = await reqJson('POST', '/api/v1/admin/enrolment/admissions', tokA, {
      student_user_id: stu1Id, department_id: dept._id, programme_id: prog._id,
    });
    assert.strictEqual(dupAdm.status, 409);

    // Cross-tenant access rejected
    const crossAdm = await reqJson('POST', `/api/v1/admin/enrolment/admissions/${admissionId}/approve`, tokB, { verify_now: true });
    assert.strictEqual(crossAdm.status, 403);

    // Verify + Approve Admission -> activates initial enrolment + places in Sec A
    await reqJson('POST', `/api/v1/admin/enrolment/admissions/${admissionId}/verify`, tokA, {});
    const appRes = await reqJson('POST', `/api/v1/admin/enrolment/admissions/${admissionId}/approve`, tokA, {
      section_id: secA._id, term_id: term1._id, send_invitation: true,
    });
    assert.strictEqual(appRes.status, 200, `Admission approve failed: ${appRes.rawText}`);
    const enr1Id = appRes.body.enrolment.id;

    // 2. Concurrent Atomic Roll Number Allocation & Duplicate Prevention
    const rollPrev = await reqJson('POST', '/api/v1/admin/enrolment/identifiers/preview', tokA, {
      identifier_type: 'roll_number', programme_id: prog._id, section_id: secA._id, count: 2,
    });
    assert.strictEqual(rollPrev.status, 200);
    assert.strictEqual(rollPrev.body.next_values.length, 2);

    const enrStu2 = await reqJson('POST', '/api/v1/admin/enrolment/enrolments', tokA, {
      student_user_id: stu2._id, department_id: dept._id, programme_id: prog._id, term_id: term1._id, semester_number: 1, academic_year: ay.name, activate: true,
    });
    assert.strictEqual(enrStu2.status, 201);
    const enrStu3 = await reqJson('POST', '/api/v1/admin/enrolment/enrolments', tokA, {
      student_user_id: stu3._id, department_id: dept._id, programme_id: prog._id, term_id: term1._id, semester_number: 1, academic_year: ay.name, activate: true,
    });
    assert.strictEqual(enrStu3.status, 201);

    const [r1, r2] = await Promise.all([
      reqJson('POST', '/api/v1/admin/enrolment/identifiers/assign', tokA, { student_user_id: stu1Id, identifier_type: 'roll_number', mode: 'sequential' }),
      reqJson('POST', '/api/v1/admin/enrolment/identifiers/assign', tokA, { student_user_id: stu2._id, identifier_type: 'roll_number', mode: 'sequential' }),
    ]);
    assert.strictEqual(r1.status, 201);
    assert.strictEqual(r2.status, 201);
    assert.notStrictEqual(r1.body.record.identifier_value, r2.body.record.identifier_value, 'Concurrent sequential roll allocation must yield distinct roll numbers');

    // Duplicate manual roll number conflict 409
    const dupRoll = await reqJson('POST', '/api/v1/admin/enrolment/identifiers/assign', tokA, {
      student_user_id: stu3._id, identifier_type: 'roll_number', mode: 'manual', value: r1.body.record.identifier_value,
    });
    assert.strictEqual(dupRoll.status, 409);

    // 3. Concurrent Section Capacity Limit Enforcement (cap = 1)
    const [capA, capB] = await Promise.all([
      reqJson('POST', `/api/v1/admin/enrolment/students/${stu2._id}/assign-section`, tokA, { section_id: secCap1._id }),
      reqJson('POST', `/api/v1/admin/enrolment/students/${stu3._id}/assign-section`, tokA, { section_id: secCap1._id }),
    ]);
    const capStatuses = [capA.status, capB.status].sort();
    assert.deepStrictEqual(capStatuses, [200, 409], `Expected [200, 409] on concurrent cap=1 seat, got ${capStatuses.join(',')}`);

    // 4. Subject Registration & Authoritative Attendance Eligibility + Hold Blocking
    const regSub = await reqJson('POST', `/api/v1/admin/enrolment/students/${stu1Id}/register-subject`, tokA, {
      enrolment_id: enr1Id, offering_id: off1._id, registration_category: 'compulsory',
    });
    assert.strictEqual(regSub.status, 201);

    const sessAllowed = await Session.create({
      teacher_id: profA, college_id: colA._id.toString(), subject: sub1.name, subject_code: sub1.code,
      section: 'A', semester: '1', department: 'Computer Science', qr_code: `QR_ALW_${ts}`, is_active: true, status: 'active',
    });
    const sessUnregistered = await Session.create({
      teacher_id: profA, college_id: colA._id.toString(), subject: sub2.name, subject_code: sub2.code,
      section: 'A', semester: '1', department: 'Computer Science', qr_code: `QR_UNR_${ts}`, is_active: true, status: 'active',
    });

    const stu1Tok = AuthService.createAccessToken({ sub: stu1Email, role: 'student' });
    const unregMark = await reqJson('POST', '/api/attendance/mark', stu1Tok, {
      session_id: sessUnregistered._id.toString(), qr_code: issueAttendanceQrToken(sessUnregistered).token,
    });
    assert.strictEqual(unregMark.status, 403, 'Attendance for unregistered subject offering must fail with 403');

    // Academic hold blocking attendance
    const holdAtt = await reqJson('POST', '/api/v1/admin/enrolment/holds', tokA, {
      student_user_id: stu1Id, category: 'administrative', reason: 'Pending enrolment verification hold', blocked_operations: ['attendance', 'promotion'],
    });
    assert.strictEqual(holdAtt.status, 201);
    const heldMark = await reqJson('POST', '/api/attendance/mark', stu1Tok, {
      session_id: sessAllowed._id.toString(), qr_code: issueAttendanceQrToken(sessAllowed).token,
    });
    assert.strictEqual(heldMark.status, 403);

    await reqJson('POST', `/api/v1/admin/enrolment/holds/${holdAtt.body.hold.id}/resolve`, tokA, { resolution_note: 'Cleared' });
    const validMark = await reqJson('POST', '/api/attendance/mark', stu1Tok, {
      session_id: sessAllowed._id.toString(), qr_code: issueAttendanceQrToken(sessAllowed).token,
    });
    assert.strictEqual(validMark.status, 200, `Attendance mark failed after hold clearance: ${validMark.rawText}`);

    // 5. Transfer Impact Preview & Section Transfer (preserving historical attendance)
    const secA2 = await Section.create({ course_id: prog._id, campus_id: campus._id, name: 'C', semester: 1, academic_year: ay.name, capacity: 10, enrolled_count: 0 });
    const trPrev = await reqJson('POST', '/api/v1/admin/enrolment/transfers/preview', tokA, {
      student_user_id: stu1Id, transfer_type: 'section', to_section_id: secA2._id,
    });
    assert.strictEqual(trPrev.status, 200);
    assert.strictEqual(trPrev.body.impact.preserved_attendance_records, 1);

    const trConf = await reqJson('POST', '/api/v1/admin/enrolment/transfers/confirm', tokA, {
      student_user_id: stu1Id, transfer_type: 'section', to_section_id: secA2._id, reason: 'Timetable load balance',
    });
    assert.strictEqual(trConf.status, 200);
    const attAfterTransfer = await Attendance.find({ student_email: stu1Email }).lean();
    assert.strictEqual(attAfterTransfer.length, 1);
    assert.strictEqual(attAfterTransfer[0].subject, sub1.name);

    // 6. Progression Eligibility, Partial Failure, Retry & Idempotency
    const holdStu2 = await reqJson('POST', '/api/v1/admin/enrolment/holds', tokA, {
      student_user_id: stu2._id, category: 'institutional_review', reason: 'Pending dean review', blocked_operations: ['promotion'],
    });
    assert.strictEqual(holdStu2.status, 201);

    const batchRes = await reqJson('POST', '/api/v1/admin/enrolment/progression/confirm', tokA, {
      student_ids: [stu1Id, stu2._id.toString()],
      target_semester: 2,
      target_term_id: term2._id,
      target_section_id: secSem2._id,
      target_academic_year: ay.name,
      idempotency_key: `batch_${ts}`,
    });
    assert.strictEqual(batchRes.status, 200);
    assert.strictEqual(batchRes.body.partial_failure, true);
    assert.strictEqual(batchRes.body.succeeded_count, 1);
    assert.strictEqual(batchRes.body.failed_count, 1);

    // Resolve stu2 hold and retry failed items cleanly
    await reqJson('POST', `/api/v1/admin/enrolment/holds/${holdStu2.body.hold.id}/resolve`, tokA, {});
    const retryRes = await reqJson('POST', `/api/v1/admin/enrolment/progression/${batchRes.body.batch_id}/retry`, tokA, {});
    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.body.succeeded_count, 1);

    // 7. Withdrawal, Break & Re-admission + Completion / Graduation Safeguard
    const wdRes = await reqJson('POST', `/api/v1/admin/enrolment/students/${stu1Id}/withdraw`, tokA, { reason: 'Personal withdrawal' });
    assert.strictEqual(wdRes.status, 200);
    const wdAttCheck = await reqJson('POST', '/api/attendance/mark', stu1Tok, {
      session_id: sessAllowed._id.toString(), qr_code: issueAttendanceQrToken(sessAllowed).token,
    });
    assert.strictEqual(wdAttCheck.status, 403, 'Withdrawn student must be blocked from attendance');

    const readmRes = await reqJson('POST', `/api/v1/admin/enrolment/students/${stu1Id}/readmit`, tokA, {
      semester_number: 2, term_id: term2._id, section_id: secSem2._id, reason: 'Approved re-entry',
    });
    assert.strictEqual(readmRes.status, 201);

    const noEvGrad = await reqJson('POST', '/api/v1/admin/enrolment/completion/confirm', tokA, {
      student_user_id: stu1Id, mark_graduation: true, confirm_graduation: true,
    });
    assert.strictEqual(noEvGrad.status, 400, 'Graduation without verification_evidence must fail');

    const gradOk = await reqJson('POST', '/api/v1/admin/enrolment/completion/confirm', tokA, {
      student_user_id: stu1Id, verification_evidence: 'Senate Decree 2026-04', mark_graduation: true, confirm_graduation: true, certificate_reference: `DEG-${ts}`,
    });
    assert.strictEqual(gradOk.status, 200);

    // 8. History Timeline, Dashboard, Validation, Nexa Tool
    const histRes = await reqJson('GET', `/api/v1/admin/enrolment/students/${stu1Id}/history`, tokA);
    assert.strictEqual(histRes.status, 200);
    assert(histRes.body.enrolments.length >= 2, 'Enrolment history must preserve all terms');
    assert(histRes.body.timeline.length >= 4);

    const dashRes = await reqJson('GET', '/api/v1/admin/enrolment/dashboard', tokA);
    assert.strictEqual(dashRes.status, 200);
    assert(dashRes.body.metrics.completed_programmes >= 1);

    const nexaEnr = await nexaRegistry.execute('get_student_enrolment_status', { studentEmail: stu1Email }, { userEmail: admA, userRole: 'admin' });
    assert.strictEqual(nexaEnr.ok, true);
    assert.strictEqual(nexaEnr.data.available, true);
    assert(nexaEnr.data.enrolment_history_count >= 2);

    console.log('✅ All Enterprise Student Enrolment & Academic Progression E2E & Security tests passed!');
  } finally {
    try {
      if (colA) {
        const cid = colA._id;
        await Promise.all([
          Attendance.deleteMany({ college_id: cid.toString() }),
          Session.deleteMany({ college_id: cid.toString() }),
          SubjectRegistration.deleteMany({ college_id: cid }),
          SectionAssignment.deleteMany({ college_id: cid }),
          AcademicTransfer.deleteMany({ college_id: cid }),
          AcademicProgression.deleteMany({ college_id: cid }),
          AcademicHold.deleteMany({ college_id: cid }),
          ProgrammeCompletion.deleteMany({ college_id: cid }),
          StudentIdentifierRecord.deleteMany({ college_id: cid }),
          IdentifierCounter.deleteMany({ college_id: cid }),
          AcademicEnrolment.deleteMany({ college_id: cid }),
          StudentAdmission.deleteMany({ college_id: cid }),
          SubjectOffering.deleteMany({ college_id: cid }),
          Subject.deleteMany({ college_id: cid }),
          Section.deleteMany({ academic_year: { $regex: String(ts) } }),
          AcademicCohort.deleteMany({ college_id: cid }),
          AcademicTerm.deleteMany({ college_id: cid }),
          AcademicYear.deleteMany({ college_id: cid }),
          Curriculum.deleteMany({ college_id: cid }),
          Course.deleteMany({ code: `CSE${ts}` }),
          Department.deleteMany({ college_id: cid }),
          Campus.deleteMany({ college_id: cid }),
          Invitation.deleteMany({ email: { $in: emails } }),
          UserSession.deleteMany({ userId: { $in: emails } }),
          User.deleteMany({ email: { $in: emails } }),
          SystemAuditLog.deleteMany({ 'details.college_id': { $in: [colA._id.toString(), colB?._id?.toString()] } }),
        ]);
      }
      await College.deleteMany({ _id: { $in: [colA?._id, colB?._id].filter(Boolean) } });
      await mongoose.disconnect();
    } catch { }
    try { proc.kill('SIGTERM'); } catch { }
  }
}

run().catch(async (err) => {
  console.error('❌ Enrolment Enterprise Test Failed:', err);
  try { await mongoose.disconnect(); } catch { }
  process.exit(1);
});
