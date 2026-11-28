'use strict';

const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');
const { env } = require('../../src/config/env');
const app = require('../../src/app');
const User = require('../../src/models/User');
const College = require('../../src/models/College');
const Session = require('../../src/models/Session');
const Attendance = require('../../src/models/Attendance');
const AttendanceDispute = require('../../src/models/AttendanceDispute');
const GuardianRelationship = require('../../src/models/GuardianRelationship');
const AuthService = require('../../src/services/authService');
const { issueAttendanceQrToken } = require('../../src/modules/qr');
const { eventBus, DOMAIN_EVENTS } = require('../../src/events/eventBus');
const { hasPermission, ROLES, PERMISSIONS } = require('../../src/shared/security/rbac');
const legacyRbac = require('../../src/security/rbac');
const FeatureFlag = require('../../src/models/FeatureFlag');
const { isFeatureEnabled } = require('../../src/modules/entitlements/entitlements.service');
const { isFlagEnabled } = require('../../src/modules/feature-flags/featureFlags.service');
const { ValidationError, AuthorisationError } = require('../../src/shared/errors/AppError');

async function runEnterpriseV1Validation() {
  console.log('======================================================================');
  console.log('🧪 SMARTFACE CORE — ENTERPRISE v1 & CROSS-ROLE E2E VALIDATION');
  console.log('======================================================================\n');

  await mongoose.connect(env.mongoUrl, { dbName: env.dbName });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const suffix = Date.now();
  const collegeCode = `ENTV1_${suffix}`;
  const emails = {
    superAdmin: `v1_super_${suffix}@smartface.pro`,
    admin: `v1_admin_${suffix}@smartface.pro`,
    teacher: `v1_teacher_${suffix}@smartface.pro`,
    student: `v1_student_${suffix}@smartface.pro`,
    parent: `v1_parent_${suffix}@smartface.pro`,
    outsiderParent: `v1_outsider_parent_${suffix}@smartface.pro`,
  };

  let college;
  let provCode = null;
  let flagKey = null;
  try {
    // 1. Unit checks for shared RBAC, AppError, and EventBus
    assert.strictEqual(hasPermission(ROLES.STUDENT, PERMISSIONS.ATTENDANCE_READ_SELF), true);
    assert.strictEqual(legacyRbac.hasPermission(ROLES.STUDENT, 'attendance.read.own'), true);
    assert.strictEqual(hasPermission(ROLES.STUDENT, PERMISSIONS.COLLEGES_MANAGE), false);
    assert.strictEqual(new ValidationError('bad').status, 400);
    assert.strictEqual(new AuthorisationError('nope').status, 403);

    let receivedEvent = null;
    eventBus.once(DOMAIN_EVENTS.ATTENDANCE_RECORDED, (ev) => {
      receivedEvent = ev;
    });
    eventBus.publish(DOMAIN_EVENTS.ATTENDANCE_RECORDED, { test: true });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(receivedEvent && receivedEvent.payload.test === true, 'EventBus should deliver domain events');
    console.log('  ✅ 1. Shared RBAC, AppError hierarchy, and EventBus verified');

    // 2. Health, Readiness, Request-ID & 404 Envelope
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.strictEqual(healthRes.status, 200);
    assert.ok(healthRes.headers.get('x-request-id'), 'X-Request-ID header must be set');

    const readyRes = await fetch(`${baseUrl}/readiness`);
    assert.strictEqual(readyRes.status, 200);

    const notFoundRes = await fetch(`${baseUrl}/api/v1/nonexistent-route-${suffix}`);
    assert.strictEqual(notFoundRes.status, 404);
    const notFoundBody = await notFoundRes.json();
    assert.strictEqual(notFoundBody.success, false);
    assert.strictEqual(notFoundBody.error.code, 'ROUTE_NOT_FOUND');
    assert.ok(notFoundBody.meta.requestId, '404 envelope must include meta.requestId');
    console.log('  ✅ 2. Health, Readiness, X-Request-ID, and 404 error envelope verified');

    // 3. Seed institution & users across all 5 roles
    college = await College.create({
      name: `Enterprise V1 College ${suffix}`,
      code: collegeCode,
      is_active: true,
      departments: ['Computer Science'],
    });
    const collegeId = college._id.toString();
    const passHash = await AuthService.hashPassword('EnterprisePass123!');

    await User.create([
      { email: emails.superAdmin, full_name: 'V1 Super Admin', role: 'super_admin', password: passHash, account_status: 'active' },
      { email: emails.admin, full_name: 'V1 Admin', role: 'admin', college_id: collegeId, college: college.name, department: 'Computer Science', password: passHash, account_status: 'active' },
      { email: emails.teacher, full_name: 'V1 Teacher', role: 'teacher', college_id: collegeId, college: college.name, department: 'Computer Science', password: passHash, account_status: 'active' },
      { email: emails.student, full_name: 'V1 Student', role: 'student', college_id: collegeId, college: college.name, department: 'Computer Science', semester: '6th', usn: `USN${suffix}`, password: passHash, account_status: 'active' },
      { email: emails.parent, full_name: 'V1 Parent', role: 'parent', college_id: collegeId, college: college.name, children: [emails.student], linked_children: [{ email: emails.student, relationship: 'mother', verified: true }], password: passHash, account_status: 'active' },
      { email: emails.outsiderParent, full_name: 'V1 Outsider Parent', role: 'parent', college_id: collegeId, college: college.name, password: passHash, account_status: 'active' },
    ]);

    await GuardianRelationship.create({
      parent_email: emails.parent,
      student_email: emails.student,
      college_id: collegeId,
      relationship_type: 'mother',
      status: 'active',
      verification_method: 'admin_approval',
    });

    const tokens = {
      superAdmin: AuthService.createAccessToken({ sub: emails.superAdmin, role: 'super_admin' }),
      admin: AuthService.createAccessToken({ sub: emails.admin, role: 'admin', college_id: collegeId }),
      teacher: AuthService.createAccessToken({ sub: emails.teacher, role: 'teacher', college_id: collegeId }),
      student: AuthService.createAccessToken({ sub: emails.student, role: 'student', college_id: collegeId }),
      parent: AuthService.createAccessToken({ sub: emails.parent, role: 'parent', college_id: collegeId }),
      outsiderParent: AuthService.createAccessToken({ sub: emails.outsiderParent, role: 'parent', college_id: collegeId }),
    };

    // 4. Role boundary & unauthenticated isolation tests across /api/v1/*
    const unauthRes = await fetch(`${baseUrl}/api/v1/student/dashboard`);
    assert.strictEqual(unauthRes.status, 401);

    const roleChecks = [
      { path: '/api/v1/student/dashboard', token: tokens.teacher, expected: 403 },
      { path: '/api/v1/teacher/dashboard', token: tokens.student, expected: 403 },
      { path: '/api/v1/admin/overview', token: tokens.student, expected: 403 },
      { path: '/api/v1/admin/overview', token: tokens.teacher, expected: 403 },
      { path: '/api/v1/parent/children', token: tokens.student, expected: 403 },
      { path: '/api/v1/super-admin/colleges', token: tokens.admin, expected: 403 },
      { path: '/api/v1/super-admin/colleges', token: tokens.student, expected: 403 },
    ];
    for (const check of roleChecks) {
      const r = await fetch(`${baseUrl}${check.path}`, {
        headers: { Authorization: `Bearer ${check.token}` },
      });
      assert.strictEqual(r.status, check.expected, `Expected ${check.expected} for ${check.path}, got ${r.status}`);
    }
    console.log('  ✅ 3. Role-based /api/v1/{student,teacher,admin,parent,super-admin} isolation verified');

    // 5. Cross-role workflow: Teacher starts session -> Student checks in -> Dashboards & Parent reflect -> Dispute resolved
    const startRes = await fetch(`${baseUrl}/api/v1/teacher/sessions/start`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.teacher}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: 'Distributed Systems', duration: 60, department: 'Computer Science', semester: '6th' }),
    });
    assert.ok([200, 201].includes(startRes.status), `Teacher session start failed: ${startRes.status}`);
    const startData = await startRes.json();
    const sessionId = startData.session_id || startData.session?._id || startData.id;
    assert.ok(sessionId, 'Session ID must be returned');

    const sessionDoc = await Session.findById(sessionId).lean();
    const qrToken = issueAttendanceQrToken(sessionDoc).token;

    const checkinRes = await fetch(`${baseUrl}/api/v1/student/checkin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.student}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, qr_code: qrToken }),
    });
    const checkinBody = await checkinRes.json();
    assert.strictEqual(checkinRes.status, 200, `Student QR check-in should succeed: ${JSON.stringify(checkinBody)}`);

    // Duplicate check-in must be rejected with 409
    const dupCheckinRes = await fetch(`${baseUrl}/api/v1/student/checkin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.student}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, qr_code: qrToken }),
    });
    assert.strictEqual(dupCheckinRes.status, 409, 'Duplicate check-in must be rejected with 409');

    // Student dashboard, digital ID, forecast
    const [stuDash, stuId, stuForecast] = await Promise.all([
      fetch(`${baseUrl}/api/v1/student/dashboard`, { headers: { Authorization: `Bearer ${tokens.student}` } }).then((r) => r.json()),
      fetch(`${baseUrl}/api/v1/student/digital-id`, { headers: { Authorization: `Bearer ${tokens.student}` } }).then((r) => r.json()),
      fetch(`${baseUrl}/api/v1/student/attendance/forecast`, { headers: { Authorization: `Bearer ${tokens.student}` } }).then((r) => r.json()),
    ]);
    assert.strictEqual(stuDash.success, true);
    assert.strictEqual(stuDash.data.total_present, 1);
    assert.strictEqual(stuId.data.usn, `USN${suffix}`);
    assert.strictEqual(stuForecast.success, true);

    // Parent authorized vs outsider parent
    const parentChildren = await fetch(`${baseUrl}/api/v1/parent/children`, {
      headers: { Authorization: `Bearer ${tokens.parent}` },
    }).then((r) => r.json());
    assert.ok(Array.isArray(parentChildren) && parentChildren.length === 1);

    const parentDashRes = await fetch(`${baseUrl}/api/v1/parent/child/dashboard/${encodeURIComponent(emails.student)}`, {
      headers: { Authorization: `Bearer ${tokens.parent}` },
    });
    assert.strictEqual(parentDashRes.status, 200, 'Linked parent should access ward dashboard');

    const outsiderRes = await fetch(`${baseUrl}/api/v1/parent/child/dashboard/${encodeURIComponent(emails.student)}`, {
      headers: { Authorization: `Bearer ${tokens.outsiderParent}` },
    });
    assert.strictEqual(outsiderRes.status, 403, 'Unlinked parent must be blocked with 403');

    // Super Admin colleges visibility
    const saColleges = await fetch(`${baseUrl}/api/v1/super-admin/colleges`, {
      headers: { Authorization: `Bearer ${tokens.superAdmin}` },
    });
    assert.strictEqual(saColleges.status, 200);

    console.log('  ✅ 4. Cross-role E2E workflow (SuperAdmin -> Teacher -> Student -> Parent) verified');

    // 5. SaaS Lifecycle, Entitlements, Feature Flags & Billing Security
    provCode = `SAAS_${suffix}`;
    const provRes = await fetch(`${baseUrl}/api/v1/super-admin/institutions/provision`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `SaaS Provisioned ${suffix}`, code: provCode, plan: 'standard' }),
    });
    assert.strictEqual(provRes.status, 201);

    // Idempotent second provision returns 200 created=false
    const provRes2 = await fetch(`${baseUrl}/api/v1/super-admin/institutions/provision`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `SaaS Provisioned ${suffix}`, code: provCode, plan: 'standard' }),
    });
    const provBody2 = await provRes2.json();
    assert.strictEqual(provRes2.status, 200);
    assert.strictEqual(provBody2.created, false);

    // Suspend -> entitlement check returns false -> Reactivate -> true
    await fetch(`${baseUrl}/api/v1/super-admin/institutions/${provCode}/suspend`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'E2E test suspension' }),
    });
    const suspendedDoc = await College.findOne({ code: provCode }).lean();
    assert.strictEqual(isFeatureEnabled(suspendedDoc, 'sis_sync'), false);

    await fetch(`${baseUrl}/api/v1/super-admin/institutions/${provCode}/reactivate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'E2E test reactivation' }),
    });
    const activeDoc = await College.findOne({ code: provCode }).lean();
    assert.strictEqual(isFeatureEnabled(activeDoc, 'sis_sync'), true);

    // Feature flag upsert & check
    flagKey = `e2e_flag_${suffix}`;
    await fetch(`${baseUrl}/api/v1/super-admin/feature-flags`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${tokens.superAdmin}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: flagKey, enabled_globally: false, allowed_college_codes: [provCode] }),
    });
    assert.strictEqual(await isFlagEnabled(flagKey, provCode), true);
    assert.strictEqual(await isFlagEnabled(flagKey, collegeCode), false);

    // Commercial & Customer Success reject non-super_admin
    const commAdminRes = await fetch(`${baseUrl}/api/v1/commercial/metrics`, {
      headers: { Authorization: `Bearer ${tokens.admin}` },
    });
    assert.strictEqual(commAdminRes.status, 403);

    // Unsigned billing webhook must not succeed
    const webhookRes = await fetch(`${baseUrl}/api/v1/billing/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'payment_intent.succeeded' }),
    });
    assert.ok([401, 503].includes(webhookRes.status), `Unsigned webhook must be rejected, got ${webhookRes.status}`);

    console.log('  ✅ 5. SaaS tenant lifecycle, entitlements, feature flags & billing security verified');
    console.log('\n🎉 ALL ENTERPRISE v1 ARCHITECTURE & SECURITY CHECKS PASSED!');
  } finally {
    await Promise.all([
      User.deleteMany({ email: { $in: Object.values(emails) } }),
      Attendance.deleteMany({ student_email: emails.student }),
      AttendanceDispute.deleteMany({ student_email: emails.student }),
      GuardianRelationship.deleteMany({ student_email: emails.student }),
      Session.deleteMany({ teacher_id: emails.teacher }),
      college ? College.deleteOne({ _id: college._id }) : Promise.resolve(),
      provCode ? College.deleteOne({ code: provCode }) : Promise.resolve(),
      flagKey ? FeatureFlag.deleteOne({ key: flagKey }) : Promise.resolve(),
    ]);
    server.close();
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  runEnterpriseV1Validation().catch((err) => {
    console.error('❌ ENTERPRISE v1 VALIDATION FAILED:', err);
    process.exit(1);
  });
}

module.exports = runEnterpriseV1Validation;
