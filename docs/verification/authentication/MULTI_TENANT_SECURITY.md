# Multi-Tenant & Cross-Workspace Isolation

## Controls Implemented

1. **Session-Scoped Tenant Context**: `User.role` and `User.college_id` are never mutated during `workspaces/select`, `workspaces/switch`, or `/auth/switch-institution`, ensuring concurrent sessions of the same user across different institutions or devices never corrupt one another.
2. **Every Request Revalidated (`backend/api/src/middleware/auth.js`)**:
   - Verifies live `User` and `UserSession` records.
   - Re-computes `resolveUserWorkspaces(dbUser)` against active `institutions[]` and `College` records; revoked or suspended memberships fail immediately with `403 WORKSPACE_REVOKED`.
   - Rejects pre-workspace tokens (`workspace_pending: true`) on all non-auth protected APIs (`403 WORKSPACE_SELECTION_REQUIRED`).
3. **Cross-Tab Workspace Integrity**: Requests including `X-Workspace-Id` that disagree with the token's active session `workspace_id` return `409 WORKSPACE_CONTEXT_MISMATCH`. `X-Workspace-Id` is explicitly listed in CORS `allowedHeaders` (`backend/api/src/app.js`).
4. **Tenant Scope Resolution (`backend/api/src/utils/tenantScope.js`)**: `resolveAdminTenant` prioritizes `req.userCollegeId` (the session's active workspace institution), and `buildTenantUserFilter` / `isSameTenant` match across `institutions[]` in addition to top-level `college_id`.
5. **Guardian Relationship Isolation (`backend/api/src/routes/parent.js`)**: Parent and Admin relationship lookups and approvals filter using `req.userCollegeId` when present, preventing cross-institution leakage for multi-institution accounts.
6. **WebSocket Isolation (`backend/api/src/infrastructure/websocket/websocket.auth.js`)**: Upgrade handshakes validate active `UserSession`, live `User.account_status`, password/permission timestamps, non-pending workspace status, and live workspace membership.
7. **Targeted Role Revocation (`backend/api/src/modules/users/user.service.js`)**: Revoking a specific role removes only matching `active_role`/`college_id` sessions and preserves unrelated active memberships/sessions in other roles or institutions.
