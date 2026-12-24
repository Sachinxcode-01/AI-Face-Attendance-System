# Automated Test Results

All checks below ran cleanly after the final code edit in each respective layer (`backend/api`, `portal`, `mobile`).

## Backend (`backend/api`)
- `node scripts/check-architecture.js`: **PASSED** (`353 files, 0 forbidden imports, 0 cycle(s)`).
- `node tests/unit/test_security_controls.js`: **PASSED**.
- `node tests/unit/test_signin_production.js`: **PASSED** (7/7 scenarios: 5 roles, email normalization, session fixation prevention, Remember Me 30d vs 7d cookies, validation/enumeration, suspended/pending/revoked/role checks, MFA gate, bcrypt->scrypt migration, lockout/rate limit/DB failure).
- `node tests/unit/test_signup_production.js`: **PASSED** (5/5 scenarios: Student/Parent consent, validation, mass assignment/escalation rejection, concurrent duplicate prevention & atomic invite redemption, rate limit/DB failure).
- `node tests/unit/test_google_oauth_enterprise.js` (mocked provider): **PASSED** (6/6 scenarios: PKCE/nonce/scope, cancellation/state/nonce rejection, registration/cookie, 409 no-auto-merge link flow, suspended/revoked/MFA, concurrency/503).
- `node tests/unit/test_github_oauth_enterprise.js` (mocked provider): **PASSED** (6/6 scenarios: PKCE/state/minimal scopes, unverified email/XSS guard, private verified email resolution, numeric ID stability/409 no-auto-merge, suspended/revoked/MFA, concurrency/503).
- `node tests/unit/test_phase03_auth_suite.js`: **PASSED** (9/9 scenarios).
- `node tests/unit/test_admin_enterprise_full.js`: **PASSED**.
- `node tests/integration/run_validation.js`: **PASSED** (live MongoDB + sandboxed server on port 8009: registration, duplicate rejection, unverified 403 gate, OTP verification activation, profile, Student 403 on Teacher routes, Teacher session start, Leave application).
- `node tests/integration/run_unified_workspace_auth_e2e.js`: **PASSED** (live MongoDB: public admin/super_admin self-assignment blocked `401`/`403`; 0-workspace pending state; single-role auto-selection for Student/Super Admin; complete 27-step multi-role Teacher+Parent+InstB+Admin workflow; cross-tab `409 WORKSPACE_CONTEXT_MISMATCH`; TOTP MFA enrollment, stale session step-up prompt, cross-session step-up token rejection `401`, remember-last-workspace revalidation after revocation; mobile User-Agent flow; individual `/auth/sessions/:id` revocation; audit log verification without secret exposure).

## Next.js Portal (`portal`)
- `./node_modules/.bin/tsc --noEmit`: **PASSED** (0 errors).
- `node tests/unified-auth.test.mjs`: **PASSED** (unit verification of `lib/auth.ts`, `middleware.ts` workspace-pending & role guards, login/register page invariants).
- `npm run build`: **PASSED** (all 77 App Router pages and 32.8 kB Middleware compiled).

## Flutter Mobile (`mobile`)
- Targeted `dart analyze` across all 27 modified and added auth/workspace/routing/test files: **PASSED** (`No issues found!`).
- `flutter test test/unified_workspace_auth_test.dart --no-pub`: **PASSED** (3/3 unit test groups: `UserRoleExt`, `normalizeAuthResponse`, `SessionManager` workspace lifecycle & logout cleanup).
