# Web & Mobile Shared Authentication Integration

Both clients consume the same Node.js identity API (`backend/api/src/routes/auth.js`) and never maintain competing user/permission stores.

## Next.js Portal (`portal/`)
- **Screens**:
  - Unified Sign In: `portal/src/app/auth/login/page.tsx` (`Welcome back to SmartFace`)
  - Unified Registration: `portal/src/app/auth/register/page.tsx` (with optional `invitation_code`)
  - Workspace Selection: `portal/src/app/auth/select-workspace/page.tsx` (grouped by institution, reduced-motion aware, step-up MFA dialog)
  - Pending Access: `portal/src/app/auth/pending-access/page.tsx`
  - Handoff Pages: `verify/page.tsx`, `mfa/page.tsx`, `oauth/callback/page.tsx`, `link-account/page.tsx`, `accept-invitation/page.tsx`
- **Global Switcher & Shells**:
  - `portal/src/components/auth/WorkspaceSwitcher.tsx` integrated into `Sidebar.tsx`, `StudentSidebar.tsx`, `StudentTopBar.tsx`, `Navbar.tsx`.
  - `portal/src/app/parent/page.tsx` unified under `<DashboardLayout />`.
  - `portal/src/app/admin/security/page.tsx` includes `AccountSecurityCard` toggle for Admin/Super Admin TOTP enrollment and session management.

## Flutter Mobile (`mobile/`)
- **Unified Auth & Workspace Storage**:
  - `SessionManager` (`mobile/lib/features/auth/controllers/session_manager.dart`) & `SecureTokenStorage` persist `access_token`, `refresh_token`, `workspace_id`, `college_id`, `workspaces`, `workspace_pending`, `account_state`, `mfa_enabled` in `FlutterSecureStorage` (OS keystore/keychain).
  - `ApiService` (`core/network/api_service.dart` & `core/services/api_service.dart`) injects `X-Workspace-Id`, uses `Completer<bool>` refresh locking, and exposes `/auth/workspaces`, `/auth/workspaces/select`, `/auth/workspaces/switch`, `/auth/mfa/challenge`, and `/auth/mfa/step-up`.
- **Screens & Widgets**:
  - `LoginScreen` & `RegisterScreen` (removed role pickers; added optional `Invitation Code`)
  - `MfaChallengeScreen` (`/auth/mfa`), `WorkspaceSelectionScreen` (`/auth/select-workspace`), `PendingAccessScreen` (`/auth/pending-access`)
  - `WorkspaceSwitcherSheet` mounted on Student, Teacher, Parent, and Admin screens/profiles
  - `RouteGuards` (`mobile/lib/app/router/route_guards.dart`) handles `UserRole.superAdmin`, `staff`, `workspacePending`, `accountState`, and `/auth/callback` deep links (`smartface://auth/callback` configured in `AndroidManifest.xml` and `Info.plist`).
  - `ServerSettingsScreen`: `_switchRoleSandbox` restricted strictly to `kDebugMode`.
