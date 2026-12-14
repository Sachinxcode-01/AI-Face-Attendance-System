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
const Leave = require('../../src/models/Leave');
const Session = require('../../src/models/Session');
const Attendance = require('../../src/models/Attendance');
const AttendanceDispute = require('../../src/models/AttendanceDispute');
const AttendancePolicyRule = require('../../src/models/AttendancePolicyRule');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');
const AuthService = require('../../src/services/authService');
const nexaRegistry = require('../../src/modules/nexa/tools');

const PORT = process.env.TEST_PORT || '8071';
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
  timings.push({ endpoint: `${method} ${urlPath.split('?')[0]}`, status: res.status, ms: Date.now() - start });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, rawText: text };
}

async function waitForServer(timeoutMs = 150000, getLogs = () => '') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/readiness`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for server on ${BASE_URL}\n${getLogs()}`);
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
    device: 'GovTestHarness',
    ip: '127.0.0.1',
    expiry: new Date(Date.now() + 3600 * 1000),
  });
  return token;
}

async function run() {
  console.log('🧪 --- Running Enterprise Policy, Leave & Dispute Governance Tests ---');
  await connectMongo(process.env.MONGODB_URL || process.env.MONGO_URI || process.env.MONGO_URL);
  const passwordHash = await AuthService.hashPassword('Test@12345!');
  const suffix = `pld_${Date.now()}`;

  const serverProc = spawn(process.execPath, ['src/server.js'], {
    cwd: path.join(__dirname, '../..'),
    env: { ...process.env, PORT, NODE_ENV: 'test' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverOut = '';
  serverProc.stdout.on('data', (d) => { serverOut += d.toString(); });
  serverProc.stderr.on('data', (d) => { serverOut += d.toString(); });

  const createdCollegeIds = [];
  const createdEmails = [];

  try {
    await waitForServer(150000, () => serverOut);

    const colA = await College.create({
      name: `Gov Alpha ${suffix}`,
      code: `GOVA_${suffix}`.toUpperCase(),
      attendance_policy: { min_percentage: 75, warning_percentage: 80, half_day_weight: 0.5, dispute_deadline_days: 14, auto_escalate_dispute_days: 5 },
      leave_rules: { categories: ['Medical', 'Academic'], require_document_above_days: 2, max_days_per_request: 10, approval_chain: 'teacher_then_hod' },
    });
    const colB = await College.create({ name: `Gov Beta ${suffix}`, code: `GOVB_${suffix}`.toUpperCase() });
    const cidA = colA._id.toString();
    const cidB = colB._id.toString();
    createdCollegeIds.push(colA._id, colB._id);

    const [adminA, hodA, facA, stuA1, stuA2, adminB] = await User.insertMany([
      { email: `g_adma_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Gov Admin A', role: 'admin', college: colA.name, college_id: cidA, account_status: 'active', email_verified: true },
      { email: `g_hoda_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Gov HOD A', role: 'hod', college: colA.name, college_id: cidA, department: 'CSE', account_status: 'active', email_verified: true },
      { email: `g_faca_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Gov Teacher A', role: 'teacher', college: colA.name, college_id: cidA, department: 'CSE', account_status: 'active', email_verified: true },
      { email: `g_stua1_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Gov Student 1', role: 'student', department: 'CSE', section: 'A', semester: 'Sem 5', college: colA.name, college_id: cidA, account_status: 'active', email_verified: true },
      { email: `g_stua2_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Gov Student 2', role: 'student', department: 'CSE', section: 'A', semester: 'Sem 5', college: colA.name, college_id: cidA, account_status: 'active', email_verified: true },
      { email: `g_admb_${suffix}@test.edu`, password_hash: passwordHash, full_name: 'Gov Admin B', role: 'admin', college: colB.name, college_id: cidB, account_status: 'active', email_verified: true },
    ]);
    createdEmails.push(adminA.email, hodA.email, facA.email, stuA1.email, stuA2.email, adminB.email);

    const [tokAdminA, tokHodA, tokFacA, tokStuA1, tokStuA2, tokAdminB] = await Promise.all([
      issueUserSession(adminA),
      issueUserSession(hodA),
      issueUserSession(facA),
      issueUserSession(stuA1),
      issueUserSession(stuA2),
      issueUserSession(adminB),
    ]);

    // 1. Policy Versioning, Warning Band, Scoped Rules & Version Rollback
    const polUpdate1 = await reqJson('PUT', '/management/policy', tokAdminA, {
      min_percentage: 82,
      warning_percentage: 88,
      half_day_weight: 0.5,
      auto_escalate_dispute_days: 4,
      reason: 'Accreditation tightening',
    });
    assert.strictEqual(polUpdate1.status, 200);
    assert.strictEqual(polUpdate1.body.policy.min_percentage, 82);

    const ruleCreate = await reqJson('POST', '/api/v1/admin/attendance-governance/policy/rules', tokAdminA, {
      scope: 'department',
      scope_value: 'CSE',
      min_percentage: 85,
      warning_percentage: 90,
      reason: 'CSE strict accreditation threshold',
    });
    assert.strictEqual(ruleCreate.status, 201);
    const ruleId = ruleCreate.body.rule.id;

    const ruleList = await reqJson('GET', '/api/v1/admin/attendance-governance/policy/rules', tokAdminA);
    assert.strictEqual(ruleList.status, 200);
    assert.strictEqual(ruleList.body.rules.length, 1);

    const hodRollbackDenied = await reqJson('POST', '/api/v1/admin/attendance-governance/policy/rollback/1', tokHodA, { reason: 'Should fail for HOD' });
    assert.strictEqual(hodRollbackDenied.status, 403);

    const rollbackOk = await reqJson('POST', '/api/v1/admin/attendance-governance/policy/rollback/1', tokAdminA, { reason: 'Reverting to v1 baseline 75%' });
    assert.strictEqual(rollbackOk.status, 200);
    assert.strictEqual(rollbackOk.body.policy.min_percentage, 75);

    const ruleArch = await reqJson('DELETE', `/api/v1/admin/attendance-governance/policy/rules/${ruleId}`, tokAdminA);
    assert.strictEqual(ruleArch.status, 200);
    assert.strictEqual(ruleArch.body.rule.status, 'archived');
    console.log('  ✅ Policy versioning, scoped rules, RBAC rollback & archive verified');

    // 2. Leave Rules Enforcement (max days & document requirement) + Two-Stage teacher_then_hod + Bulk + Attendance Sync
    const tooLongLeave = await reqJson('POST', '/leave/apply', tokStuA1, {
      category: 'Medical',
      start_date: '2026-12-01',
      end_date: '2026-12-20',
      reason: 'Exceeds institutional max_days_per_request=10',
    });
    assert.strictEqual(tooLongLeave.status, 400);

    const missingDocLeave = await reqJson('POST', '/leave/apply', tokStuA1, {
      category: 'Medical',
      start_date: '2026-12-01',
      end_date: '2026-12-05',
      reason: 'Requires attachment since > 2 days',
    });
    assert.strictEqual(missingDocLeave.status, 400);

    const validLeave1 = await reqJson('POST', '/leave/apply', tokStuA1, {
      category: 'Medical',
      start_date: '2026-12-02',
      end_date: '2026-12-03',
      reason: 'Fever rest two days',
    });
    assert.strictEqual(validLeave1.status, 200);
    const leave1Id = validLeave1.body.id;

    // Two-stage teacher_then_hod: teacher Approval advances to Under Review (stage: hod) instead of Approved!
    const facApprove = await reqJson('PATCH', '/leave/action', tokFacA, { leave_id: leave1Id, status: 'Approved', remarks: 'Stage 1 teacher check' });
    assert.strictEqual(facApprove.status, 200);
    assert.strictEqual(facApprove.body.status, 'Under Review');

    const leave1Doc = await Leave.findById(leave1Id).lean();
    assert.strictEqual(leave1Doc.approval_stage, 'hod');

    // Create a matching session within leave dates + second leave for bulk approve
    const leaveSession = await Session.create({
      teacher_id: facA.email,
      college_id: cidA,
      department: 'CSE',
      section: 'A',
      semester: 'Sem 5',
      subject: 'Compiler Design',
      status: 'closed',
      is_active: false,
      start_time: new Date('2026-12-02T10:00:00.000Z'),
      closed_at: new Date('2026-12-02T11:00:00.000Z'),
      qr_code: `SF-LV-${suffix}`,
    });

    const validLeave2 = await reqJson('POST', '/leave/apply', tokStuA2, {
      category: 'Academic',
      start_date: '2026-12-04',
      end_date: '2026-12-04',
      reason: 'Hackathon participation',
    });
    assert.strictEqual(validLeave2.status, 200);

    const bulkLeaves = await reqJson('POST', '/api/v1/admin/attendance-governance/leaves/bulk', tokAdminA, {
      leave_ids: [leave1Id, validLeave2.body.id],
      status: 'Approved',
      remarks: 'Approved by Admin Dean',
    });
    assert.strictEqual(bulkLeaves.status, 200);
    assert.strictEqual(bulkLeaves.body.updated_count, 2);

    const syncPrev = await reqJson('GET', `/api/v1/admin/attendance-governance/leaves/${leave1Id}/sync-preview`, tokAdminA);
    assert.strictEqual(syncPrev.status, 200);
    assert.strictEqual(syncPrev.body.syncable_count, 1);

    const syncCommit = await reqJson('POST', `/api/v1/admin/attendance-governance/leaves/${leave1Id}/sync-attendance`, tokAdminA, { reason: 'Applying approved medical leave' });
    assert.strictEqual(syncCommit.status, 200);
    assert.strictEqual(syncCommit.body.synced_count, 1);
    const syncedAtt = await Attendance.findOne({ student_email: stuA1.email, session_id: leaveSession._id.toString() }).lean();
    assert.strictEqual(syncedAtt.status, 'Approved leave');
    console.log('  ✅ Leave rules enforcement, two-stage chain, bulk approval & session sync verified');

    // 3. Dispute SLA Escalation, Finalised-Record Guard, Preserve Timestamp, Bulk Resolve & Cross-Tenant Check
    const lockedSess = await Session.create({
      teacher_id: facA.email,
      college_id: cidA,
      department: 'CSE',
      section: 'A',
      subject: 'Computer Networks',
      status: 'finalised',
      is_active: false,
      start_time: new Date(Date.now() - 86400000),
      qr_code: `SF-LK-${suffix}`,
    });
    const origTime = new Date('2026-12-01T09:00:00.000Z');
    await Attendance.create({
      student_email: stuA1.email,
      session_id: lockedSess._id.toString(),
      college_id: cidA,
      subject: 'Computer Networks',
      status: 'Absent',
      is_finalised: true,
      timestamp: origTime,
    });

    const dispRes = await reqJson('POST', '/attendance/disputes', tokStuA1, {
      session_id: lockedSess._id.toString(),
      subject: 'Computer Networks',
      reason_category: 'facial_recognition_failure',
      requested_status: 'Present',
      reason: 'Camera failed during morning class',
    });
    assert.strictEqual(dispRes.status, 201);
    assert.ok(dispRes.body.dispute.deadline_at, 'Dispute must populate SLA deadline_at');
    const dispId = dispRes.body.id;

    // Force overdue deadline for SLA scan test
    await AttendanceDispute.updateOne({ _id: dispId }, { $set: { deadline_at: new Date(Date.now() - 3600000) } });

    const slaScan = await reqJson('POST', '/api/v1/admin/attendance-governance/disputes/sla-scan', tokAdminA);
    assert.strictEqual(slaScan.status, 200);
    assert.ok(slaScan.body.escalated_count >= 1);

    // Teacher cannot override finalised attendance via dispute approval
    const teacherBlocked = await reqJson('POST', `/attendance/disputes/${dispId}/resolve`, tokFacA, { action: 'approve', remarks: 'Trying teacher override' });
    assert.strictEqual(teacherBlocked.status, 409);

    // Unconfirmed admin cannot override finalised attendance either
    const adminUnconfirmed = await reqJson('POST', `/attendance/disputes/${dispId}/resolve`, tokAdminA, { action: 'approve', remarks: 'Missing override confirm' });
    assert.strictEqual(adminUnconfirmed.status, 409);

    // Cross-tenant admin B blocked cleanly
    const crossList = await reqJson('GET', '/api/v1/admin/attendance-governance/disputes', tokAdminB);
    assert.strictEqual(crossList.status, 200);
    assert.strictEqual(crossList.body.disputes.length, 0);

    // Confirmed bulk override succeeds and preserves original timestamp
    const bulkDisputes = await reqJson('POST', '/api/v1/admin/attendance-governance/disputes/bulk', tokAdminA, {
      dispute_ids: [dispId],
      action: 'approve',
      remarks: 'Verified dean finalised override',
      confirm_finalised_override: true,
    });
    assert.strictEqual(bulkDisputes.status, 200);
    assert.strictEqual(bulkDisputes.body.resolved_count, 1);

    const updatedLockedAtt = await Attendance.findOne({ student_email: stuA1.email, session_id: lockedSess._id.toString() }).lean();
    assert.strictEqual(updatedLockedAtt.status, 'Present');
    assert.strictEqual(new Date(updatedLockedAtt.timestamp).toISOString(), origTime.toISOString(), 'Original session timestamp must not be overwritten');
    console.log('  ✅ Dispute SLA scan/escalation, finalised-record lock guard, timestamp preservation & bulk resolution verified');

    // 4. Nexa AI Governance Summary Tool Check
    const nexaGov = await nexaRegistry.execute('get_policy_and_governance_summary', {}, {
      userEmail: adminA.email,
      userRole: 'admin',
      collegeId: cidA,
    });
    assert.strictEqual(nexaGov.ok, true);
    assert.strictEqual(nexaGov.data.available, true);
    assert.strictEqual(nexaGov.data.policy.min_percentage, 75);

    const nexaStuBlocked = await nexaRegistry.execute('get_policy_and_governance_summary', {}, {
      userEmail: stuA1.email,
      userRole: 'student',
      collegeId: cidA,
    });
    assert.strictEqual(nexaStuBlocked.ok, false);
    assert.strictEqual(nexaStuBlocked.denied, true);
    console.log('  ✅ Nexa AI governance summary tool & RBAC check verified');

    console.log('\n🎉 ALL ENTERPRISE POLICY, LEAVE & DISPUTE GOVERNANCE TESTS PASSED!\n');
  } finally {
    serverProc.kill('SIGTERM');
    await Promise.all([
      AttendancePolicyRule.deleteMany({ college_id: { $in: createdCollegeIds.map(String) } }),
      AttendanceDispute.deleteMany({ college_id: { $in: createdCollegeIds.map(String) } }),
      AttendanceAuditLog.deleteMany({ college_id: { $in: createdCollegeIds.map(String) } }),
      Attendance.deleteMany({ college_id: { $in: createdCollegeIds.map(String) } }),
      Session.deleteMany({ college_id: { $in: createdCollegeIds.map(String) } }),
      Leave.deleteMany({ college_id: { $in: createdCollegeIds.map(String) } }),
      UserSession.deleteMany({ userId: { $in: createdEmails } }),
      User.deleteMany({ email: { $in: createdEmails } }),
      College.deleteMany({ _id: { $in: createdCollegeIds } }),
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
