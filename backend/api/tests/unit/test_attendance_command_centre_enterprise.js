'use strict';

process.env.NODE_ENV = 'test';
const crypto = require('crypto');
const assert = require('assert');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const { spawn } = require('child_process');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const College = require('../../src/models/College');
const User = require('../../src/models/User');
const UserSession = require('../../src/models/UserSession');
const Department = require('../../src/models/Department');
const Course = require('../../src/models/Course');
const Subject = require('../../src/models/Subject');
const SubjectOffering = require('../../src/models/SubjectOffering');
const Section = require('../../src/models/Section');
const AcademicYear = require('../../src/models/AcademicYear');
const AcademicTerm = require('../../src/models/AcademicTerm');
const AcademicEnrolment = require('../../src/models/AcademicEnrolment');
const AcademicHold = require('../../src/models/AcademicHold');
const SubjectRegistration = require('../../src/models/SubjectRegistration');
const Session = require('../../src/models/Session');
const Attendance = require('../../src/models/Attendance');
const AttendanceDraft = require('../../src/models/AttendanceDraft');
const AttendanceAnomaly = require('../../src/models/AttendanceAnomaly');
const AttendanceReconciliation = require('../../src/models/AttendanceReconciliation');
const AttendanceFinalisationLock = require('../../src/models/AttendanceFinalisationLock');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');
const FacultyTeachingAssignment = require('../../src/models/FacultyTeachingAssignment');
const AuthService = require('../../src/services/authService');
const nexaRegistry = require('../../src/modules/nexa/tools');
const { tallyRecords } = require('../../src/services/attendanceCalculator');

const PORT = process.env.TEST_PORT || '8069';
const BASE_URL = process.env.TEST_BASE_URL || `http://127.0.0.1:${PORT}`;
const timings = [];

async function reqJson(method, urlPath, token, body) {
  const start = Date.now();
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const ms = Date.now() - start;
  timings.push({ endpoint: `${method} ${urlPath.split('?')[0]}`, status: res.status, ms });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, rawText: text, headers: res.headers };
}

