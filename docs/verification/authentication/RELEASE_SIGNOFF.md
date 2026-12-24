# Unified Authentication Release Sign-Off

**Overall Code Readiness**: **Implemented & Backend/Static-Verified (Staging Live Browser / OAuth / Device Checks Pending)**

## Production Acceptance Checklist Status

- [x] One unified login page exists (`portal/src/app/auth/login/page.tsx`, `mobile/lib/features/auth/screens/login_screen.dart`).
- [x] Pre-login role selection removed from login and public registration UIs.
- [x] Email and password authentication works across unified endpoints.
- [x] Google & GitHub authentication flows preserved (mocked provider test suites pass; **live interactive Google/GitHub requires `GOOGLE_CLIENT_SECRET` & callback URLs in deployment**).
- [x] Automatic server-side role and workspace detection implemented (`resolveUserWorkspaces`, `completeAuthenticatedSignIn`).
- [x] Single-workspace auto-redirect and multi-workspace selector (`/auth/select-workspace`) implemented across Portal & Mobile.
- [x] Multi-institution memberships, session-scoped workspace switching (`POST /auth/workspaces/switch`), and `WorkspaceSwitcher` shells implemented.
- [x] Mandatory MFA enrollment & session-bound step-up (`POST /auth/mfa/step-up`) enforced when switching/selecting privileged workspaces when multi-workspace.
- [x] Revoked memberships, suspended accounts, revoked sessions (`DELETE /auth/sessions/:id`), and cross-tab `X-Workspace-Id` mismatches rejected server-side (`401` / `403` / `409`).
- [x] Website (`portal/`) and Flutter (`mobile/`) share `backend/api` identity backend.
- [x] Backend architecture check, auth/admin/security unit & integration tests, 27-step E2E workflow, `tsc --noEmit`, `next build`, targeted `dart analyze`, and Flutter unit tests passed after final edits.
- [x] External configuration & runtime test blockers documented in `EXTERNAL_BLOCKERS.md` and `BROWSER_E2E_RESULTS.md`.
- [ ] **Remaining Staging Validations Required Before Production Cutover**: Configure `GOOGLE_CLIENT_SECRET`, explicit `GOOGLE_REDIRECT_URI` / `GITHUB_REDIRECT_URI`, verify live interactive browser OAuth + Core Web Vitals (`LCP`/`INP`/`CLS`), and test `smartface://auth/callback` on physical iOS/Android builds.

## Rollback Notes
- All changes preserve existing `User` schema compatibility (`role`, `college_id`, legacy fallback when `role_provisioned !== false`) and require no destructive database drop/recreation.
- Code rollback can be performed via standard Git branch revert followed by redeploying prior portal/API revisions (`mobile` session keys use additive `FlutterSecureStorage` fields).
