'use strict';

process.env.NODE_ENV = 'test';
const assert = require('assert');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const { spawn } = require('child_process');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const User = require('../../src/models/User');
const College = require('../../src/models/College');
const Department = require('../../src/models/Department');
const Course = require('../../src/models/Course');
const Subject = require('../../src/models/Subject');
const Section = require('../../src/models/Section');
const AcademicYear = require('../../src/models/AcademicYear');
const Holiday = require('../../src/models/Holiday');
const Timetable = require('../../src/models/Timetable');
const Session = require('../../src/models/Session');
const Attendance = require('../../src/models/Attendance');
const AttendanceDispute = require('../../src/models/AttendanceDispute');
const Leave = require('../../src/models/Leave');
const Announcement = require('../../src/models/Announcement');
const CampusDevice = require('../../src/models/CampusDevice');
const BiometricProfile = require('../../src/models/BiometricProfile');
const GuardianRelationship = require('../../src/models/GuardianRelationship');
const ReportJob = require('../../src/models/ReportJob');
const DataGovernanceRequest = require('../../src/models/DataGovernanceRequest');
const BackupMetadata = require('../../src/models/BackupMetadata');
const UserSession = require('../../src/models/UserSession');
const Notification = require('../../src/models/Notification');
const SystemAuditLog = require('../../src/models/SystemAuditLog');
const AuthService = require('../../src/services/authService');

const PORT = process.env.TEST_PORT || '8029';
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
  return { status: res.status, body: json };
}

async function waitForServer(retries = 120) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${BASE_URL}/liveness`);
      if (res.ok) return;
    } catch { }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server at ${BASE_URL} did not become ready in time`);
}

