# Portal & Mobile Navigation Map

## Next.js Portal (`portal/`)

| State / Role | Route | Component / Guard |
|---|---|---|
| Unauthenticated | `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/verify` | `middleware.ts` preserves safe relative `from`/`next` (`getSafeRedirectPath`) |
| MFA Pending | `/auth/mfa` | `sessionStorage.sf_mfa_token` -> `/auth/mfa/challenge` |
| Multi-Workspace Selection | `/auth/select-workspace` | Enforced by `middleware.ts` & `DashboardLayout` when `sf_workspace_pending === '1'` and `workspaces.length > 0` |
| Zero Active Workspaces | `/auth/pending-access` | Displays exact `account_state` (`email_verification_required`, `invitation_required`, `institutional_approval_pending`, `membership_suspended`, etc.) |
| `student` / `staff` | `/student` | `StudentWorkspaceShell` (`StudentSidebar` + `StudentTopBar` with `WorkspaceSwitcher`) |
| `teacher` | `/teacher` | `DashboardLayout` + `Sidebar` (`WorkspaceSwitcher`) |
| `admin` / `hod` / `principal` / `management` | `/admin` (`/admin/security` for MFA) | `DashboardLayout` + `Sidebar` (`WorkspaceSwitcher`) |
| `super_admin` | `/admin/super-admin` | `DashboardLayout` + `Sidebar` (`WorkspaceSwitcher`) |
| `parent` | `/parent` | `DashboardLayout` + `Sidebar` (`WorkspaceSwitcher` + `ParentProfileTab`) |

## Flutter Mobile (`mobile/`)

| State / Role | Route | Guard (`RouteGuards.handleRedirect`) |
|---|---|---|
| Unauthenticated | `/auth/login`, `/auth/register`, `/auth/otp`, `/auth/forgot-password`, `/auth/mfa`, `/auth/callback` | Allowed guest routes |
| Zero Active Workspaces / Pending | `/auth/pending-access` (`PendingAccessScreen`) | Forced when `accountState != 'active' && workspaces.isEmpty` |
| Multi-Workspace Selection | `/auth/select-workspace` (`WorkspaceSelectionScreen`) | Forced when `workspacePending || requiresWorkspaceSelection` |
| `student` / `staff` | `/student/dashboard` | Blocked if non-student; `WorkspaceSwitcherSheet` on `StudentProfileScreen` |
| `teacher` (`faculty`/`lecturer`) | `/teacher/dashboard` | Blocked if non-teacher; `WorkspaceSwitcherSheet` in AppBar + `ProfileScreen` |
| `parent` | `/parent/dashboard` | Blocked if non-parent; `WorkspaceSwitcherSheet` in AppBar |
| `admin` / `super_admin` | `/admin/dashboard` | `UserRole.superAdmin` & `UserRole.admin` allowed; `WorkspaceSwitcherSheet` in AppBar |
| `hod` / `principal` / `management` | `/management/dashboard` | Departmental/institution oversight shell |
