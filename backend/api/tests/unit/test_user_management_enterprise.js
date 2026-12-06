'use strict';

process.env.NODE_ENV = 'test';
const assert = require('assert');
const crypto = require('crypto');
const mongoose = require('mongoose');
const dotenv = require('dotenv');
const path = require('path');
const { spawn } = require('child_process');

dotenv.config({ path: path.join(__dirname, '../../.env') });

const User = require('../../src/models/User');
const College = require('../../src/models/College');
const Invitation = require('../../src/models/Invitation');
const UserSession = require('../../src/models/UserSession');
const Session = require('../../src/models/Session');
const Attendance = require('../../src/models/Attendance');
const GuardianRelationship = require('../../src/models/GuardianRelationship');
const SystemAuditLog = require('../../src/models/SystemAuditLog');
const AuthService = require('../../src/services/authService');

const PORT = process.env.TEST_PORT || '8049';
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
  return { status: res.status, headers: res.headers, body: json, rawText: text };
}

async function waitForServer(retries = 120) {
  for (let i = 0; i < retries; i++) {
    try {
      const r = await fetch(`${BASE_URL}/liveness`);
      if (r.ok) return;
    } catch { }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Server at ${BASE_URL} failed to become ready`);
}

async function connectMongo(mongoUrl) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await mongoose.connect(mongoUrl, {
        dbName: process.env.DATABASE_NAME || process.env.DB_NAME || 'smartface',
        serverSelectionTimeoutMS: 8000,
      });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      try { require('dns').setServers(['8.8.8.8', '1.1.1.1']); } catch { }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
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
    await connectMongo(process.env.MONGODB_URL || process.env.MONGO_URI);

    const ts = Date.now();
    const collegeA = await College.create({ name: `UMColA_${ts}`, code: `UMA${ts}` });
    const collegeB = await College.create({ name: `UMColB_${ts}`, code: `UMB${ts}` });

    const adminAEmail = `um_admin_a_${ts}@test.edu`;
    const adminBEmail = `um_admin_b_${ts}@test.edu`;
    const superEmail = `um_super_${ts}@test.edu`;
    const teacherAEmail = `um_teach_a_${ts}@test.edu`;
    const parentAEmail = `um_par_a_${ts}@test.edu`;
    const multiEmail = `um_multi_${ts}@test.edu`;
    const invitedStudentEmail = `um_stu_inv_${ts}@test.edu`;

    const [adminA, adminB, superUser, teacherA, parentA, multiUser] = await User.insertMany([
      { email: adminAEmail, full_name: 'Admin A', role: 'admin', college: collegeA.name, college_id: collegeA._id.toString() },
      { email: adminBEmail, full_name: 'Admin B', role: 'admin', college: collegeB.name, college_id: collegeB._id.toString() },
      { email: superEmail, full_name: 'Hidden Super', role: 'super_admin', college: collegeA.name, college_id: collegeA._id.toString() },
      { email: teacherAEmail, full_name: 'Prof A', role: 'teacher', college: collegeA.name, college_id: collegeA._id.toString(), department: 'CSE' },
      { email: parentAEmail, full_name: 'Parent A', role: 'parent', college: collegeA.name, college_id: collegeA._id.toString() },
      {
        email: multiEmail,
        full_name: 'Multi Inst User',
        role: 'teacher',
        college: collegeA.name,
        college_id: collegeA._id.toString(),
        institutions: [
          { college_id: collegeA._id.toString(), college_name: collegeA.name, role: 'teacher', status: 'active' },
          { college_id: collegeB._id.toString(), college_name: collegeB.name, role: 'teacher', status: 'active' },
        ],
      },
    ]);

    const tokAdminA = AuthService.createAccessToken({ sub: adminAEmail, role: 'admin' });
    const tokAdminB = AuthService.createAccessToken({ sub: adminBEmail, role: 'admin' });
    const tokTeacherA = AuthService.createAccessToken({ sub: teacherAEmail, role: 'teacher' });
    const tokParentA = AuthService.createAccessToken({ sub: parentAEmail, role: 'parent' });
    const cleanupEmails = [adminAEmail, adminBEmail, superEmail, teacherAEmail, parentAEmail, multiEmail, invitedStudentEmail, `um_bulk_ok_${ts}@test.edu`, `um_disposable_${ts}@test.edu`];

    try {
      console.log('🧪 Running Enterprise User Management Centre Security & E2E Tests...');

      // 1. Centralised directory excludes super_admin for institutional admin & supports filters
      const dirRes = await request('GET', '/api/v1/admin/users?limit=50', tokAdminA);
      assert.strictEqual(dirRes.status, 200);
      assert.ok(!dirRes.body.users.some((u) => u.role === 'super_admin'), 'Super Admin must be excluded from institutional directory');
      assert.ok(!dirRes.body.users.some((u) => u.email === adminBEmail), 'Other institution users must be isolated');

      // 2. Admin provisions invited student + check duplicate student_id conflict + staff/teacher blocked on public register
      const createStu = await request('POST', '/api/v1/admin/users', tokAdminA, {
        email: invitedStudentEmail,
        full_name: 'Invited Scholar',
        role: 'student',
        student_id: `UMUSN${ts}`,
        department: 'CSE',
        semester: '3',
        section: 'A',
        send_invite: true,
      });
      assert.strictEqual(createStu.status, 201, 'Create invited student');
      assert.strictEqual(createStu.body.user.account_status, 'invited');
      assert.ok(!createStu.body.user.password, 'Password hash must never leak');
      const stuId = createStu.body.user.id;

      // Duplicate student_id must be rejected with 409
      const dupSid = await request('POST', '/api/v1/admin/users', tokAdminA, {
        email: `dup_sid_${ts}@test.edu`,
        full_name: 'Dup ID',
        role: 'student',
        student_id: `UMUSN${ts}`,
      });
      assert.strictEqual(dupSid.status, 409, 'Duplicate institutional identifier must return 409');

      // 3. Simulate student onboarding activation + password setup + check Student can view details
      await User.updateOne({ _id: stuId }, { $set: { account_status: 'active', email_verified: true, setup_completed: true, 'institutions.0.status': 'active' } });
      const tokStu = AuthService.createAccessToken({ sub: invitedStudentEmail, role: 'student' });

      const detailRes = await request('GET', `/api/v1/admin/users/${stuId}`, tokAdminA);
      assert.strictEqual(detailRes.status, 200);
      assert.strictEqual(detailRes.body.user.email, invitedStudentEmail);
      assert.ok(!detailRes.body.user.password && !detailRes.body.user.totp_secret_encrypted);

      // 4. Generic PATCH /users/:id blocks high-risk fields & checks if_version concurrency
      const badPatch = await request('PATCH', `/api/v1/admin/users/${stuId}`, tokAdminA, { role: 'admin' });
      assert.strictEqual(badPatch.status, 400, 'Generic profile PATCH must reject high-risk role escalation');

      const goodPatch = await request('PATCH', `/api/v1/admin/users/${stuId}`, tokAdminA, { full_name: 'Invited Scholar Verified', if_version: detailRes.body.user.version });
      assert.strictEqual(goodPatch.status, 200);
      assert.strictEqual(goodPatch.body.user.full_name, 'Invited Scholar Verified');

      const stalePatch = await request('PATCH', `/api/v1/admin/users/${stuId}`, tokAdminA, { full_name: 'Stale', if_version: detailRes.body.user.version });
      assert.strictEqual(stalePatch.status, 409, 'Stale version must return 409');

      // 5. Assign teacher subjects/sections + Student & Teacher access + Attendance recorded
      await request('POST', `/api/v1/admin/teachers/${teacherA._id}/assign`, tokAdminA, { assigned_subjects: ['OS'], assigned_sections: ['A'] });
      const sess = await Session.create({
        subject: 'OS',
        teacher_id: teacherAEmail,
        qr_code: crypto.randomBytes(32).toString('hex'),
        is_active: true,
        status: 'active',
        college_id: collegeA._id.toString(),
      });
      const qr = await request('GET', `/sessions/${sess._id}/qr-token`, tokTeacherA);
      assert.strictEqual(qr.status, 200);
      const mark = await request('POST', '/attendance/mark', tokStu, { session_id: sess._id.toString(), qr_code: qr.body.token });
      assert.strictEqual(mark.status, 200);
      const attId = mark.body.attendance_id;

      // 6. Guardian link -> Parent accesses ward -> Transfer student -> Historical semester preserved
      await request('POST', '/management/parents/link', tokAdminA, { parent_email: parentAEmail, student_email: invitedStudentEmail });
      const pDash1 = await request('GET', `/parent/child/dashboard/${encodeURIComponent(invitedStudentEmail)}`, tokParentA);
      assert.strictEqual(pDash1.status, 200);

      const xfer = await request('POST', `/api/v1/admin/users/${stuId}/transfer`, tokAdminA, { section: 'B', semester: '4', reason: 'Mid-year rebalance' });
      assert.strictEqual(xfer.status, 200);
      const attDoc = await Attendance.findById(attId).lean();
      assert.strictEqual(attDoc.semester, '3', 'Historical attendance semester must be preserved on transfer');

      // 7. Admin recovery request must NOT leak OTPs or tokens
      const recRes = await request('POST', `/api/v1/admin/users/${stuId}/recovery-request`, tokAdminA);
      assert.strictEqual(recRes.status, 200);
      assert.ok(!recRes.body.otp && !recRes.body.token && !recRes.body.reset_token, 'Recovery endpoint must never leak OTP/tokens');

      // 8. Suspend membership -> Student denied institutional access -> Reactivate -> Access resumes
      const suspRes = await request('POST', `/api/v1/admin/users/${stuId}/suspend`, tokAdminA, { reason: 'Fee clearance hold' });
      assert.strictEqual(suspRes.status, 200);
      assert.strictEqual(suspRes.body.membership_status, 'suspended');
      const stuBlocked = await request('GET', '/academic/timetable', tokStu);
      assert.strictEqual(stuBlocked.status, 401, 'Suspended institutional account session must be rejected');

      const reactRes = await request('POST', `/api/v1/admin/users/${stuId}/reactivate`, tokAdminA, { reason: 'Hold cleared' });
      assert.strictEqual(reactRes.status, 200);
      assert.strictEqual(reactRes.body.membership_status, 'active');
      const stuOkAgain = await request('GET', '/academic/timetable', tokStu);
      assert.strictEqual(stuOkAgain.status, 200);

      // 9. Multi-institution isolation: Admin A suspending multiUser preserves Tenant B membership & session!
      const tokMultiA = AuthService.createAccessToken({ sub: multiEmail, role: 'teacher' });
      const sessBToken = AuthService.createAccessToken({ sub: multiEmail, role: 'teacher' });
      await UserSession.create([
        { userId: multiEmail, college_id: collegeA._id.toString(), device: 'Chrome A', ip: '127.0.0.1', tokenHash: crypto.createHash('sha256').update(tokMultiA).digest('hex'), expiry: new Date(Date.now() + 3600000) },
        { userId: multiEmail, college_id: collegeB._id.toString(), device: 'Chrome B', ip: '127.0.0.1', tokenHash: crypto.createHash('sha256').update(sessBToken).digest('hex'), expiry: new Date(Date.now() + 3600000) },
      ]);

      const suspMulti = await request('POST', `/api/v1/admin/users/${multiUser._id}/suspend`, tokAdminA, { reason: 'Contract ended in A' });
      assert.strictEqual(suspMulti.status, 200);
      assert.strictEqual(suspMulti.body.multi_institution_preserved, true);
      assert.strictEqual(suspMulti.body.account_status, 'active', 'Global status stays active for remaining institution B');
      const remSessB = await UserSession.countDocuments({ userId: multiEmail, college_id: collegeB._id.toString() });
      assert.strictEqual(remSessB, 1, 'Institution B session must remain untouched');
      const multiCanUseB = await request('GET', '/academic/timetable', sessBToken);
      assert.strictEqual(multiCanUseB.status, 200, 'Multi-institution user stays active in College B');

      // 10. Session inspection & revocation (must never return tokenHash)
      const listSess = await request('GET', `/api/v1/admin/users/${stuId}/sessions`, tokAdminA);
      assert.strictEqual(listSess.status, 200);
      assert.ok(listSess.body.sessions.every((s) => !s.tokenHash && !s.refreshTokenHash), 'Session listing must strip credential hashes');
      const revSess = await request('POST', `/api/v1/admin/users/${stuId}/revoke-session`, tokAdminA, { reason: 'Lost laptop' });
      assert.strictEqual(revSess.status, 200);

      // 11. Role assignment & revocation anti-escalation
      const assignRoleRes = await request('POST', `/api/v1/admin/users/${teacherA._id}/assign-role`, tokAdminA, { role: 'hod', department_scope: 'CSE' });
      assert.strictEqual(assignRoleRes.status, 200);
      assert.strictEqual(assignRoleRes.body.role, 'hod');
      const escalRes = await request('POST', `/api/v1/admin/users/${teacherA._id}/assign-role`, tokAdminA, { role: 'super_admin' });
      assert.strictEqual(escalRes.status, 403);
      const revRoleRes = await request('POST', `/api/v1/admin/users/${teacherA._id}/revoke-role`, tokAdminA, { fallback_role: 'teacher' });
      assert.strictEqual(revRoleRes.status, 200);
      assert.strictEqual(revRoleRes.body.role, 'teacher');

      // 12. Guardian unlink -> Parent loses access immediately
      await request('DELETE', '/management/parents/unlink', tokAdminA, { parent_email: parentAEmail, student_email: invitedStudentEmail });
      const pDashAfter = await request('GET', `/parent/child/dashboard/${encodeURIComponent(invitedStudentEmail)}`, tokParentA);
      assert.strictEqual(pDashAfter.status, 403);

      // 13. Archive -> Restore -> Protected delete 409 -> Safe clean user delete 200
      const archRes = await request('POST', `/api/v1/admin/users/${stuId}/archive`, tokAdminA, { reason: 'Graduated' });
      assert.strictEqual(archRes.status, 200);
      const restRes = await request('POST', `/api/v1/admin/users/${stuId}/restore`, tokAdminA);
      assert.strictEqual(restRes.status, 200);
      const delBlock = await request('DELETE', `/api/v1/admin/users/${stuId}`, tokAdminA);
      assert.strictEqual(delBlock.status, 409, 'Deleting student with attendance history must return 409');

      // Clean disposable user without dependencies CAN be deleted safely
      const disp = await request('POST', '/api/v1/admin/users', tokAdminA, { email: `um_disposable_${ts}@test.edu`, full_name: 'Disposable', role: 'staff' });
      assert.strictEqual(disp.status, 201);
      const delOk = await request('DELETE', `/api/v1/admin/users/${disp.body.user.id}`, tokAdminA);
      assert.strictEqual(delOk.status, 200);

      // 14. CSV Import Preview + Formula Injection Defense + Partial Outcome + Export Neutralization
      const impPreview = await request('POST', '/api/v1/admin/users/import/preview', tokAdminA, {
        csv_text: `email,full_name,role\n=cmd|'/C calc'!A0@evil.com,=HYPERLINK,student\num_bulk_ok_${ts}@test.edu,Bulk Valid,student\n${adminAEmail},Dup Admin,admin\n`,
      });
      assert.strictEqual(impPreview.status, 200);
      assert.strictEqual(impPreview.body.valid_count, 1);
      assert.strictEqual(impPreview.body.error_count, 2);
      assert.ok(impPreview.body.failed_rows_csv.includes('formula') || impPreview.body.failed_rows_csv.length > 0);

      const impConfirm = await request('POST', '/api/v1/admin/users/import/confirm', tokAdminA, {
        csv_text: `email,full_name,role\num_bulk_ok_${ts}@test.edu,Bulk Valid,student\n${adminAEmail},Dup,admin\n`,
        send_invites: true,
      });
      assert.strictEqual(impConfirm.status, 201);
      assert.strictEqual(impConfirm.body.inserted_count, 1);
      assert.strictEqual(impConfirm.body.partial_success, true);

      // Export formula-injection verification
      await User.updateOne({ email: `um_bulk_ok_${ts}@test.edu` }, { $set: { designation: '=1+1' } });
      const expRes = await request('GET', '/api/v1/admin/users/export?format=csv', tokAdminA);
      assert.strictEqual(expRes.status, 200);
      assert.ok(!expRes.rawText.includes(',"=1+1"'), 'Formula payload in export must be prefixed with single quote');

      // 15. Cross-tenant checks & immutable audit trail verification
      const crossView = await request('GET', `/api/v1/admin/users/${stuId}`, tokAdminB);
      assert.strictEqual(crossView.status, 403);
      const logsCount = await SystemAuditLog.countDocuments({ 'details.college_id': collegeA._id.toString() });
      assert.ok(logsCount >= 6, 'Consequential user lifecycle actions must be audited');

      console.log('✅ All Enterprise User Management Centre Security, Lifecycle & E2E tests passed!');
    } finally {
      await User.deleteMany({ email: { $in: cleanupEmails } });
      await Invitation.deleteMany({ email: { $in: cleanupEmails } });
      await UserSession.deleteMany({ userId: { $in: cleanupEmails } });
      await Session.deleteMany({ teacher_id: teacherAEmail });
      await Attendance.deleteMany({ student_email: invitedStudentEmail });
      await GuardianRelationship.deleteMany({ parent_email: parentAEmail });
      await SystemAuditLog.deleteMany({ 'details.college_id': { $in: [collegeA._id.toString(), collegeB._id.toString()] } });
      await College.deleteMany({ _id: { $in: [collegeA._id, collegeB._id] } });
      await mongoose.disconnect();
    }
  } finally {
    try { serverProc.kill('SIGTERM'); } catch { }
  }
}

run().catch(async (err) => {
  console.error('❌ User Management Test Failed:', err);
  try { await mongoose.disconnect(); } catch { }
  process.exit(1);
});