async function run() {
  const serverProc = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '../..'),
    env: { ...process.env, NODE_ENV: 'test', PORT },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  serverProc.stderr.on('data', (d) => process.stderr.write(d));

  try {
    await waitForServer();
    const mongoUrl = process.env.MONGODB_URL || process.env.MONGO_URI;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await mongoose.connect(mongoUrl, {
          dbName: process.env.DATABASE_NAME || process.env.DB_NAME || 'smartface',
          serverSelectionTimeoutMS: 8000,
        });
        break;
      } catch (err) {
        if (attempt === 3) throw err;
        try { require('dns').setServers(['8.8.8.8', '1.1.1.1']); } catch { }
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    const ts = Date.now();
    const adminAEmail = `ent_admin_a_${ts}@test.edu`;
    const adminBEmail = `ent_admin_b_${ts}@test.edu`;
    const teacherAEmail = `ent_teach_a_${ts}@test.edu`;
    const studentAEmail = `ent_stu_a_${ts}@test.edu`;
    const studentBEmail = `ent_stu_b_${ts}@test.edu`;
    const parentAEmail = `ent_par_a_${ts}@test.edu`;
    const createdCollegeIds = [];
    const createdUserEmails = [];

    try {
      const collegeA = await College.create({ name: `EntAdminA_${ts}`, code: `EAA${ts}` });
      createdCollegeIds.push(collegeA._id);
      const collegeB = await College.create({ name: `EntAdminB_${ts}`, code: `EAB${ts}` });
      createdCollegeIds.push(collegeB._id);

      const [adminA, adminB, teacherA, studentA, studentB, parentA] = await User.insertMany([
        { email: adminAEmail, full_name: 'Admin A', role: 'admin', college: collegeA.name, college_id: collegeA._id.toString() },
        { email: adminBEmail, full_name: 'Admin B', role: 'admin', college: collegeB.name, college_id: collegeB._id.toString() },
        { email: teacherAEmail, full_name: 'Teacher A', role: 'teacher', college: collegeA.name, college_id: collegeA._id.toString(), department: 'CSE' },
        { email: studentAEmail, full_name: 'Student A', role: 'student', college: collegeA.name, college_id: collegeA._id.toString(), department: 'CSE', semester: '3', section: 'A', student_id: `EUSNA${ts}` },
        { email: studentBEmail, full_name: 'Student B', role: 'student', college: collegeB.name, college_id: collegeB._id.toString(), department: 'ECE', semester: '5', section: 'B', student_id: `EUSNB${ts}` },
        { email: parentAEmail, full_name: 'Parent A', role: 'parent', college: collegeA.name, college_id: collegeA._id.toString() },
      ]);
      createdUserEmails.push(adminAEmail, adminBEmail, teacherAEmail, studentAEmail, studentBEmail, parentAEmail);

      const tokAdminA = AuthService.createAccessToken({ sub: adminAEmail, role: 'admin' });
      const tokAdminB = AuthService.createAccessToken({ sub: adminBEmail, role: 'admin' });
      const tokTeacherA = AuthService.createAccessToken({ sub: teacherAEmail, role: 'teacher' });
      const tokStudentA = AuthService.createAccessToken({ sub: studentAEmail, role: 'student' });
      const tokParentA = AuthService.createAccessToken({ sub: parentAEmail, role: 'parent' });

      console.log('🧪 Running Enterprise Admin Portal Full CRUD, Security & Cross-Role E2E Tests...');

      // 1. Academic hierarchy CRUD: Dept -> Course -> Subject -> Section -> Year -> Holiday
      const dRes = await request('POST', '/management/departments', tokAdminA, { name: 'Computer Science', code: `CS${ts}` });
      assert.strictEqual(dRes.status, 201, 'Create department');
      const deptId = dRes.body.department.id;

      const cRes = await request('POST', '/management/courses', tokAdminA, { department_id: deptId, name: 'B.Tech CSE', code: `BTCSE${ts}` });
      assert.strictEqual(cRes.status, 201, 'Create course');
      const courseId = cRes.body.course.id;

      // Cross-tenant section creation must be blocked
      const crossSec = await request('POST', '/management/sections', tokAdminB, { course_id: courseId, name: 'X', semester: 1, academic_year: '2026-2027' });
      assert.strictEqual(crossSec.status, 403, 'Cross-tenant section creation must return 403');

      const sRes = await request('POST', '/management/sections', tokAdminA, { course_id: courseId, name: 'A', semester: 3, academic_year: '2026-2027', classroom: 'LH-201' });
      assert.strictEqual(sRes.status, 201, 'Create section');
      const sectionId = sRes.body.section.id;

      const subRes = await request('POST', '/management/subjects', tokAdminA, { department_id: deptId, course_id: courseId, name: 'Algorithms', code: `ALG${ts}`, semester: 3, delivery_mode: 'theory' });
      assert.strictEqual(subRes.status, 201, 'Create subject');
      const subjectId = subRes.body.subject.id;

      const yrRes = await request('POST', '/management/academic-years', tokAdminA, { name: `2026-2027-${ts}`, start_date: '2026-07-01', end_date: '2027-05-31' });
      assert.strictEqual(yrRes.status, 201, 'Create academic year');
      const yrId = yrRes.body.academic_year.id;
      const yrAct = await request('POST', `/management/academic-years/${yrId}/activate`, tokAdminA);
      assert.strictEqual(yrAct.status, 200, 'Activate academic year');

      // Holiday creation fix verification (previously failed because Holiday required title)
      const holRes = await request('POST', '/management/holidays', tokAdminA, { name: 'Founder Day', date: '2026-10-02' });
      assert.strictEqual(holRes.status, 201, 'Create holiday must succeed with title mapping');

      // 2. Teacher assignment & Timetable + conflict prevention
      const assignRes = await request('POST', `/management/teachers/${teacherA._id}/assign`, tokAdminA, {
        department: 'CSE',
        assigned_subjects: ['Algorithms'],
        assigned_sections: ['A'],
      });
      assert.strictEqual(assignRes.status, 200, 'Assign teacher subjects/sections');

      const tt1 = await request('POST', '/academic/timetable', tokAdminA, {
        user_id: 'CSE_3_A',
        subject: 'Algorithms',
        day: 'Monday',
        time: '09:00-10:00',
        room: 'LH-201',
        teacher_email: teacherAEmail,
      });
      assert.strictEqual(tt1.status, 201, 'Create timetable slot');

      const ttConflict = await request('POST', '/academic/timetable', tokAdminA, {
        user_id: 'CSE_3_B',
        subject: 'Databases',
        day: 'Monday',
        time: '09:00-10:00',
        room: 'LH-201',
        teacher_email: teacherAEmail,
      });
      assert.strictEqual(ttConflict.status, 409, 'Double-booked room/teacher must be rejected with 409');

      // Student receives authorised timetable
      const stuTt = await request('GET', '/academic/timetable', tokStudentA);
      assert.strictEqual(stuTt.status, 200);
      assert.ok(Array.isArray(stuTt.body) && stuTt.body.some((slot) => slot.subject === 'Algorithms'), 'Student sees published timetable');

      // 3. Optimistic concurrency check on user edit
      const staleUpdate = await request('PUT', `/management/users/${studentA._id}`, tokAdminA, { full_name: 'Stale', if_version: 999 });
      assert.strictEqual(staleUpdate.status, 409, 'Stale if_version must return 409 conflict');

      // 4. Cross-tenant attendance read IDOR regression check!
      const crossAttRead = await request('GET', `/attendance/student/${encodeURIComponent(studentBEmail)}`, tokAdminA);
      assert.strictEqual(crossAttRead.status, 403, 'Cross-tenant student attendance read must be 403');

      // 5. Cross-tenant notification read IDOR check!
      await Notification.create({ user_id: studentBEmail, title: 'Secret', message: 'Tenant B private', type: 'info' });
      const crossNotif = await request('GET', `/notifications/${encodeURIComponent(studentBEmail)}`, tokAdminA);
      assert.strictEqual(crossNotif.status, 403, 'Cross-tenant notification read must be 403');

      // 6. Cross-tenant SIS configure check!
      const crossSis = await request('POST', '/sis/configure', tokAdminA, { collegeCode: collegeB.code, provider: 'canvas' });
      assert.strictEqual(crossSis.status, 403, 'Cross-tenant SIS configure must be 403');

      // 7. Teacher starts session, Student checks in, Admin corrects attendance & finalises session
      const startSess = await request('POST', '/sessions/start', tokTeacherA, { subject: 'Algorithms', room: 'LH-201', duration_minutes: 60 });
      assert.strictEqual(startSess.status, 200);
      const sessionId = startSess.body.session_id;
      const qrRes = await request('GET', `/sessions/${sessionId}/qr-token`, tokTeacherA);
      assert.strictEqual(qrRes.status, 200);

      const markQr = await request('POST', '/attendance/mark', tokStudentA, { session_id: sessionId, qr_code: qrRes.body.token });
      assert.strictEqual(markQr.status, 200);
      const attendanceId = markQr.body.attendance_id;

      // Admin views institution ledger & applies audited correction
      const ledgerRes = await request('GET', '/management/attendance', tokAdminA);
      assert.strictEqual(ledgerRes.status, 200);
      assert.ok(ledgerRes.body.records.some((r) => r.id === attendanceId));

      const corrRes = await request('POST', `/management/attendance/${attendanceId}/correct`, tokAdminA, { status: 'Late', reason: 'Arrived after grace window' });
      assert.strictEqual(corrRes.status, 200);
      assert.strictEqual(corrRes.body.record.status, 'Late');
      assert.strictEqual(corrRes.body.record.previous_status, 'Present');

      // Finalise session -> silent reopen must be blocked (409)
      const finRes = await request('POST', `/management/sessions/${sessionId}/finalise`, tokAdminA, { reason: 'Lecture complete' });
      assert.strictEqual(finRes.status, 200);
      const reopenFin = await request('PATCH', `/management/sessions/${sessionId}/status`, tokAdminA, { is_active: true, reason: 'Try silent reopen' });
      assert.strictEqual(reopenFin.status, 409, 'Finalised session must not silently reopen');

      // 8. Uncontrolled cascade delete protection on Student with attendance history
      const depDelBlock = await request('DELETE', `/management/users/${studentA._id}`, tokAdminA);
      assert.strictEqual(depDelBlock.status, 409, 'Deleting student with attendance records must be blocked (409)');

      // 9. Transfer student section while preserving historical attendance
      const transRes = await request('POST', `/management/users/${studentA._id}/transfer`, tokAdminA, { section: 'B', semester: '4', reason: 'Section rebalance' });
      assert.strictEqual(transRes.status, 200);
      const histAtt = await Attendance.findById(attendanceId).lean();
      assert.strictEqual(histAtt.semester, '3', 'Historical attendance semester must remain preserved after transfer');

      // 10. Guardian link -> Parent access -> Guardian revoke -> Parent loses access
      const linkRes = await request('POST', '/management/parents/link', tokAdminA, { parent_email: parentAEmail, student_email: studentAEmail });
      assert.strictEqual(linkRes.status, 200);
      const wardBefore = await request('GET', `/parent/child/dashboard/${encodeURIComponent(studentAEmail)}`, tokParentA);
      assert.strictEqual(wardBefore.status, 200, 'Linked parent can view ward dashboard');

      const unlinkRes = await request('DELETE', '/management/parents/unlink', tokAdminA, { parent_email: parentAEmail, student_email: studentAEmail, reason: 'Term ended' });
      assert.strictEqual(unlinkRes.status, 200);
      const wardAfter = await request('GET', `/parent/child/dashboard/${encodeURIComponent(studentAEmail)}`, tokParentA);
      assert.strictEqual(wardAfter.status, 403, 'Revoked parent must immediately lose ward access');

      // 11. Announcements fix verification (previously failed because body vs message)
      const annDraft = await request('POST', '/management/announcements', tokAdminA, { title: 'Exam Schedule', body: 'Midterms start next Monday.', target_role: 'student', status: 'draft' });
      assert.strictEqual(annDraft.status, 201, 'Announcement draft creation must succeed');
      const annId = annDraft.body.announcement.id;
      const annPub = await request('POST', `/management/announcements/${annId}/publish`, tokAdminA);
      assert.strictEqual(annPub.status, 200);
      const annDelBlocked = await request('DELETE', `/management/announcements/${annId}`, tokAdminA);
      assert.strictEqual(annDelBlocked.status, 409, 'Published announcement cannot be hard-deleted');

      // 12. Device registration must NOT fabricate last_heartbeat
      const devRes = await request('POST', '/management/devices', tokAdminA, { device_id: `ENT_DEV_${ts}`, name: 'Lab Scanner' });
      assert.strictEqual(devRes.status, 201);
      assert.strictEqual(devRes.body.device.last_heartbeat, null, 'Newly registered device must not fabricate online heartbeat');
      const connRes = await request('GET', `/management/devices/${devRes.body.device.id}/connectivity`, tokAdminA);
      assert.strictEqual(connRes.status, 200);
      assert.strictEqual(connRes.body.online, false);

      // 13. Anti-escalation & final-admin protection
      const selfEsc = await request('POST', `/management/users/${adminA._id}/permissions`, tokAdminA, { role: 'super_admin' });
      assert.strictEqual(selfEsc.status, 403, 'Self-escalation must be blocked');
      const badRole = await request('POST', '/management/roles', tokAdminA, { name: 'rogue', permissions: ['colleges:manage'] });
      assert.strictEqual(badRole.status, 403, 'Granting platform permission colleges:manage must be blocked');

      // 14. Reports & Data Governance & Backup isolation
      const rptRes = await request('POST', '/management/reports/generate', tokAdminA, { category: 'student_attendance', format: 'csv' });
      assert.strictEqual(rptRes.status, 201);
      const bkB = await BackupMetadata.create({ backup_id: `bk_B_${ts}`, college_id: collegeB._id.toString(), backup_type: 'MANUAL', status: 'SUCCESS', storage_location: 's3://b', restore_point: new Date() });
      const bkListA = await request('GET', '/management/backups', tokAdminA);
      assert.strictEqual(bkListA.status, 200);
      assert.ok(!bkListA.body.backups.some((b) => b.id === bkB._id.toString()), 'Tenant A must not see Tenant B backups');

      // 15. Audit trail populated and immutable (no delete route)
      const audRes = await request('GET', '/management/audit-logs', tokAdminA);
      assert.strictEqual(audRes.status, 200);
      assert.ok(audRes.body.system_logs.length >= 5, 'Consequential operations recorded in protected audit trail');
      const audCsv = await request('GET', '/management/audit-logs/export', tokAdminA);
      assert.strictEqual(audCsv.status, 200);

      console.log('✅ All Enterprise Admin Portal CRUD, Security, Isolation & E2E tests passed!');
    } finally {
      const collegeIdStrs = createdCollegeIds.map((id) => id.toString());
      if (createdUserEmails.length > 0) {
        await User.deleteMany({ email: { $in: createdUserEmails } });
        await UserSession.deleteMany({ userId: { $in: createdUserEmails } });
      }
      if (createdCollegeIds.length > 0) {
        const testDeptIds = await Department.find({ college_id: { $in: createdCollegeIds } }).distinct('_id');
        const testCourseIds = await Course.find({ $or: [{ department_id: { $in: testDeptIds } }, { code: `BTCSE${ts}` }] }).distinct('_id');
        await Section.deleteMany({ course_id: { $in: testCourseIds } });
        await Course.deleteMany({ _id: { $in: testCourseIds } });
        await Department.deleteMany({ college_id: { $in: createdCollegeIds } });
        await Subject.deleteMany({ college_id: { $in: createdCollegeIds } });
        await AcademicYear.deleteMany({ college_id: { $in: createdCollegeIds } });
        await Holiday.deleteMany({ college_id: { $in: collegeIdStrs } });
        await Timetable.deleteMany({ college_id: { $in: collegeIdStrs } });
        await Announcement.deleteMany({ college_id: { $in: collegeIdStrs } });
        await CampusDevice.deleteMany({ college_id: { $in: collegeIdStrs } });
        await ReportJob.deleteMany({ college_id: { $in: collegeIdStrs } });
        await BackupMetadata.deleteMany({ college_id: { $in: collegeIdStrs } });
        await College.deleteMany({ _id: { $in: createdCollegeIds } });
      }
      await Session.deleteMany({ teacher_id: teacherAEmail });
      await Attendance.deleteMany({ student_email: { $in: [studentAEmail, studentBEmail] } });
      await AttendanceDispute.deleteMany({ student_email: { $in: [studentAEmail, studentBEmail] } });
      await Leave.deleteMany({ user_id: { $in: [studentAEmail, studentBEmail] } });
      await GuardianRelationship.deleteMany({ parent_email: parentAEmail });
      await Notification.deleteMany({ user_id: { $in: [studentAEmail, studentBEmail, parentAEmail] } });
      await mongoose.disconnect();
    }
  } finally {
    try { serverProc.kill('SIGTERM'); } catch { }
  }
}

run().catch(async (err) => {
  console.error('❌ Test failed:', err);
  try { await mongoose.disconnect(); } catch { }
  process.exit(1);
});
