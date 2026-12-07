# Attendance Command Centre — RBAC Permission Matrix

Defined in `backend/api/src/shared/security/rbac.js`:

| Permission Key | Super Admin / Admin / Principal | HOD | Management | Teacher / Student / Parent |
|---|---|---|---|---|
| `attendance:command:read` | Allowed | Allowed | Allowed | Denied (403) |
| `attendance:export` | Allowed | Allowed | Allowed | Denied (403) |
| `attendance:manual:record` | Allowed | Allowed | Denied (403) | Denied (403) |
| `attendance:anomalies:manage` | Allowed | Allowed | Denied (403) | Denied (403) |
| `attendance:bulk:record` | Allowed | Denied (403) | Denied (403) | Denied (403) |
| `attendance:records:correct` | Allowed | Denied (403) | Denied (403) | Denied (403) |
| `attendance:import` | Allowed | Denied (403) | Denied (403) | Denied (403) |
| `attendance:reconcile` | Allowed | Denied (403) | Denied (403) | Denied (403) |
| `attendance:finalise` | Allowed | Denied (403) | Denied (403) | Denied (403) |
| `attendance:reopen-finalised` | Allowed | Denied (403) | Denied (403) | Denied (403) |
| `sessions:admin:create` | Allowed | Denied (403) | Denied (403) | Denied (403) |
| `sessions:admin:intervene` | Allowed | Denied (403) | Denied (403) | Denied (403) |

All routes enforce `authenticate`, `requireRole(...)`, `requirePermission(...)`, and canonical tenant isolation via `resolveAdminTenant` (`college_id`).
