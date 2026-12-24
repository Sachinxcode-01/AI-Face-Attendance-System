'use strict';

require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env') });
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unified-auth-e2e-jwt-secret-key-at-least-32-chars';
process.env.MFA_ENCRYPTION_KEY = process.env.MFA_ENCRYPTION_KEY || 'unified-auth-mfa-secret-key-at-least-32-chars';

const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const { performance } = require('perf_hooks');
const mongoose = require('mongoose');

const { connectDB, disconnectDB } = require('../../src/infrastructure/database');
const app = require('../../src/app');
const User = require('../../src/models/User');
const College = require('../../src/models/College');
const UserSession = require('../../src/models/UserSession');
const GuardianRelationship = require('../../src/models/GuardianRelationship');
const AttendanceAuditLog = require('../../src/models/AttendanceAuditLog');
const TotpService = require('../../src/services/totpService');

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[Math.max(0, idx)] * 100) / 100;
}

function generateTotpNow(secret) {
  const step = Math.floor(Date.now() / 1000 / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const ALPH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, val = 0;
  const bytes = [];
  for (const ch of secret.toUpperCase().replace(/=+$/, '')) {
    const idx = ALPH.indexOf(ch);
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((val >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  const hmac = crypto.createHmac('sha1', Buffer.from(bytes)).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

async function reqJson(baseUrl, method, path, body = null, headers = {}) {
  const t0 = performance.now();
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const ms = performance.now() - t0;
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, ms, headers: res.headers };
}

async function run() {
  await connectDB();
  assert.equal(mongoose.connection.readyState, 1, 'Live MongoDB required for E2E verification');

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const suffix = crypto.randomBytes(4).toString('hex');
  const multiEmail = `e2e_multi_${suffix}@smartface.test`;
  const studentEmail = `e2e_student_${suffix}@smartface.test`;
  const parentOnlyEmail = `e2e_parent_${suffix}@smartface.test`;
  const adminSingleEmail = `e2e_admin_s_${suffix}@smartface.test`;
  const superEmail = `e2e_super_${suffix}@smartface.test`;
  const pendingEmail = `e2e_pending_${suffix}@smartface.test`;
  const password = 'Kx9!vQ7#mZp4@Lw8';

  const loginLatencies = [];
  const wsLookupLatencies = [];
  const switchLatencies = [];

  let colA;
  let colB;

  try {
    // Seed isolated test institutions
    colA = await College.create({
      name: `E2E Institute A ${suffix}`,
      code: `E2EA_${suffix}`.toUpperCase(),
      status: 'active',
      is_active: true,
    });
    colB = await College.create({
      name: `E2E Institute B ${suffix}`,
      code: `E2EB_${suffix}`.toUpperCase(),
      status: 'active',
      is_active: true,
    });

    const cidA = colA._id.toString();
    const cidB = colB._id.toString();

    const AuthService = require('../../src/services/authService');
    const pwHash = await AuthService.hashPassword(password);

    // Super Admin account
    await User.create({
      email: superEmail,
      full_name: 'E2E Super Admin',
      password: pwHash,
      role: 'super_admin',
      email_verified: true,
      account_status: 'active',
    });

    // Single-role Student & Parent & Admin fixtures for Role Matrix
    const studentUser = await User.create({
      email: studentEmail,
      full_name: 'E2E Student One',
      password: pwHash,
      role: 'student',
      college_id: cidA,
      college: colA.name,
      email_verified: true,
      account_status: 'active',
      institutions: [{ college_id: cidA, college_name: colA.name, role: 'student', roles: ['student'], status: 'active' }],
    });

    await User.create({
      email: parentOnlyEmail,
      full_name: 'E2E Parent Only',
      password: pwHash,
      role: 'parent',
      college_id: cidA,
      college: colA.name,
      email_verified: true,
      account_status: 'active',
      institutions: [{ college_id: cidA, college_name: colA.name, role: 'parent', roles: ['parent'], status: 'active' }],
    });

    await User.create({
      email: adminSingleEmail,
      full_name: 'E2E Single Admin',
      password: pwHash,
      role: 'admin',
      college_id: cidA,
      college: colA.name,
      email_verified: true,
      account_status: 'active',
      institutions: [{ college_id: cidA, college_name: colA.name, role: 'admin', roles: ['admin'], status: 'active' }],
    });

    // Public registration security check: cannot self-assign admin or super_admin (must reject 403), and standard registration creates non-privileged pending account
    const blockedSuperReg = await reqJson(baseUrl, 'POST', '/api/v1/auth/register', {
      email: pendingEmail,
      full_name: 'E2E Pending User',
      password,
      role: 'super_admin',
    });
    assert.ok([401, 403].includes(blockedSuperReg.status), `Public registration must reject super_admin role request (got ${blockedSuperReg.status})`);
    const blockedAdminReg = await reqJson(baseUrl, 'POST', '/api/v1/auth/register', {
      email: pendingEmail,
      full_name: 'E2E Pending User',
      password,
      role: 'admin',
    });
    assert.ok([401, 403].includes(blockedAdminReg.status), `Public registration must reject admin role request (got ${blockedAdminReg.status})`);

    const regRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/register', {
      email: pendingEmail,
      full_name: 'E2E Pending User',
      password,
    });
    assert.ok([200, 201].includes(regRes.status), `Registration failed unexpectedly: ${regRes.status} ${JSON.stringify(regRes.data)}`);
    const createdPending = await User.findOne({ email: pendingEmail });
    assert.notEqual(createdPending.role, 'super_admin', 'Public registration must never grant super_admin');
    assert.notEqual(createdPending.role, 'admin', 'Public registration must never grant admin');
    // Activate email verification, leaving 0 institutional memberships -> pending access
    await User.updateOne({ _id: createdPending._id }, { $set: { email_verified: true, account_status: 'active', institutions: [] } });
    const zeroWsLogin = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', { email: pendingEmail, password });
    assert.equal(zeroWsLogin.status, 200);
    assert.equal(zeroWsLogin.data.workspace_pending, true);
    assert.equal(zeroWsLogin.data.workspaces.length, 0);
    assert.equal(zeroWsLogin.data.account_state, 'invitation_required');
    const zeroProtected = await reqJson(baseUrl, 'GET', '/teacher/dashboard', null, {
      Authorization: `Bearer ${zeroWsLogin.data.access_token}`,
    });
    assert.equal(zeroProtected.status, 403, '0-workspace pre-workspace token must be blocked from role routes');

    // Verify single-role logins (Student, Parent, Admin, Super Admin) auto-bind cleanly
    const stuLogin = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', { email: studentEmail, password });
    assert.equal(stuLogin.status, 200);
    assert.equal(stuLogin.data.requires_workspace_selection, false);
    assert.equal(stuLogin.data.active_workspace?.role, 'student');

    const supLogin = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', { email: superEmail, password });
    assert.equal(supLogin.status, 200);
    assert.equal(supLogin.data.active_workspace?.role, 'super_admin');
    const superToken = supLogin.data.access_token;

    // ─── MANDATORY 27-STEP WORKFLOW (Section 48) ─────────────────────────────────
    // 1-2: Create test identity with Teacher membership
    const multiUser = await User.create({
      email: multiEmail,
      full_name: 'E2E Multi Role User',
      password: pwHash,
      role: 'teacher',
      college_id: cidA,
      college: colA.name,
      email_verified: true,
      account_status: 'active',
      institutions: [{ college_id: cidA, college_name: colA.name, role: 'teacher', roles: ['teacher'], status: 'active' }],
    });

    // 3-4: Sign in -> single Teacher workspace redirects automatically
    let res = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', { email: multiEmail, password });
    loginLatencies.push(res.ms);
    assert.equal(res.status, 200);
    assert.equal(res.data.workspace_pending, false);
    assert.equal(res.data.requires_workspace_selection, false);
    assert.equal(res.data.active_workspace.role, 'teacher');
    assert.equal(res.data.active_workspace.portal_path, '/teacher');

    // 5: Establish authorised Parent relationship & multi-role membership
    await User.updateOne(
      { _id: multiUser._id },
      {
        $set: {
          institutions: [
            { college_id: cidA, college_name: colA.name, role: 'teacher', roles: ['teacher', 'parent'], status: 'active' },
          ],
        },
      }
    );
    await GuardianRelationship.create({
      parent_email: multiEmail,
      student_email: studentEmail,
      college_id: cidA,
      relationship_type: 'legal_guardian',
      status: 'active',
      verification_method: 'admin_approval',
      consent_granted: true,
      consent_granted_at: new Date(),
      consent_granted_by: superEmail,
      approved_by: superEmail,
      approved_at: new Date(),
    });

    // 6-7: Sign in again -> multi-workspace selector returns ONLY Teacher & Parent
    res = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', { email: multiEmail, password });
    loginLatencies.push(res.ms);
    assert.equal(res.status, 200);
    assert.equal(res.data.workspace_pending, true);
    assert.equal(res.data.requires_workspace_selection, true);
    assert.equal(res.data.workspaces.length, 2);
    assert.deepEqual(res.data.workspaces.map((w) => w.role).sort(), ['parent', 'teacher']);

    // Pre-workspace token cannot call teacher/admin APIs
    const preBlocked = await reqJson(baseUrl, 'GET', '/teacher/dashboard', null, {
      Authorization: `Bearer ${res.data.access_token}`,
    });
    assert.equal(preBlocked.status, 403);

    // 8-9: Select Teacher workspace -> verify academic access
    res = await reqJson(baseUrl, 'POST', '/api/v1/auth/workspaces/select', {
      workspace_id: `${cidA}::teacher`,
      remember_workspace: true,
    }, { Authorization: `Bearer ${res.data.access_token}` });
    switchLatencies.push(res.ms);
    assert.equal(res.status, 200);
    let teacherToken = res.data.access_token;
    assert.equal(res.data.active_workspace.id, `${cidA}::teacher`);

    const teacherDash = await reqJson(baseUrl, 'GET', '/teacher/dashboard', null, {
      Authorization: `Bearer ${teacherToken}`,
      'X-Workspace-Id': `${cidA}::teacher`,
    });
    assert.equal(teacherDash.status, 200, 'Teacher workspace must access /teacher/dashboard');

    // 10-12: Switch to Parent workspace & verify cross-tab X-Workspace-Id isolation + guardian data
    res = await reqJson(baseUrl, 'POST', '/api/v1/auth/workspaces/switch', {
      workspace_id: `${cidA}::parent`,
      remember_workspace: true,
    }, { Authorization: `Bearer ${teacherToken}` });
    switchLatencies.push(res.ms);
    assert.equal(res.status, 200);
    const parentToken = res.data.access_token;
    assert.equal(res.data.active_workspace.role, 'parent');

    // Previous teacher token was rotated on switch -> must fail
    const staleTeacher = await reqJson(baseUrl, 'GET', '/teacher/dashboard', null, {
      Authorization: `Bearer ${teacherToken}`,
    });
    assert.equal(staleTeacher.status, 401, 'Rotated access token from previous workspace must be invalidated');

    // Stale X-Workspace-Id header from another tab must be rejected with 409 WORKSPACE_CONTEXT_MISMATCH
    const staleTabHeader = await reqJson(baseUrl, 'GET', '/parent/relationships', null, {
      Authorization: `Bearer ${parentToken}`,
      'X-Workspace-Id': `${cidA}::teacher`,
    });
    assert.equal(staleTabHeader.status, 409);

    // Parent token cannot access Teacher API
    const parentOnTeacher = await reqJson(baseUrl, 'GET', '/teacher/dashboard', null, {
      Authorization: `Bearer ${parentToken}`,
      'X-Workspace-Id': `${cidA}::parent`,
    });
    assert.equal(parentOnTeacher.status, 403);

    // Valid Parent workspace request succeeds and sees authorised guardian ward
    const parentRels = await reqJson(baseUrl, 'GET', '/parent/relationships', null, {
      Authorization: `Bearer ${parentToken}`,
      'X-Workspace-Id': `${cidA}::parent`,
    });
    assert.equal(parentRels.status, 200);
    assert.ok(parentRels.data.relationships.some((r) => r.student_email === studentEmail));

    // Unrelated student denied for Parent
    const unrelatedWard = await reqJson(baseUrl, 'GET', `/parent/child/dashboard/${encodeURIComponent(adminSingleEmail)}`, null, {
      Authorization: `Bearer ${parentToken}`,
    });
    assert.equal(unrelatedWard.status, 403);

    // 13-14: Attempt Admin API while Parent -> denied 403
    const deniedAdmin = await reqJson(baseUrl, 'GET', '/api/v1/admin/users', null, {
      Authorization: `Bearer ${parentToken}`,
    });
    assert.equal(deniedAdmin.status, 403);

    // 15-16: Provision Admin membership in Inst A + Teacher membership in Inst B (multi-institution!)
    const assignRes = await reqJson(baseUrl, 'POST', `/api/v1/admin/users/${multiUser._id.toString()}/assign-role?college_id=${cidA}`, {
      role: 'admin',
      add_role: true,
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(assignRes.status, 200);

    await User.updateOne(
      { _id: multiUser._id },
      {
        $push: {
          institutions: { college_id: cidB, college_name: colB.name, role: 'teacher', roles: ['teacher'], status: 'active' },
        },
      }
    );

    // Role assignment invalidates prior sessions so updated workspaces/permissions are fetched cleanly on fresh sign-in
    const oldSessionInvalidated = await reqJson(baseUrl, 'GET', '/api/v1/auth/workspaces', null, {
      Authorization: `Bearer ${parentToken}`,
    });
    assert.equal(oldSessionInvalidated.status, 401, 'Role grant must invalidate pre-grant sessions');

    const freshLoginAfterGrant = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', {
      email: multiEmail,
      password,
    });
    assert.equal(freshLoginAfterGrant.status, 200);
    assert.equal(freshLoginAfterGrant.data.workspace_pending, true);
    assert.equal(freshLoginAfterGrant.data.workspaces.length, 4, 'User should have 3 roles in Inst A + Teacher in Inst B');

    const selParentAfterGrant = await reqJson(baseUrl, 'POST', '/api/v1/auth/workspaces/select', {
      workspace_id: `${cidA}::parent`,
    }, { Authorization: `Bearer ${freshLoginAfterGrant.data.access_token}` });
    assert.equal(selParentAfterGrant.status, 200);
    const activeParentToken = selParentAfterGrant.data.access_token;

    const wsList = await reqJson(baseUrl, 'GET', '/api/v1/auth/workspaces', null, {
      Authorization: `Bearer ${activeParentToken}`,
    });
    wsLookupLatencies.push(wsList.ms);
    assert.equal(wsList.status, 200);
    assert.equal(wsList.data.workspaces.length, 4);

    // Request Admin workspace BEFORE enrolling MFA -> must be blocked with MFA_ENROLLMENT_REQUIRED
    const blockedNoMfa = await reqJson(baseUrl, 'POST', '/api/v1/auth/workspaces/switch', {
      workspace_id: `${cidA}::admin`,
    }, { Authorization: `Bearer ${activeParentToken}` });
    assert.equal(blockedNoMfa.status, 403);
    assert.equal(blockedNoMfa.data.code, 'MFA_ENROLLMENT_REQUIRED');

    // Attempt bypass via requested_workspace_id at login without MFA -> must NEVER grant admin workspace (either 403 or workspace_pending selector)
    const bypassLoginAttempt = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', {
      email: multiEmail,
      password,
      requested_workspace_id: `${cidA}::admin`,
    });
    assert.ok(
      bypassLoginAttempt.status === 403 ||
      (bypassLoginAttempt.status === 200 && bypassLoginAttempt.data.workspace_pending === true && bypassLoginAttempt.data.active_workspace === null),
      'Un-enrolled MFA login must never bind a privileged admin workspace'
    );

    // 17-19: Enroll TOTP MFA & perform step-up switch into Admin workspace
    const mfaSetup = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/setup', {}, {
      Authorization: `Bearer ${activeParentToken}`,
    });
    assert.equal(mfaSetup.status, 200);
    const totpSecret = mfaSetup.data.secret;
    const totpCode = generateTotpNow(totpSecret);

    const mfaVerify = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/verify', { code: totpCode }, {
      Authorization: `Bearer ${activeParentToken}`,
    });
    assert.equal(mfaVerify.status, 200);
    assert.equal(mfaVerify.data.mfa_enabled, true);

    // Force stale mfa_verified_at (>35 min old) on current UserSession to test step-up prompt
    await UserSession.updateMany({ userId: multiEmail }, { $set: { mfa_verified_at: new Date(Date.now() - 35 * 60 * 1000) } });

    const stepUpPrompt = await reqJson(baseUrl, 'POST', '/api/v1/auth/workspaces/switch', {
      workspace_id: `${cidA}::admin`,
    }, { Authorization: `Bearer ${activeParentToken}` });
    assert.equal(stepUpPrompt.status, 403);
    assert.equal(stepUpPrompt.data.code, 'MFA_STEP_UP_REQUIRED');
    const stepUpToken = stepUpPrompt.data.mfa_token;

    // Cross-session stepUp token binding check: mint another session and ensure Session 1's mfa_token is rejected on Session 2!
    const secondLoginMfa = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', { email: multiEmail, password });
    assert.equal(secondLoginMfa.status, 200);
    assert.equal(secondLoginMfa.data.mfa_required, true);
    const secondSessionRes = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/challenge', {
      mfa_token: secondLoginMfa.data.mfa_token,
      code: generateTotpNow(totpSecret),
    });
    assert.equal(secondSessionRes.status, 200);
    const secondSessionToken = secondSessionRes.data.access_token;

    const stolenStepUp = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/step-up', {
      mfa_token: stepUpToken,
      code: generateTotpNow(totpSecret),
    }, { Authorization: `Bearer ${secondSessionToken}` });
    assert.equal(stolenStepUp.status, 401, 'Step-up mfa_token bound to Session 1 must be rejected on Session 2');

    // Complete step-up on original session
    const stepUpDone = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/step-up', {
      mfa_token: stepUpToken,
      code: generateTotpNow(totpSecret),
      remember_workspace: true,
    }, { Authorization: `Bearer ${activeParentToken}` });
    assert.equal(stepUpDone.status, 200);
    const adminToken = stepUpDone.data.access_token;
    assert.equal(stepUpDone.data.active_workspace.id, `${cidA}::admin`);

    const adminAllowed = await reqJson(baseUrl, 'GET', '/api/v1/admin/users', null, {
      Authorization: `Bearer ${adminToken}`,
      'X-Workspace-Id': `${cidA}::admin`,
    });
    assert.equal(adminAllowed.status, 200, 'Verified Admin session must access Admin APIs');

    // Verify remember last workspace -> login again with use_last_workspace: true after MFA selects admin
    const rememberLogin = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', {
      email: multiEmail,
      password,
      use_last_workspace: true,
    });
    assert.equal(rememberLogin.status, 200);
    assert.equal(rememberLogin.data.mfa_required, true);
    const rememberDone = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/challenge', {
      mfa_token: rememberLogin.data.mfa_token,
      code: generateTotpNow(totpSecret),
    });
    assert.equal(rememberDone.status, 200);
    assert.equal(rememberDone.data.active_workspace?.id, `${cidA}::admin`);

    // 20-22: Revoke Admin membership -> Admin API immediately denied, unrelated Teacher & Parent remain active!
    // Switch Session 2 to Inst B Teacher first to verify unrelated session remains unaffected!
    const selInstB = await reqJson(baseUrl, 'POST', '/api/v1/auth/workspaces/select', {
      workspace_id: `${cidB}::teacher`,
    }, { Authorization: `Bearer ${secondSessionToken}` });
    assert.equal(selInstB.status, 200);
    const instBTeacherToken = selInstB.data.access_token;

    const revokeAdmin = await reqJson(baseUrl, 'POST', `/api/v1/admin/users/${multiUser._id.toString()}/revoke-role?college_id=${cidA}`, {
      role: 'admin',
    }, { Authorization: `Bearer ${superToken}` });
    assert.equal(revokeAdmin.status, 200);

    const afterRevokeAdmin = await reqJson(baseUrl, 'GET', '/api/v1/admin/users', null, {
      Authorization: `Bearer ${adminToken}`,
    });
    assert.ok([401, 403].includes(afterRevokeAdmin.status), `Revoked Admin session must fail (got ${afterRevokeAdmin.status})`);

    // Unrelated Institution B Teacher session must still be active and working!
    const instBStillWorks = await reqJson(baseUrl, 'GET', '/teacher/dashboard', null, {
      Authorization: `Bearer ${instBTeacherToken}`,
      'X-Workspace-Id': `${cidB}::teacher`,
    });
    assert.equal(instBStillWorks.status, 200, 'Unrelated Inst B Teacher membership must remain operational after Inst A Admin revocation');

    // Remembered last workspace (`cidA::admin`) is now revoked -> login must re-present valid workspaces (`teacher`, `parent`, `cidB::teacher`)!
    const afterRevokeLogin = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', {
      email: multiEmail,
      password,
      use_last_workspace: true,
    });
    const afterRevokeMfa = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/challenge', {
      mfa_token: afterRevokeLogin.data.mfa_token,
      code: generateTotpNow(totpSecret),
    });
    assert.equal(afterRevokeMfa.status, 200);
    assert.equal(afterRevokeMfa.data.workspace_pending, true, 'Revoked remembered workspace must fall back to workspace selection');
    assert.ok(!afterRevokeMfa.data.workspaces.some((w) => w.id === `${cidA}::admin`), 'Revoked Admin workspace must not appear');

    // 23-24: Mobile client (Flutter User-Agent) sign-in & workspace resolution
    const mobLogin = await reqJson(baseUrl, 'POST', '/api/v1/auth/login', { email: multiEmail, password }, {
      'User-Agent': 'Dart/3.11 (dart:io) SmartFace-Mobile',
    });
    assert.equal(mobLogin.status, 200);
    assert.equal(mobLogin.data.mfa_required, true);
    const mobMfa = await reqJson(baseUrl, 'POST', '/api/v1/auth/mfa/challenge', {
      mfa_token: mobMfaCodeToken(mobLogin),
      code: generateTotpNow(totpSecret),
    }, { 'User-Agent': 'Dart/3.11 (dart:io) SmartFace-Mobile' });
    assert.equal(mobMfa.status, 200);
    assert.equal(mobMfa.data.workspaces.length, 3);
    const mobTeacher = await reqJson(baseUrl, 'POST', '/api/v1/auth/workspaces/select', {
      workspace_id: `${cidA}::teacher`,
    }, { Authorization: `Bearer ${mobMfa.data.access_token}` });
    assert.equal(mobTeacher.status, 200);
    const mobToken = mobTeacher.data.access_token;

    // 25-26: List sessions & revoke the mobile session -> subsequent protected request rejected 401
    const sessList = await reqJson(baseUrl, 'GET', '/api/v1/auth/sessions', null, {
      Authorization: `Bearer ${instBTeacherToken}`,
    });
    assert.equal(sessList.status, 200);
    const mobSessList = Array.isArray(sessList.data) ? sessList.data : (sessList.data.sessions || []);
    const mobSess = mobSessList.find((s) => String(s.device || '').includes('SmartFace-Mobile'));
    assert.ok(mobSess, 'Mobile session must appear in /auth/sessions');

    const delSess = await reqJson(baseUrl, 'DELETE', `/api/v1/auth/sessions/${mobSess.id || mobSess._id}`, null, {
      Authorization: `Bearer ${instBTeacherToken}`,
    });
    assert.equal(delSess.status, 200);

    const afterRevokeMob = await reqJson(baseUrl, 'GET', '/teacher/dashboard', null, {
      Authorization: `Bearer ${mobToken}`,
    });
    assert.equal(afterRevokeMob.status, 401, 'Revoked session token must immediately return 401');

    // 27: Verify protected audit records exist & leak zero secrets
    const auditLogs = await AttendanceAuditLog.find({ actor_email: multiEmail }).lean();
    assert.ok(auditLogs.length >= 4, 'Security events must be persisted in AttendanceAuditLog');
    const serialized = JSON.stringify(auditLogs);
    assert.ok(!serialized.includes(password), 'Audit logs must never include passwords');
    assert.ok(!serialized.includes(totpSecret), 'Audit logs must never include TOTP secrets');

    // Extra timing samples for p95 metrics
    for (let i = 0; i < 10; i++) {
      const wl = await reqJson(baseUrl, 'GET', '/api/v1/auth/workspaces', null, {
        Authorization: `Bearer ${instBTeacherToken}`,
      });
      if (wl.status === 200) wsLookupLatencies.push(wl.ms);
    }

    loginLatencies.sort((a, b) => a - b);
    wsLookupLatencies.sort((a, b) => a - b);
    switchLatencies.sort((a, b) => a - b);

    console.log('✅ All 27-step E2E workflow & security matrix assertions PASSED.');
    console.log(`📊 Performance Summary (local loopback + live MongoDB):`);
    console.log(`   - Login latency p95:            ${percentile(loginLatencies, 95)} ms (n=${loginLatencies.length})`);
    console.log(`   - Workspace lookup p95:         ${percentile(wsLookupLatencies, 95)} ms (n=${wsLookupLatencies.length})`);
    console.log(`   - Workspace select/switch p95:  ${percentile(switchLatencies, 95)} ms (n=${switchLatencies.length})`);
  } finally {
    await User.deleteMany({
      email: { $in: [multiEmail, studentEmail, parentOnlyEmail, adminSingleEmail, superEmail, pendingEmail] },
    }).catch(() => {});
    await UserSession.deleteMany({
      userId: { $in: [multiEmail, studentEmail, parentOnlyEmail, adminSingleEmail, superEmail, pendingEmail] },
    }).catch(() => {});
    await GuardianRelationship.deleteMany({ parent_email: multiEmail }).catch(() => {});
    await AttendanceAuditLog.deleteMany({ actor_email: { $in: [multiEmail, superEmail] } }).catch(() => {});
    if (colA?._id) await College.deleteOne({ _id: colA._id }).catch(() => {});
    if (colB?._id) await College.deleteOne({ _id: colB._id }).catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await disconnectDB();
  }
}

function mobMfaCodeToken(res) {
  return res?.data?.mfa_token || '';
}

run().catch((err) => {
  console.error('❌ E2E Suite Failed:', err);
  process.exit(1);
});
