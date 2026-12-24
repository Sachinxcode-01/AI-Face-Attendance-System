# Workspace Switching Workflow

Implemented in `backend/api/src/modules/access-control/workspace-switching.service.js` and exposed via:
- `POST /api/v1/auth/workspaces/select` (from pre-workspace session)
- `POST /api/v1/auth/workspaces/switch` (from active workspace session)
- `POST /api/v1/auth/mfa/step-up` (completing MFA challenge during switch)

## Server-Side Transition Sequence

1. **Authenticate Current Session**: `authenticateAllowPreWorkspace` verifies JWT, live `UserSession`, `account_status`, and password/permission change timestamps.
2. **Validate Target Membership**: `resolveUserWorkspaces(user)` runs live against current `User` & `College` records. Target workspace must exist and be `ACTIVE`; otherwise returns `403 WORKSPACE_ACCESS_DENIED` and writes a `WORKSPACE_ACCESS_DENIED` audit log.
3. **Privileged MFA Policy**:
   - Multi-workspace users and workspace switchers targeting a workspace with `requires_mfa === true` (`admin`, `super_admin`, or college-configured roles) must have `user.mfa.enabled === true` (`403 MFA_ENROLLMENT_REQUIRED` otherwise).
   - If `session.mfa_verified` is false OR `session.mfa_verified_at` is older than `STEP_UP_FRESHNESS_MS` (30 minutes), returns `403 MFA_STEP_UP_REQUIRED` with a short-lived (5-minute) `mfa_token` bound to `purpose: 'workspace_step_up'`, `sub: user.email`, `session_id: session._id`, and `target_workspace_id`.
4. **Atomic Session Rotation**:
   - Generates a new workspace-scoped JWT (`sub`, `role`, `college_id`, `workspace_id`, `mfa_verified`) and a new cryptographic `refreshToken`.
   - Updates `UserSession` in place (`tokenHash`, `refreshTokenHash`, `workspace_id`, `active_role`, `membership_id`, `college_id`, `workspace_pending: false`, `mfa_verified`, `mfa_verified_at`). Previous access token is immediately invalidated.
5. **Client Isolation & Cache Purge**:
   - **Portal** (`AuthContext.tsx`): cancels in-flight queries, clears `queryClient`, namespaces `studentKeys` and `teacherKeys` by `(email, workspaceId)`, sends `X-Workspace-Id` on every non-`/auth/` request (backend returns `409 WORKSPACE_CONTEXT_MISMATCH` if stale across tabs), re-subscribes WebSockets, and broadcasts `workspace_changed` over `BroadcastChannel('sf_auth_sync')` + `storage` events.
   - **Mobile** (`SessionManager` + `ApiService`): persists new `sf_workspace_id` via `SecureTokenStorage`, clears/reloads state via `applyAuthPayload`, and routes via `GoRouter`.