async function waitForServer(timeoutMs = 150000, getLogs = () => '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/liveness`);
      if (r.ok || r.status === 503) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for test server on ${BASE_URL}\nServer output:\n${getLogs()}`);
}

async function connectMongo(url) {
  for (let i = 1; i <= 3; i++) {
    try {
      await mongoose.connect(url, {
        dbName: process.env.DATABASE_NAME || process.env.DB_NAME || 'smartface',
        serverSelectionTimeoutMS: 8000,
      });
      return;
    } catch (e) {
      if (i === 3) throw e;
      try { require('dns').setServers(['8.8.8.8', '1.1.1.1']); } catch {}
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

async function issueUserSession(userDoc) {
  const token = AuthService.createAccessToken({
    sub: userDoc.email,
    email: userDoc.email,
    role: userDoc.role,
    college_id: userDoc.college_id,
    college: userDoc.college,
  });
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await UserSession.create({
    userId: userDoc.email,
    tokenHash,
    device: 'EnterpriseTestHarness',
    ip: '127.0.0.1',
    expiry: new Date(Date.now() + 3600 * 1000),
  });
  return token;
}

async function run() {
  console.log('🧪 --- Running Enterprise Attendance Command Centre Test Suite ---');
  await connectMongo(process.env.MONGODB_URL || process.env.MONGO_URI || process.env.MONGO_URL);
  const passwordHash = await AuthService.hashPassword('Test@12345!');
  const suffix = `attcmd_${Date.now()}`;

  const serverProc = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '../..'),
    env: { ...process.env, PORT, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverOut = '';
  serverProc.stdout.on('data', (d) => { serverOut += d.toString(); });
  serverProc.stderr.on('data', (d) => { serverOut += d.toString(); });

  const createdIds = { collegeIds: [], userEmails: [] };

  try {
    await waitForServer(150000, () => serverOut);

    // 1. Seed Institutions A & B + Academic Structure + Faculty & Students
    const colA = await College.create({
      name: `Command Alpha ${suffix}`,
      code: `CMD_A_${suffix}`.toUpperCase(),
      attendance_policy: { min_percentage: 75, late_counts_as_present: true, excused_counts_as_present: true, approved_leave_counts_as_present: false },
    });
    const colB = await College.create({
      name: `Command Beta ${suffix}`,
      code: `CMD_B_${suffix}`.toUpperCase(),
    });
    const cidA = colA._id.toString();
    const cidB = colB._id.toString();
    createdIds.collegeIds.push(colA._id, colB._id);

    const [adminA, hodA, mgmtA, facA, stuA1, stuA2, stuAHold, adminB] = await User.insertMany([
      { email: `admina_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Admin A', role: 'admin', college: colA.name, college_id: cidA, account_status: 'active', email_verified: true },
      { email: `hoda_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'HOD A', role: 'hod', college: colA.name, college_id: cidA, department: 'CSE', account_status: 'active', email_verified: true },
      { email: `mgmta_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Mgmt A', role: 'management', college: colA.name, college_id: cidA, account_status: 'active', email_verified: true },
      { email: `faca_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Prof Faculty A', role: 'teacher', college: colA.name, college_id: cidA, department: 'CSE', account_status: 'active', email_verified: true },
      { email: `stua1_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Student One', role: 'student', student_id: `ID1_${suffix}`, usn: `USN1_${suffix}`, college: colA.name, college_id: cidA, department: 'CSE', semester: 'Sem 5', section: 'A', academic_year: '2026-2027', account_status: 'active', email_verified: true },
      { email: `stua2_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Student Two', role: 'student', student_id: `ID2_${suffix}`, usn: `USN2_${suffix}`, college: colA.name, college_id: cidA, department: 'CSE', semester: 'Sem 5', section: 'A', academic_year: '2026-2027', account_status: 'active', email_verified: true },
      { email: `stuahold_${suffix}@test.edu`, password_hash: passwordHash, full_name: '=CMD_HOLD_Student', role: 'student', student_id: `IDH_${suffix}`, college: colA.name, college_id: cidA, department: 'CSE', semester: 'Sem 5', section: 'A', academic_year: '2026-2027', account_status: 'active', email_verified: true },
      { email: `adminb_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Admin B', role: 'admin', college: colB.name, college_id: cidB, account_status: 'active', email_verified: true },
    ]);
    createdIds.userEmails.push(adminA.email, hodA.email, mgmtA.email, facA.email, stuA1.email, stuA2.email, stuAHold.email, adminB.email);

    const deptA = await Department.create({ college_id: cidA, name: 'CSE', code: `CSE_${suffix}` });
    const courseIns = await Course.collection.insertOne({
      department_id: deptA._id,
      name: `B.Tech CSE ${suffix}`,
      code: `BTCSE_${suffix}`,
      course_code: `BTCSE_${suffix}`,
      credits: 4,
      duration_years: 4,
      total_semesters: 8,
      status: 'active',
      created_at: new Date(),
      updated_at: new Date(),
    });
    const courseA = await Course.findById(courseIns.insertedId);
    const secA = await Section.create({ course_id: courseA._id, name: 'A', semester: 5, academic_year: `2026-2027-${suffix}` });
    const yearA = await AcademicYear.create({ college_id: cidA, name: `2026-2027-${suffix}`, start_date: new Date('2026-07-01'), end_date: new Date('2027-06-30'), is_current: true, status: 'active' });
    const termA = await AcademicTerm.create({ college_id: cidA, academic_year_id: yearA._id, academic_year: yearA.name, name: 'Sem 5', term_number: 5, start_date: new Date('2026-07-01'), end_date: new Date('2026-12-31'), status: 'active' });
    const subA = await Subject.create({ college_id: cidA, department_id: deptA._id, name: 'Distributed Systems', code: `DS_${suffix}` });
    const offeringA = await SubjectOffering.create({ college_id: colA._id, subject_id: subA._id, programme_id: courseA._id, academic_year_id: yearA._id, term_id: termA._id, section_id: secA._id, semester: 5, section_name: 'A', teacher_email: facA.email, status: 'active' });

    // Authoritative enrolment + active hold on stuAHold
    const enr1 = await AcademicEnrolment.create({ college_id: colA._id, student_user_id: stuA1._id, student_email: stuA1.email, department_id: deptA._id, programme_id: courseA._id, section_id: secA._id, academic_year_id: yearA._id, term_id: termA._id, semester_number: 5, status: 'active' });
    const enr2 = await AcademicEnrolment.create({ college_id: colA._id, student_user_id: stuA2._id, student_email: stuA2.email, department_id: deptA._id, programme_id: courseA._id, section_id: secA._id, academic_year_id: yearA._id, term_id: termA._id, semester_number: 5, status: 'active' });
    await AcademicEnrolment.create({ college_id: colA._id, student_user_id: stuAHold._id, student_email: stuAHold.email, department_id: deptA._id, programme_id: courseA._id, section_id: secA._id, academic_year_id: yearA._id, term_id: termA._id, semester_number: 5, status: 'active' });
    await AcademicHold.create({ college_id: colA._id, student_user_id: stuAHold._id, student_email: stuAHold.email, category: 'administrative', reason: 'Disciplinary hold', blocked_operations: ['attendance'], status: 'active', created_by: adminA.email });

    await SubjectRegistration.create({ college_id: colA._id, enrolment_id: enr1._id, student_user_id: stuA1._id, student_email: stuA1.email, offering_id: offeringA._id, subject_id: subA._id, subject_name: 'Distributed Systems', subject_code: `DS_${suffix}`, term_id: termA._id, section_id: secA._id, status: 'active' });
    await SubjectRegistration.create({ college_id: colA._id, enrolment_id: enr2._id, student_user_id: stuA2._id, student_email: stuA2.email, offering_id: offeringA._id, subject_id: subA._id, subject_name: 'Distributed Systems', subject_code: `DS_${suffix}`, term_id: termA._id, section_id: secA._id, status: 'active' });

    await FacultyTeachingAssignment.create({
      college_id: colA._id,
      faculty_user_id: facA._id,
      faculty_email: facA.email,
      department_id: deptA._id,
      subject_id: subA._id,
      subject_offering_id: offeringA._id,
      subject_name: 'Distributed Systems',
      section_id: secA._id,
      section_name: 'A',
      term_id: termA._id,
      academic_year: yearA.name,
      status: 'active',
    });

    const [tokAdminA, tokHodA, tokMgmtA, tokStuA1, tokAdminB] = await Promise.all([
      issueUserSession(adminA),
      issueUserSession(hodA),
      issueUserSession(mgmtA),
      issueUserSession(stuA1),
      issueUserSession(adminB),
    ]);

    // 2. Verify Command Centre Empty Baseline (Zero fabricated KPIs!)
    const legacyCmdEmpty = await reqJson('GET', '/attendance/command-center', tokAdminA);
    assert.strictEqual(legacyCmdEmpty.status, 200);
    assert.strictEqual(legacyCmdEmpty.body.average_attendance, null, 'Should never fabricate 85% when no analytics exist');

    const dashEmpty = await reqJson('GET', '/api/v1/admin/attendance-center/dashboard', tokAdminA);
    assert.strictEqual(dashEmpty.status, 200);
    assert.strictEqual(dashEmpty.body.kpis.today_rate_pct, null);
    console.log('  ✅ Baseline command centre zero-data integrity verified');

    // 3. Create Session & Duplicate Active Session Prevention
    const createSess = await reqJson('POST', '/api/v1/admin/attendance-center/sessions', tokAdminA, {
      teacher_email: facA.email,
      subject: 'Distributed Systems',
      subject_code: `DS_${suffix}`,
      department: 'CSE',
      section: 'A',
      semester: 'Sem 5',
      academic_year: '2026-2027',
      academic_year_id: yearA._id.toString(),
      academic_term_id: termA._id.toString(),
      room: 'C-301',
      status: 'active',
    });
    assert.strictEqual(createSess.status, 201, `Expected 201, got ${createSess.status}: ${createSess.rawText}`);
    const sessionId = createSess.body.session.id;

    const dupSess = await reqJson('POST', '/api/v1/admin/attendance-center/sessions', tokAdminA, {
      teacher_email: facA.email,
      subject: 'Distributed Systems',
      department: 'CSE',
      section: 'A',
      status: 'active',
    });
    assert.strictEqual(dupSess.status, 409, 'Duplicate active session must be blocked with 409');
    console.log('  ✅ Admin session creation & duplicate active guard verified');

    // 4. Eligible Roster & Live Monitor
    const rosterRes = await reqJson('GET', `/api/v1/admin/attendance-center/sessions/${sessionId}/eligible-roster`, tokAdminA);
    assert.strictEqual(rosterRes.status, 200);
    assert.strictEqual(rosterRes.body.summary.eligible_count, 2, 'Only stuA1 and stuA2 are eligible; stuAHold blocked by AcademicHold');
    const holdRow = rosterRes.body.roster.find((r) => r.student_email === stuAHold.email);
    assert.strictEqual(holdRow.eligible, false);

    const liveRes = await reqJson('GET', '/api/v1/admin/attendance-center/live-monitor', tokAdminA);
    assert.strictEqual(liveRes.status, 200);
    assert.ok(liveRes.body.live_sessions.some((s) => s.id === sessionId));
    console.log('  ✅ Live Monitor & Authoritative Eligible Roster verified');

    // 5. Draft Save, Impact Preview, Bulk Commit & Hold Rejection
    const saveDraftRes = await reqJson('POST', '/api/v1/admin/attendance-center/drafts', tokAdminA, {
      session_id: sessionId,
      batch_reason: 'Initial roll call',
      entries: [{ student_email: stuA1.email, status: 'Present' }],
    });
    assert.strictEqual(saveDraftRes.status, 200);
    const draftId = saveDraftRes.body.draft.id;

    const previewRes = await reqJson('POST', '/api/v1/admin/attendance-center/preview-impact', tokAdminA, {
      session_id: sessionId,
      entries: [
        { student_email: stuA1.email, status: 'Present' },
        { student_email: stuA2.email, status: 'Absent' },
        { student_email: stuAHold.email, status: 'Present' },
      ],
    });
    assert.strictEqual(previewRes.status, 200);
    assert.strictEqual(previewRes.body.summary.valid_count, 2);
    assert.strictEqual(previewRes.body.summary.blocked_count, 1);

    const bulkRes = await reqJson('POST', '/api/v1/admin/attendance-center/bulk', tokAdminA, {
      session_id: sessionId,
      draft_id: draftId,
      batch_reason: 'Morning lecture verified sheet',
      entries: [
        { student_email: stuA1.email, status: 'Present' },
        { student_email: stuA2.email, status: 'Absent' },
        { student_email: stuAHold.email, status: 'Present' },
      ],
    });
    assert.strictEqual(bulkRes.status, 200);
    assert.strictEqual(bulkRes.body.updated_count, 2);
    assert.strictEqual(bulkRes.body.rejected_count, 1);
    const attA1Id = bulkRes.body.updated.find((u) => u.student_email === stuA1.email).id;
    const draftAfter = await AttendanceDraft.findById(draftId).lean();
    assert.strictEqual(draftAfter.status, 'published');
    console.log('  ✅ Draft persistence, impact preview, eligibility blocking & bulk commit verified');

    // 6. Session Lifecycle Transitions (pause -> resume -> close -> review)
    for (const act of ['pause', 'resume', 'close', 'review']) {
      const tr = await reqJson('POST', `/api/v1/admin/attendance-center/sessions/${sessionId}/intervene`, tokAdminA, {
        action: act,
        reason: `Lifecycle ${act}`,
      });
      assert.strictEqual(tr.status, 200, `Session transition ${act} failed: ${tr.rawText}`);
    }
    console.log('  ✅ Session lifecycle state transitions (pause/resume/close/under_review) verified');

    // 7. Half-day support & Voiding vs Optimistic Concurrency Check
    const explorerRes = await reqJson('GET', `/api/v1/admin/attendance-center/records?session_id=${sessionId}`, tokAdminA);
    assert.strictEqual(explorerRes.status, 200);
    assert.strictEqual(explorerRes.body.total, 2);

    const staleCorrect = await reqJson('POST', `/api/v1/admin/attendance-center/records/${attA1Id}/correct`, tokAdminA, {
      status: 'Half-day',
      reason: 'Left halfway with permission',
      expected_version: 99,
    });
    assert.strictEqual(staleCorrect.status, 409, 'Stale expected_version must return 409');

    const halfDayCorrect = await reqJson('POST', `/api/v1/admin/attendance-center/records/${attA1Id}/correct`, tokAdminA, {
      status: 'Half-day',
      reason: 'Left halfway with permission',
    });
    assert.strictEqual(halfDayCorrect.status, 200);
    assert.strictEqual(halfDayCorrect.body.record.status, 'Half-day');
    assert.strictEqual(tallyRecords([{ status: 'Half-day' }]).percentage, 50);

    // Finalise Scope -> Lock Guard -> Override -> Reopen
    const finRes = await reqJson('POST', '/api/v1/admin/attendance-center/finalise', tokAdminA, {
      scope: 'session',
      session_id: sessionId,
      reason: 'Locking after review',
    });
    assert.strictEqual(finRes.status, 201);
    const lockId = finRes.body.lock.id;

    const lockedVoid = await reqJson('POST', `/api/v1/admin/attendance-center/records/${attA1Id}/void`, tokAdminA, {
      reason: 'Attempting void without override confirm',
    });
    assert.strictEqual(lockedVoid.status, 409, 'Finalised record must reject unconfirmed modification');

    const overrideCorrect = await reqJson('POST', `/api/v1/admin/attendance-center/records/${attA1Id}/correct`, tokAdminA, {
      status: 'Present',
      reason: 'Audited dean correction on finalised record',
      confirm_finalised_override: true,
    });
    assert.strictEqual(overrideCorrect.status, 200);
    assert.strictEqual(overrideCorrect.body.record.edit_history.slice(-1)[0].is_override, true);

    // Void record preserves immutability
    const voidRes = await reqJson('POST', `/api/v1/admin/attendance-center/records/${attA1Id}/void`, tokAdminA, {
      reason: 'Voiding erroneous entry cleanly',
      confirm_finalised_override: true,
    });
    assert.strictEqual(voidRes.status, 200);
    assert.strictEqual(voidRes.body.record.is_voided, true);

    // Reopen Finalised Lock (requires elevated permission)
    const hodReopenDenied = await reqJson('POST', `/api/v1/admin/attendance-center/locks/${lockId}/reopen`, tokHodA, {
      reason: 'HOD should not reopen finalised lock without privilege',
    });
    assert.strictEqual(hodReopenDenied.status, 403);

    const reopenRes = await reqJson('POST', `/api/v1/admin/attendance-center/locks/${lockId}/reopen`, tokAdminA, {
      reason: 'Reopening term attendance after committee approval',
    });
    assert.strictEqual(reopenRes.status, 200);
    assert.strictEqual(reopenRes.body.lock.status, 'reopened');
    console.log('  ✅ Optimistic locking, Half-day weight, Void immutability, Finalisation Lock & Controlled Reopening verified');

    // 8. Anomaly Scan + Reconciliation Workflow + CSV Import & Export
    // Create unrecorded/zero session + expiry condition for anomaly & reconciliation
    const expiredSess = await Session.create({
      teacher_id: facA.email,
      college_id: cidA,
      department: 'CSE',
      section: 'A',
      semester: 'Sem 5',
      subject: 'Distributed Systems',
      status: 'closed',
      is_active: false,
      start_time: new Date(Date.now() - 3 * 3600000),
      closed_at: new Date(),
      qr_code: `SF-EXP-${suffix}`,
    });

    const anomalyScanRes = await reqJson('POST', '/api/v1/admin/attendance-center/anomalies/scan', tokAdminA);
    assert.strictEqual(anomalyScanRes.status, 200);
    assert.ok(anomalyScanRes.body.open_count >= 1, 'Expected anomalies to be detected on closed zero-attendance session');
    const anomId = anomalyScanRes.body.anomalies[0].id;
    const anomResolve = await reqJson('POST', `/api/v1/admin/attendance-center/anomalies/${anomId}/resolve`, tokAdminA, {
      status: 'resolved',
      resolution_note: 'Reviewed with department faculty',
    });
    assert.strictEqual(anomResolve.status, 200);

    const recScanRes = await reqJson('POST', '/api/v1/admin/attendance-center/reconciliation/scan', tokAdminA);
    assert.strictEqual(recScanRes.status, 200);
    assert.ok(recScanRes.body.reconciliations.length >= 1);
    const recTarget = recScanRes.body.reconciliations[0];
    const recResolve = await reqJson('POST', `/api/v1/admin/attendance-center/reconciliation/${recTarget.id}/resolve`, tokAdminA, {
      action: 'reconcile',
      resolved_status: 'Present',
      reason: 'Verified manual attendance sheet',
    });
    assert.strictEqual(recResolve.status, 200);
    assert.strictEqual(recResolve.body.reconciliation.status, 'reconciled');

    const csvPayload = `student_email,status,reason\n${stuA1.email},Present,CSV backfill\n`;
    const csvPrevRes = await reqJson('POST', '/api/v1/admin/attendance-center/import/preview', tokAdminA, {
      csv_text: csvPayload,
      default_session_id: expiredSess._id.toString(),
    });
    assert.strictEqual(csvPrevRes.status, 200);
    assert.strictEqual(csvPrevRes.body.valid_count, 1);

    const csvCommitRes = await reqJson('POST', '/api/v1/admin/attendance-center/import/commit', tokAdminA, {
      csv_text: csvPayload,
      default_session_id: expiredSess._id.toString(),
      batch_reason: 'Test CSV import',
    });
    assert.strictEqual(csvCommitRes.status, 200);
    assert.strictEqual(csvCommitRes.body.imported_count, 1);

    const exportRes = await reqJson('GET', '/api/v1/admin/attendance-center/records/export?format=csv', tokAdminA);
    assert.strictEqual(exportRes.status, 200);
    assert.ok(exportRes.rawText.includes('Student Name'));
    console.log('  ✅ Anomaly Scan/Resolve, Reconciliation Workflow, CSV Import/Export verified');

    // 9. Shortage Report, Historical Report, RBAC & Cross-Tenant Security + Nexa AI
    const shortageRes = await reqJson('GET', '/api/v1/admin/attendance-center/shortages?risk_level=shortage', tokAdminA);
    assert.strictEqual(shortageRes.status, 200);
    assert.ok(shortageRes.body.students.some((s) => s.student_email === stuA2.email));

    const histRes = await reqJson('GET', '/api/v1/admin/attendance-center/historical', tokAdminA);
    assert.strictEqual(histRes.status, 200);
    assert.ok(Array.isArray(histRes.body.periods));

    const crossTenantRes = await reqJson('GET', `/api/v1/admin/attendance-center/sessions/${sessionId}/eligible-roster`, tokAdminB);
    assert.strictEqual(crossTenantRes.status, 403, 'Cross-institution admin must receive 403');

    const mgmtRead = await reqJson('GET', '/api/v1/admin/attendance-center/dashboard', tokMgmtA);
    assert.strictEqual(mgmtRead.status, 200);
    const mgmtWriteBlocked = await reqJson('POST', '/api/v1/admin/attendance-center/manual', tokMgmtA, {
      session_id: sessionId,
      entries: [{ student_email: stuA1.email, status: 'Present' }],
    });
    assert.strictEqual(mgmtWriteBlocked.status, 403, 'Read-only management role cannot mark attendance');

    const nexaOut = await nexaRegistry.execute('get_institutional_attendance_snapshot', {}, {
      userEmail: adminA.email,
      userRole: 'admin',
      collegeId: cidA,
    });
    assert.strictEqual(nexaOut.ok, true);
    assert.strictEqual(nexaOut.data.available, true);
    assert.strictEqual(nexaOut.data.kpis.total_students, 3);
    const nexaStuDenied = await nexaRegistry.execute('get_institutional_attendance_snapshot', {}, {
      userEmail: stuA1.email,
      userRole: 'student',
      collegeId: cidA,
    });
    assert.strictEqual(nexaStuDenied.ok, false);
    assert.strictEqual(nexaStuDenied.denied, true);
    console.log('  ✅ Shortages, Historical Ledger, Cross-Tenant Isolation, RBAC & Nexa AI Tool verified');

    console.log('\n⏱️  HTTP Endpoint Latency Summary:');
    const seen = new Map();
    for (const t of timings) {
      if (!seen.has(t.endpoint)) seen.set(t.endpoint, t);
    }
    for (const t of [...seen.values()].slice(0, 14)) {
      console.log(`   ${t.endpoint.padEnd(55)} -> HTTP ${t.status} (${t.ms} ms)`);
    }

    console.log('\n🎉 ALL ENTERPRISE ATTENDANCE COMMAND CENTRE TESTS PASSED!\n');
  } finally {
    serverProc.kill('SIGTERM');
    await Promise.all([
      Attendance.deleteMany({ college_id: { $in: createdIds.collegeIds.map(String) } }),
      AttendanceDraft.deleteMany({ college_id: { $in: createdIds.collegeIds.map(String) } }),
      AttendanceAnomaly.deleteMany({ college_id: { $in: createdIds.collegeIds.map(String) } }),
      AttendanceReconciliation.deleteMany({ college_id: { $in: createdIds.collegeIds.map(String) } }),
      AttendanceFinalisationLock.deleteMany({ college_id: { $in: createdIds.collegeIds.map(String) } }),
      AttendanceAuditLog.deleteMany({ college_id: { $in: createdIds.collegeIds.map(String) } }),
      Session.deleteMany({ college_id: { $in: createdIds.collegeIds.map(String) } }),
      FacultyTeachingAssignment.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      SubjectRegistration.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      SubjectOffering.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      AcademicHold.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      AcademicEnrolment.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      AcademicTerm.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      AcademicYear.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      Section.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      Subject.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      Course.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      Department.deleteMany({ college_id: { $in: createdIds.collegeIds } }),
      UserSession.deleteMany({ userId: { $in: createdIds.userEmails } }),
      User.deleteMany({ email: { $in: createdIds.userEmails } }),
      College.deleteMany({ _id: { $in: createdIds.collegeIds } }),
    ]).catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Test suite failed:', err);
    process.exit(1);
  });
