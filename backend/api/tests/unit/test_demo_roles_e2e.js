'use strict';

const assert = require('assert');
const http = require('http');
const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '../../.env') });
process.env.NODE_ENV = 'test';

const app = require('../../src/app');

const DEMO_ROLES = [
  { role: 'student', email: 'bob@smartface.pro' },
  { role: 'teacher', email: 'teacher@smartface.pro' },
  { role: 'admin', email: 'admin@smartface.pro' },
  { role: 'parent', email: 'parent@smartface.pro' },
  { role: 'super_admin', email: 'superadmin@smartface.pro' },
];

async function reqJson(baseUrl, method, urlPath, token = null, body = null, extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, headers: res.headers, data };
}

async function run() {
  const mongoUrl = process.env.MONGODB_URL || process.env.MONGO_URI || 'mongodb://localhost:27017/smartface';
  const dbName = process.env.DATABASE_NAME || 'smartface';
  await mongoose.connect(mongoUrl, { dbName, serverSelectionTimeoutMS: 10000 });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. Verify /api/v1/demo-env/personas returns strictly the 5 demo roles
    const personasRes = await reqJson(baseUrl, 'GET', '/api/v1/demo-env/personas');
    assert.strictEqual(personasRes.status, 200);
    assert.strictEqual(personasRes.data.enabled, true);
    assert.deepStrictEqual(personasRes.data.roles, ['student', 'teacher', 'admin', 'parent', 'super_admin']);
    console.log('1. Demo personas catalog verified (5 roles).');

    // 2. Reject non-demo roles on launch-session
    for (const badRole of ['hod', 'principal', 'management', 'staff', 'root']) {
      const badRes = await reqJson(baseUrl, 'POST', '/api/v1/demo-env/launch-session', null, { role: badRole });
      assert.strictEqual(badRes.status, 403, `Expected 403 for non-demo role=${badRole}, got ${badRes.status}`);
    }
    console.log('2. Non-demo roles rejected (403) on /demo-env/launch-session.');

    // 3. Verify instant demo session launch + profile + refresh cookie for all 5 roles
    const demoTokens = {};
    for (const { role, email } of DEMO_ROLES) {
      const launch = await reqJson(
        baseUrl,
        'POST',
        '/api/v1/demo-env/launch-session',
        null,
        { environmentId: 'sfit', role },
        { Origin: 'http://localhost:3000' }
      );
      assert.strictEqual(launch.status, 200, `Demo launch failed for ${role}: ${JSON.stringify(launch.data)}`);
      assert.ok(launch.data.access_token && launch.data.token, `Missing token for ${role}`);
      assert.strictEqual(launch.data.role, role);
      assert.strictEqual(launch.data.persona.email, email);
      assert.ok(launch.headers.get('set-cookie')?.includes('smartface_refresh='), `Missing refresh cookie for ${role}`);

      const profile = await reqJson(baseUrl, 'GET', '/api/v1/auth/profile', launch.data.access_token);
      assert.strictEqual(profile.status, 200, `Profile check failed for ${role}: ${JSON.stringify(profile.data)}`);
      assert.strictEqual(profile.data.email, email);
      assert.strictEqual(profile.data.role, role);
      demoTokens[role] = launch.data.access_token;
    }
    console.log('3. Instant demo launch + /auth/profile passed for all 5 roles.');

    // 4. Verify credential login (email + demo1234) for all 5 demo accounts + alice@smartface.pro
    for (const { role, email } of [...DEMO_ROLES, { role: 'student', email: 'alice@smartface.pro' }]) {
      const loginRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/login-password', null, {
        email,
        password: 'demo1234',
      });
      assert.strictEqual(loginRes.status, 200, `Credential login failed for ${email}: ${JSON.stringify(loginRes.data)}`);
      assert.ok(loginRes.data.access_token, `Missing access_token for ${email}`);
      assert.strictEqual(loginRes.data.role, role);
    }
    console.log('4. Password credential login (demo1234) verified for all demo accounts.');

    // 5. Verify Student connected features
    const stuDash = await reqJson(baseUrl, 'GET', '/attendance/dashboard', demoTokens.student);
    assert.strictEqual(stuDash.status, 200);
    assert.ok(stuDash.data.total_conducted >= 15, `Expected >=15 conducted sessions, got ${stuDash.data.total_conducted}`);
    assert.ok(stuDash.data.overall_attendance > 0, 'Expected positive overall attendance');
    assert.ok(stuDash.data.streak >= 1, `Expected active streak >=1, got ${stuDash.data.streak}`);
    assert.ok(Array.isArray(stuDash.data.subjects) && stuDash.data.subjects.length >= 4);

    const stuTt = await reqJson(baseUrl, 'GET', '/academic/timetable', demoTokens.student);
    assert.strictEqual(stuTt.status, 200);
    assert.ok(Array.isArray(stuTt.data) && stuTt.data.length >= 5, 'Expected student timetable slots');

    const stuLeaves = await reqJson(baseUrl, 'GET', '/leave/student/bob@smartface.pro', demoTokens.student);
    assert.strictEqual(stuLeaves.status, 200);
    assert.ok(Array.isArray(stuLeaves.data) && stuLeaves.data.length >= 2);

    const stuDisputes = await reqJson(baseUrl, 'GET', '/attendance/disputes', demoTokens.student);
    assert.strictEqual(stuDisputes.status, 200);
    assert.ok(Array.isArray(stuDisputes.data.disputes) && stuDisputes.data.disputes.length >= 1);

    const stuActiveSess = await reqJson(baseUrl, 'GET', '/sessions/active', demoTokens.student);
    assert.strictEqual(stuActiveSess.status, 200);
    assert.strictEqual(stuActiveSess.data.is_active, true);
    console.log('5. Student features & live session connections verified.');

    // 6. Verify Teacher connected features (roster, sessions, leaves, disputes)
    const tchDash = await reqJson(baseUrl, 'GET', '/teacher/dashboard', demoTokens.teacher);
    assert.strictEqual(tchDash.status, 200);
    const tchSess = await reqJson(baseUrl, 'GET', '/teacher/sessions', demoTokens.teacher);
    assert.strictEqual(tchSess.status, 200);
    assert.ok(Array.isArray(tchSess.data) && tchSess.data.some((s) => s.is_active), 'Teacher should have an active session');

    const tchStudents = await reqJson(baseUrl, 'GET', '/teacher/students', demoTokens.teacher);
    assert.strictEqual(tchStudents.status, 200);
    const stuEmails = tchStudents.data.map((s) => s.email);
    assert.ok(stuEmails.includes('bob@smartface.pro') && stuEmails.includes('alice@smartface.pro'), 'Teacher roster must include Bob and Alice');

    const tchLeaves = await reqJson(baseUrl, 'GET', '/leave/teacher?status=all', demoTokens.teacher);
    assert.strictEqual(tchLeaves.status, 200);
    assert.ok(tchLeaves.data.leaves.some((l) => l.user_id === 'bob@smartface.pro' && l.status === 'Pending'), 'Teacher should see Bob pending leave');

    const tchDisputes = await reqJson(baseUrl, 'GET', '/attendance/disputes', demoTokens.teacher);
    assert.strictEqual(tchDisputes.status, 200);
    assert.ok(tchDisputes.data.disputes.some((d) => d.student_email === 'bob@smartface.pro'), 'Teacher should see Bob dispute');
    console.log('6. Teacher features & cross-role student connections verified.');

    // 7. Verify Parent connected features (wards Bob & Alice, dashboard, contacts)
    const parChildren = await reqJson(baseUrl, 'GET', '/api/v1/parent/children', demoTokens.parent);
    assert.strictEqual(parChildren.status, 200);
    const wardEmails = parChildren.data.map((w) => w.email);
    assert.ok(wardEmails.includes('bob@smartface.pro') && wardEmails.includes('alice@smartface.pro'), 'Parent must be linked to Bob and Alice');

    const bobParDash = await reqJson(baseUrl, 'GET', '/api/v1/parent/child/dashboard/bob@smartface.pro', demoTokens.parent);
    assert.strictEqual(bobParDash.status, 200);
    assert.ok(bobParDash.data.summary.total_conducted >= 15);
    assert.ok(bobParDash.data.leaves.items.length >= 2);
    assert.ok(bobParDash.data.disputes.length >= 1);
    assert.ok(bobParDash.data.announcements.length >= 1);
    assert.ok(bobParDash.data.upcoming_holidays.length >= 1);

    const parContacts = await reqJson(baseUrl, 'GET', '/api/v1/parent/contacts/bob@smartface.pro', demoTokens.parent);
    assert.strictEqual(parContacts.status, 200);
    console.log('7. Parent portal connections to wards, faculty, leaves, and disputes verified.');

    // 8. Verify Admin connected features (institution stats, threats, devices, guardian links)
    const admStats = await reqJson(baseUrl, 'GET', '/api/v1/admin/stats', demoTokens.admin);
    assert.strictEqual(admStats.status, 200, `Admin stats failed: ${JSON.stringify(admStats.data)}`);
    assert.ok(admStats.data.total_students >= 3);
    assert.ok(admStats.data.total_faculty >= 1);
    assert.ok(admStats.data.registered_guardians >= 1);
    assert.ok(admStats.data.total_devices >= 4);
    assert.ok(admStats.data.unresolved_alerts >= 1);
    assert.ok(admStats.data.pending_leaves >= 1);
    assert.ok(admStats.data.pending_disputes >= 1);

    const admThreats = await reqJson(baseUrl, 'GET', '/api/v1/admin/threats', demoTokens.admin);
    assert.strictEqual(admThreats.status, 200);
    assert.ok(admThreats.data.length >= 3);

    const admDevices = await reqJson(baseUrl, 'GET', '/api/v1/admin/devices', demoTokens.admin);
    assert.strictEqual(admDevices.status, 200);
    assert.ok(admDevices.data.devices.length >= 4);

    const admRels = await reqJson(baseUrl, 'GET', '/api/v1/admin/parents/relationships', demoTokens.admin);
    assert.strictEqual(admRels.status, 200);
    assert.ok(admRels.data.relationships.length >= 2);
    console.log('8. Admin Sentinel stats, devices, threats, and guardian links verified.');

    // 9. Verify Super Admin multi-tenant features
    const supColleges = await reqJson(baseUrl, 'GET', '/api/v1/super-admin/colleges', demoTokens.super_admin);
    assert.strictEqual(supColleges.status, 200);
    assert.ok(supColleges.data.colleges.length >= 2);

    const supAnalytics = await reqJson(baseUrl, 'GET', '/api/v1/super-admin/global-analytics', demoTokens.super_admin);
    assert.strictEqual(supAnalytics.status, 200);
    assert.ok(supAnalytics.data.platform.totalInstitutions >= 2);
    assert.ok(supAnalytics.data.platform.totalAttendanceScans > 0);

    const supAcc = await reqJson(baseUrl, 'GET', '/api/v1/accuracy/metrics', demoTokens.super_admin);
    assert.strictEqual(supAcc.status, 200);
    console.log('9. Super Admin multi-tenant governance & accuracy metrics verified.');

    // 10. Verify RBAC isolation (students/parents cannot access admin/super_admin or unlinked wards)
    const stuToAdm = await reqJson(baseUrl, 'GET', '/api/v1/admin/stats', demoTokens.student);
    assert.strictEqual(stuToAdm.status, 403);
    const parToSup = await reqJson(baseUrl, 'GET', '/api/v1/super-admin/colleges', demoTokens.parent);
    assert.strictEqual(parToSup.status, 403);
    const parToCharlie = await reqJson(baseUrl, 'GET', '/api/v1/parent/child/dashboard/charlie@smartface.pro', demoTokens.parent);
    assert.strictEqual(parToCharlie.status, 403);
    console.log('10. Role isolation & unauthorized access checks passed (403).');

    console.log('\nALL DEMO ROLES, CREDENTIALS & CROSS-ROLE CONNECTIONS PASSED!');
  } finally {
    // Clean up test demo UserSessions created during this run? Leave or clean — let's keep DB tidy by closing cleanly.
    server.close();
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('Demo roles E2E test failed:', err);
  process.exit(1);
});
