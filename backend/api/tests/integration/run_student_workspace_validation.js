'use strict';

const assert = require('assert');
const path = require('path');
const http = require('http');
const express = require('express');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '../../.env') });
process.env.NODE_ENV = 'test';

const MONGODB_URL = process.env.MONGODB_URL || 'mongodb://127.0.0.1:27017/smartface';

const User = require('../../src/models/User');
const Holiday = require('../../src/models/Holiday');
const Announcement = require('../../src/models/Announcement');
const Leave = require('../../src/models/Leave');
const Attendance = require('../../src/models/Attendance');
const AttendanceDispute = require('../../src/models/AttendanceDispute');
const GuardianRelationship = require('../../src/models/GuardianRelationship');
const Notification = require('../../src/models/Notification');
const ReportJob = require('../../src/models/ReportJob');
const SupportTicket = require('../../src/models/SupportTicket');
const Timetable = require('../../src/models/Timetable');
const AuthService = require('../../src/services/authService');
const { awaitPendingJobs } = require('../../src/utils/jobTracker');

async function reqJson(url, opts = {}) {
  const res = await fetch(url, opts);
  let body = null;
  const text = await res.text();
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, text, headers: res.headers };
}

async function runWorkspaceValidation() {
  console.log('======================================================================');
  console.log('🧪 SMARTFACE STUDENT WORKSPACE — SECURITY & FEATURE VALIDATION SUITE');
  console.log('======================================================================');

  await mongoose.connect(MONGODB_URL, { dbName: 'smartface' });

  const ts = Date.now();
  const studentAEmail = `ws_student_a_${ts}@smartface.pro`;
  const studentBEmail = `ws_student_b_${ts}@smartface.pro`;
  const parentEmail = `ws_parent_${ts}@smartface.pro`;
  const pw = 'Student@2026!';

  const app = express();
  app.use(express.json());
  app.use('/auth', require('../../src/routes/auth'));
  app.use('/api/v1', require('../../src/api/v1'));
  app.use('/sessions', require('../../src/routes/sessions'));
  app.use('/attendance', require('../../src/routes/attendance'));
  app.use('/leave', require('../../src/routes/leave'));
  app.use('/academic', require('../../src/routes/academic'));
  app.use('/notifications', require('../../src/routes/notifications'));
  app.use('/reports', require('../../src/routes/reports'));
  app.use('/parent', require('../../src/routes/parent'));
  app.use('/', require('../../src/routes/ai'));

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    const hashed = await AuthService.hashPassword(pw);
    await User.create([
      {
        email: studentAEmail,
        full_name: 'Workspace Student Alpha',
        role: 'student',
        password: hashed,
        college_id: `COL_A_${ts}`,
        college: 'Alpha Institute',
        department: 'CSE',
        course: 'B.Tech',
        semester: '6',
        section: 'A',
        student_id: `WSA-${ts}`,
        roll_number: `23CSE${String(ts).slice(-3)}`,
      },
      {
        email: studentBEmail,
        full_name: 'Workspace Student Beta',
        role: 'student',
        password: hashed,
        college_id: `COL_B_${ts}`,
        college: 'Beta Institute',
        department: 'ECE',
        semester: '4',
        section: 'B',
        student_id: `WSB-${ts}`,
      },
      {
        email: parentEmail,
        full_name: 'Workspace Guardian',
        role: 'parent',
        password: hashed,
        college_id: `COL_A_${ts}`,
      },
    ]);

    const loginA = await reqJson(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: studentAEmail, password: pw }),
    });
    assert.strictEqual(loginA.status, 200, 'Student A login must succeed');
    const tokenA = loginA.body.access_token;

    const loginB = await reqJson(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: studentBEmail, password: pw }),
    });
    assert.strictEqual(loginB.status, 200, 'Student B login must succeed');
    const tokenB = loginB.body.access_token;

    const loginP = await reqJson(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: parentEmail, password: pw }),
    });
    assert.strictEqual(loginP.status, 200, 'Parent login must succeed');
    const tokenP = loginP.body.access_token;

    const hA = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenA}` };
    const hB = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenB}` };
    const hP = { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenP}` };

    // 1. Unauthenticated access denied
    const unauthRes = await reqJson(`${baseUrl}/api/v1/student/digital-id`);
    assert.strictEqual(unauthRes.status, 401, 'Unauthenticated access must fail');
    console.log('✅ 1. Unauthenticated /api/v1/student access rejected (401)');

    // 2. Academic calendar & announcement tenant isolation
    const todayStr = new Date().toISOString().slice(0, 10);
    await Holiday.create([
      { college_id: `COL_A_${ts}`, date: todayStr, title: `Alpha Holiday ${ts}`, description: 'Alpha closed' },
      { college_id: `COL_B_${ts}`, date: todayStr, title: `Beta Secret Holiday ${ts}`, description: 'Beta closed' },
    ]);
    await Announcement.create([
      {
        college_id: `COL_A_${ts}`,
        title: `Alpha Announcement ${ts}`,
        message: 'For Alpha students',
        target_role: 'student',
        status: 'published',
        author_email: 'admin@alpha.edu',
      },
      {
        college_id: `COL_B_${ts}`,
        title: `Beta Private Announcement ${ts}`,
        message: 'For Beta students only',
        target_role: 'student',
        status: 'published',
        author_email: 'admin@beta.edu',
      },
    ]);

    const calA = await reqJson(`${baseUrl}/academic/calendar`, { headers: hA });
    assert.strictEqual(calA.status, 200);
    const holTitles = (calA.body.holidays || []).map((h) => h.title);
    assert.ok(holTitles.includes(`Alpha Holiday ${ts}`), 'Student A must see own college holiday');
    assert.ok(!holTitles.includes(`Beta Secret Holiday ${ts}`), 'Student A must NOT see College B holiday');

    const annA = await reqJson(`${baseUrl}/api/v1/student/announcements`, { headers: hA });
    assert.strictEqual(annA.status, 200);
    const annTitles = (annA.body.data?.announcements || []).map((a) => a.title);
    assert.ok(annTitles.includes(`Alpha Announcement ${ts}`));
    assert.ok(!annTitles.includes(`Beta Private Announcement ${ts}`), 'Cross-tenant announcement leaked!');
    console.log('✅ 2. Calendar & Announcement cross-tenant isolation enforced');

    // 3. Heatmap holiday classification + 365-day support
    const heatmapA = await reqJson(`${baseUrl}/attendance/heatmap?days=365`, { headers: hA });
    assert.strictEqual(heatmapA.status, 200);
    const todayCell = (heatmapA.body.heatmap || []).find((d) => d.date === todayStr);
    assert.ok(todayCell && todayCell.day_status === 'holiday', 'Holiday day must be classified as holiday, not absent');
    console.log('✅ 3. Attendance heatmap 365-day & holiday classification verified');

    // 4. Leave draft -> preview sessions -> submit -> v1 leave summary ownership fix
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const prevRes = await reqJson(`${baseUrl}/leave/preview-sessions?start_date=${todayStr}&end_date=${tomorrow}`, { headers: hA });
    assert.strictEqual(prevRes.status, 200);
    assert.ok(typeof prevRes.body.duration_days === 'number');

    const draftLeave = await reqJson(`${baseUrl}/leave/apply`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        user_id: studentAEmail,
        reason: 'Medical dental review draft',
        start_date: tomorrow,
        end_date: tomorrow,
        category: 'Medical',
        save_as_draft: true,
      }),
    });
    assert.strictEqual(draftLeave.status, 200);
    const leaveId = draftLeave.body.id;

    // Cross-student modification blocked
    const crossEditLeave = await reqJson(`${baseUrl}/leave/${leaveId}`, {
      method: 'PATCH',
      headers: hB,
      body: JSON.stringify({ reason: 'Tampered', submit: true }),
    });
    assert.strictEqual(crossEditLeave.status, 403, 'Student B must not edit Student A leave draft');

    const submitDraft = await reqJson(`${baseUrl}/leave/${leaveId}`, {
      method: 'PATCH',
      headers: hA,
      body: JSON.stringify({ reason: 'Updated dental checkup appointment', submit: true }),
    });
    assert.strictEqual(submitDraft.status, 200);
    assert.strictEqual(submitDraft.body.leave.status, 'Pending');

    const v1Leaves = await reqJson(`${baseUrl}/api/v1/student/leave`, { headers: hA });
    assert.strictEqual(v1Leaves.status, 200);
    assert.ok(v1Leaves.body.count >= 1, 'Fixed /api/v1/student/leave must query user_id accurately');
    console.log('✅ 4. Leave preview, server draft lifecycle, v1 query fix, and ownership verified');

    // 5. Correction drafts -> submit -> withdraw + cross-student protection
    const attDoc = await Attendance.create({
      student_email: studentAEmail,
      subject: 'Operating Systems',
      status: 'Absent',
      verified_by: 'manual',
      session_id: `sess_ws_${ts}`,
      timestamp: new Date(),
    });
    const draftDisp = await reqJson(`${baseUrl}/attendance/disputes`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        session_id: `sess_ws_${ts}`,
        subject: 'Operating Systems',
        reason_category: 'valid_checkin_not_recorded',
        reason: 'Attended morning Operating Systems lab',
        requested_status: 'Present',
        save_as_draft: true,
      }),
    });
    assert.strictEqual(draftDisp.status, 201);
    const dispId = draftDisp.body.id;

    const crossDisp = await reqJson(`${baseUrl}/attendance/disputes/${dispId}/withdraw`, {
      method: 'PATCH',
      headers: hB,
    });
    assert.strictEqual(crossDisp.status, 403, 'Student B must not withdraw Student A correction');

    const subDisp = await reqJson(`${baseUrl}/attendance/disputes/${dispId}`, {
      method: 'PATCH',
      headers: hA,
      body: JSON.stringify({ submit: true }),
    });
    assert.strictEqual(subDisp.status, 200);
    assert.strictEqual(subDisp.body.dispute.status, 'Pending');

    const wdDisp = await reqJson(`${baseUrl}/attendance/disputes/${dispId}/withdraw`, {
      method: 'PATCH',
      headers: hA,
    });
    assert.strictEqual(wdDisp.status, 200);
    assert.strictEqual(wdDisp.body.status, 'Withdrawn');
    console.log('✅ 5. Correction request draft, submit, withdraw, and BOLA protection verified');

    // 6. Subjects, Academic History, Streaks, Digital ID (signed + tamper rejected)
    const [subsRes, histRes, streakRes, idRes] = await Promise.all([
      reqJson(`${baseUrl}/api/v1/student/subjects`, { headers: hA }),
      reqJson(`${baseUrl}/api/v1/student/academic-history`, { headers: hA }),
      reqJson(`${baseUrl}/api/v1/student/streaks`, { headers: hA }),
      reqJson(`${baseUrl}/api/v1/student/digital-id`, { headers: hA }),
    ]);
    assert.strictEqual(subsRes.status, 200);
    assert.strictEqual(histRes.status, 200);
    assert.strictEqual(streakRes.status, 200);
    assert.strictEqual(idRes.status, 200);
    const idToken = idRes.body.data.verification_token;
    assert.ok(idToken && idToken.includes('.'));

    const verifyOk = await reqJson(`${baseUrl}/api/v1/student/digital-id/verify?token=${encodeURIComponent(idToken)}`, { headers: hA });
    assert.strictEqual(verifyOk.status, 200);
    assert.strictEqual(verifyOk.body.valid, true);

    const verifyTamper = await reqJson(`${baseUrl}/api/v1/student/digital-id/verify?token=${encodeURIComponent(idToken + 'tamper')}`, { headers: hA });
    assert.strictEqual(verifyTamper.status, 400, 'Tampered digital ID token must be rejected');
    console.log('✅ 6. Subjects, Academic History, Streaks, and Signed Digital ID verification passed');

    // 7. Guardian invite -> redeem -> student revokes -> parent portal denied
    const invRes = await reqJson(`${baseUrl}/api/v1/student/guardians/invite`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({ intended_parent_email: parentEmail, relationship_type: 'legal_guardian' }),
    });
    assert.strictEqual(invRes.status, 201);
    const invCode = invRes.body.data.code;

    const redeemRes = await reqJson(`${baseUrl}/parent/invitations/redeem`, {
      method: 'POST',
      headers: hP,
      body: JSON.stringify({ code: invCode, relationship_type: 'legal_guardian' }),
    });
    assert.strictEqual(redeemRes.status, 200);

    const parentDashOk = await reqJson(`${baseUrl}/parent/child/dashboard/${encodeURIComponent(studentAEmail)}`, { headers: hP });
    assert.strictEqual(parentDashOk.status, 200);

    const relList = await reqJson(`${baseUrl}/api/v1/student/guardians`, { headers: hA });
    const relId = relList.body.data.relationships[0].id;
    const revokeRes = await reqJson(`${baseUrl}/api/v1/student/guardians/${relId}/revoke`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({ reason: 'E2E verification revoke' }),
    });
    assert.strictEqual(revokeRes.status, 200);

    const parentDashAfterRevoke = await reqJson(`${baseUrl}/parent/child/dashboard/${encodeURIComponent(studentAEmail)}`, { headers: hP });
    assert.strictEqual(parentDashAfterRevoke.status, 403, 'Revoked guardian must immediately lose Parent Portal access');
    console.log('✅ 7. Guardian consent lifecycle & immediate Parent Portal revocation verified');

    // 8. Reports ownership & Support ticket ownership & Notification actions
    const repCreate = await reqJson(`${baseUrl}/api/v1/student/reports/jobs`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({ report_type: 'overall', format: 'csv' }),
    });
    assert.strictEqual(repCreate.status, 201);
    const repId = repCreate.body.data.job.id;

    const crossRepDownload = await reqJson(`${baseUrl}/api/v1/student/reports/jobs/${repId}/download`, { headers: hB });
    assert.strictEqual(crossRepDownload.status, 404, 'Student B must NOT download Student A report');

    const ownRepDownload = await reqJson(`${baseUrl}/api/v1/student/reports/jobs/${repId}/download`, { headers: hA });
    assert.strictEqual(ownRepDownload.status, 200);

    const tktCreate = await reqJson(`${baseUrl}/api/v1/student/support/tickets`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({ category: 'qr_scanner', subject: 'QR scan focus test', description: 'Testing student support workflow validation.' }),
    });
    assert.strictEqual(tktCreate.status, 201);
    const tktId = tktCreate.body.data.ticket.id;

    const crossTktReply = await reqJson(`${baseUrl}/api/v1/student/support/tickets/${tktId}/messages`, {
      method: 'POST',
      headers: hB,
      body: JSON.stringify({ body: 'Unauthorized reply' }),
    });
    assert.strictEqual(crossTktReply.status, 404, 'Student B must not reply to Student A support ticket');

    const closeTkt = await reqJson(`${baseUrl}/api/v1/student/support/tickets/${tktId}/close`, {
      method: 'PATCH',
      headers: hA,
    });
    assert.strictEqual(closeTkt.status, 200);
    console.log('✅ 8. Scoped Reports, Support Tickets, and BOLA checks passed');

    // 9. Preferences persistence & privilege-escalation field blocking
    const prefUpdate = await reqJson(`${baseUrl}/auth/update-profile`, {
      method: 'POST',
      headers: hA,
      body: JSON.stringify({
        setup_completed: true,
        role: 'admin',
        department: 'HACKED_DEPT',
        workspace_preferences: { reduced_motion: true, compact_density: true, timetable_view: 'week' },
      }),
    });
    assert.strictEqual(prefUpdate.status, 200);
    const profRes = await reqJson(`${baseUrl}/auth/profile`, { headers: hA });
    assert.strictEqual(profRes.body.role, 'student', 'Role escalation via update-profile MUST be ignored');
    assert.strictEqual(profRes.body.department, 'CSE', 'Department self-modification MUST be ignored');
    assert.strictEqual(profRes.body.workspace_preferences?.reduced_motion, true, 'workspace_preferences must persist');
    console.log('✅ 9. Preferences persisted & privilege/academic field tampering blocked');

    // 10. Notifications unread / archive / delete
    const notif = await Notification.create({
      user_id: studentAEmail,
      title: 'Workspace E2E Alert',
      message: 'Synthetic notification verification',
      type: 'attendance',
      priority: 'Info',
      is_read: false,
    });
    const markR = await reqJson(`${baseUrl}/notifications/${notif._id}/read`, { method: 'PATCH', headers: hA });
    assert.strictEqual(markR.status, 200);
    const markU = await reqJson(`${baseUrl}/notifications/${notif._id}/unread`, { method: 'PATCH', headers: hA });
    assert.strictEqual(markU.status, 200);
    const archN = await reqJson(`${baseUrl}/notifications/${notif._id}/archive`, { method: 'PATCH', headers: hA });
    assert.strictEqual(archN.status, 200);
    const crossDelN = await reqJson(`${baseUrl}/notifications/${notif._id}`, { method: 'DELETE', headers: hB });
    assert.strictEqual(crossDelN.status, 404);
    const delN = await reqJson(`${baseUrl}/notifications/${notif._id}`, { method: 'DELETE', headers: hA });
    assert.strictEqual(delN.status, 200);
    console.log('✅ 10. Notifications unread/archive/delete & ownership verified');

    void attDoc;
    console.log('\n🎉 ALL 10 WORKSPACE INTEGRATION & SECURITY CHECKS PASSED!');
  } finally {
    await awaitPendingJobs();
    await Promise.all([
      User.deleteMany({ email: { $in: [studentAEmail, studentBEmail, parentEmail] } }),
      Holiday.deleteMany({ college_id: { $in: [`COL_A_${ts}`, `COL_B_${ts}`] } }),
      Announcement.deleteMany({ college_id: { $in: [`COL_A_${ts}`, `COL_B_${ts}`] } }),
      Leave.deleteMany({ user_id: { $in: [studentAEmail, studentBEmail] } }),
      Attendance.deleteMany({ student_email: { $in: [studentAEmail, studentBEmail] } }),
      AttendanceDispute.deleteMany({ student_email: { $in: [studentAEmail, studentBEmail] } }),
      GuardianRelationship.deleteMany({ student_email: { $in: [studentAEmail, studentBEmail] } }),
      Notification.deleteMany({ user_id: { $in: [studentAEmail, studentBEmail] } }),
      ReportJob.deleteMany({ requested_by: { $in: [studentAEmail, studentBEmail] } }),
      SupportTicket.deleteMany({ student_email: { $in: [studentAEmail, studentBEmail] } }),
      Timetable.deleteMany({ college_id: { $in: [`COL_A_${ts}`, `COL_B_${ts}`] } }),
    ]);
    await mongoose.disconnect();
    await new Promise((resolve) => server.close(resolve));
  }
}

runWorkspaceValidation().catch((err) => {
  console.error('❌ Workspace validation failed:', err);
  process.exit(1);
});
