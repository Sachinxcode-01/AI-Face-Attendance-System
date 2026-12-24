# SmartFace Unified Authentication — Source Audit

Date: 2026-12-16
Scope inspected: `backend/api/`, `portal/`, `mobile/`

## Pre-Implementation Findings

1. **Pre-login role selection friction & mismatch**:
   - `portal/src/app/auth/login/page.tsx` presented 5 explicit role selector buttons and honored `?role=` query parameters prior to authentication.
   - `portal/src/app/auth/register/page.tsx` and `mobile/lib/features/auth/screens/register_screen.dart` exposed public Student/Parent role pickers and submitted self-selected roles instead of defaulting to server-side provisioning/invitation validation.
   - `mobile/lib/features/auth/widgets/auth_shared_widgets.dart` (`SocialIconRow`) defaulted `widget.role ?? 'Student'` on `/auth/google` and `/auth/github`.
   - `portal/src/components/landing/RoleGatewaySection.tsx` linked directly to `/auth/login?role=...` and `/auth/register?role=...`.

2. **Session-scoped vs global user role mutation**:
   - `backend/api/src/routes/auth.js` (`/switch-institution`) previously risked leaving stale global role/college assumptions or returning inconsistent auth shapes across concurrent tabs/devices.
   - `User` records lacked clean session-isolated active workspace bindings (`UserSession.workspace_id`, `UserSession.active_role`, `UserSession.membership_id`, `UserSession.workspace_pending`, `UserSession.mfa_verified`).

3. **Zero-workspace & multi-institution gaps**:
   - Newly self-registered accounts without institutional affiliations (`institutions: []`, no `college_id`, no `college`) fell through `resolveUserWorkspaces` legacy single-role fallback instead of entering a pre-workspace `pending-access` state.
   - Neither `portal` nor `mobile` had dedicated `/auth/select-workspace` or `/auth/pending-access` screens.
   - `mobile` `RouteGuards` omitted `UserRole.superAdmin`, `workspace_pending`, and `account_state` gates, and `mobile/lib/features/settings/screens/server_settings_screen.dart` exposed `_switchRoleSandbox` in all build modes.

4. **Missing workspace transport & cache isolation**:
   - `mobile/lib/core/services/auth_service.dart` called `/auth/mobile/login-password` and `/auth/mobile/register` instead of the unified `/auth/login` and `/auth/register` contracts.
   - Both mobile HTTP clients lacked `X-Workspace-Id` injection and `Completer<bool>` refresh locking.
   - `backend/api/src/app.js` CORS `allowedHeaders` omitted `X-Workspace-Id`.
   - `portal/src/core/query/queryKeys.ts` keyed caches only by email rather than `(email, workspaceId)`.
   - `portal/src/app/parent/page.tsx` used standalone `<Navbar />` instead of `<DashboardLayout />`.

5. **Out-of-bounds / preserved subsystems**:
   - Core facial recognition modules (`core/`, `backend/ai/`) were not modified.
   - Existing working user accounts, bcrypt/scrypt password verification, OTP/email verification, TOTP MFA, and existing `User` / `UserSession` / `Invitation` / `GuardianRelationship` collections were reused directly.
