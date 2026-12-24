# Workspace Resolution Specification

Implemented in `backend/api/src/modules/access-control/workspace-resolution.service.js` and `backend/api/src/modules/auth/sessions/auth-completion.service.js`.

## Resolution Rules

1. **Global Account Gate**: Non-`active` `User.account_status` blocks issuance of active workspaces and maps to `email_verification_required`, `institutional_approval_pending`, `account_suspended`, or `account_restricted`.
2. **Institutional Membership Evaluation**:
   - Every entry in `user.institutions[]` is checked for `inst.status === 'active'` and college lifecycle status (`College.is_active !== false && !['suspended', 'offboarded'].includes(College.lifecycle_status)`).
   - Both `inst.role` and `inst.roles[]` are expanded cleanly per institution and deduplicated by `buildWorkspaceId(collegeId, role)` -> `<collegeId>::<role>`.
   - Suspending or revoking one institution excludes only that institution's workspaces while keeping other active institutions available.
3. **Platform Super Admin**:
   - Added as `platform::super_admin` only if no explicit `super_admin` workspace was already materialized in `institutions[]`.
4. **Legacy Compatibility Fallback**:
   - Single-role users with `user.college_id` or `user.college` (or unit mocks without an explicit `institutions` array) resolve `<collegeId>::<role>`.
   - Database users with `institutions: []` and no `college_id`/`college` resolve **0 active workspaces** (`workspace_pending: true`, `account_state: 'email_verification_required' | 'invitation_required'`).
5. **Post-Sign-In Binding**:
   - `0 workspaces`: pre-workspace JWT (`workspace_pending: true`), HTTP 200 `{ workspaces: [], workspace_pending: true, account_state }`, Portal routes to `/auth/pending-access`, Mobile routes to `/auth/pending-access`. Protected non-auth routes reject with `403 WORKSPACE_SELECTION_REQUIRED`.
   - `1 workspace`: auto-bound session (`workspace_pending: false`), Portal/Mobile redirect straight to role dashboard.
   - `>1 workspaces`: pre-workspace JWT (`requires_workspace_selection: true`), unless client supplies an authorised `use_last_workspace: true` for a workspace that satisfies MFA requirements (or a non-privileged preference). Privileged auto-selection at login without MFA is blocked when multi-workspace.
