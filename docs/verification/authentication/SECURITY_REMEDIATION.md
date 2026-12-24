# Security Audit & Remediation Report

Methodology followed: `.agents/skills/security-audit/` (`SKILL.md`, `ATTACK-CLASSES.md`, `WEB-PROTOCOL-AND-AUTH.md`, `DATA-ISOLATION-AND-LIFECYCLE.md`, `DESKTOP-MOBILE-AND-LOCAL-IPC.md`), using source-first inspection and bounded local/loopback verification with synthetic test principals.

## Confirmed Defects Found & Remediated

1. **Pre-Workspace & Cross-Session Step-Up MFA Binding Gap (`High` — Remediated)**
   - **Location**: `backend/api/src/routes/auth.js` (`POST /auth/mfa/step-up`)
   - **Defect**: Decoded `mfa_token` validated `purpose` and `sub`, but omitted `payload.session_id === req.userSession._id.toString()` and target workspace consistency check, allowing a step-up challenge issued to Session A to be submitted under Session B.
   - **Fix & Verification**: Enforced exact `session_id` and `target_workspace_id` matching (`401`/`403` otherwise); verified by negative assertion in `run_unified_workspace_auth_e2e.js`.

2. **`/auth/switch-institution` Super Admin Step-Up Bypass & Unrotated Session (`High` — Remediated)**
   - **Location**: `backend/api/src/routes/auth.js` (`POST /auth/switch-institution`)
   - **Defect**: Dynamic `super_admin` institution switching issued a new session without checking `College` existence/status, without enforcing 30-minute step-up MFA freshness, and without rotating `req.userSession`.
   - **Fix & Verification**: Added `College.findById` active check, TOTP step-up freshness enforcement, and in-place `UserSession` rotation + `_revokedTestTokens` recording.

3. **Login Multi-Workspace Privileged Bypass via `requested_workspace_id` (`Medium` — Remediated)**
   - **Location**: `backend/api/src/modules/auth/sessions/auth-completion.service.js`
   - **Defect**: Passing an explicit `requestedWorkspaceId`/`requestedRole` into `completeAuthenticatedSignIn` skipped the multi-workspace MFA enrollment requirement applied in `selectOrSwitchWorkspace`.
   - **Fix & Verification**: Added explicit `requires_mfa && !user.mfa?.enabled` guard (`403 MFA_ENROLLMENT_REQUIRED`) and verified via `run_unified_workspace_auth_e2e.js`.

4. **MFA Disablement Left Elevated Session Assurance Active (`Medium` — Remediated)**
   - **Location**: `backend/api/src/routes/auth.js` (`POST /auth/mfa/disable`)
   - **Defect**: Disabling MFA cleared `User.mfa` without clearing `mfa_verified` / `mfa_verified_at` on active `UserSession` documents.
   - **Fix**: Added `UserSession.updateMany({ userId: req.userEmail }, { $set: { mfa_verified: false, mfa_verified_at: null, auth_assurance: 'password' } })`.

5. **Guardian Relationship Endpoints Ignored Session-Scoped Tenant Context (`Medium` — Remediated)**
   - **Location**: `backend/api/src/routes/parent.js` (`/relationships`, `/link-student`, `/relationships/:id/approve`)
   - **Defect**: Queries read static `User.college_id` instead of session-scoped `req.userCollegeId`, risking cross-institution visibility when multi-institution users switch workspaces.
   - **Fix**: Prioritized `req.userCollegeId` in parent and admin queries and approvals.

6. **Self-Registered Un-Affiliated Users Received Default Student Workspace (`High` — Remediated)**
   - **Location**: `backend/api/src/modules/access-control/workspace-resolution.service.js`, `registration.service.js`, `User.js`
   - **Defect**: Schema default `role: 'student'` caused newly self-registered users without invitations or colleges to pass the legacy fallback and gain an active `'default::student'` workspace instead of pending access.
   - **Fix & Verification**: Marked un-affiliated public registrations `role_provisioned: false` until invitation acceptance or institutional provisioning; verified in `run_unified_workspace_auth_e2e.js` (`account_state: 'invitation_required'`, `403 WORKSPACE_SELECTION_REQUIRED` on role APIs) while preserving backward compatibility for legacy accounts in `run_validation.js`.

7. **Mobile Release Sandbox Role Switcher & Cleartext HTTP Override Exposure (`High` — Remediated)**
   - **Location**: `mobile/lib/features/settings/screens/server_settings_screen.dart`, `mobile/lib/app/config/env_config.dart`, `mobile/lib/features/sync/services/background_sync_service.dart`
   - **Defect**: `_switchRoleSandbox` allowed any build to switch local role using `'mock_sandbox_jwt_token'`, and `EnvConfig.updateApiUrl` allowed HTTP overrides without `kReleaseMode` HTTPS enforcement.
   - **Fix**: Gated developer sandbox strictly under `kDebugMode`, enforced `https` scheme in `kReleaseMode`, and fixed `BackgroundSyncService` env selection (`kReleaseMode ? 'production' : 'development'`).

8. **Portal CORS Missing `X-Workspace-Id` Header (`Medium` — Remediated)**
   - **Location**: `backend/api/src/app.js`
   - **Defect**: CORS `allowedHeaders` omitted `X-Workspace-Id`, which would fail browser preflight checks on cross-origin portal requests.
   - **Fix**: Added `'X-Workspace-Id'` to CORS `allowedHeaders`.

## Unverified / Needs Deployment Validation
- Live interactive OAuth handshakes against Google/GitHub in production DNS/TLS (`GOOGLE_CLIENT_SECRET` unset in local `.env`).
- Live email delivery timing/DKIM verification via Resend on custom production domain.
- Physical iOS/Android release binary signing, merged `AndroidManifest.xml`, and device deep-link handoff (`needs_validation`).
