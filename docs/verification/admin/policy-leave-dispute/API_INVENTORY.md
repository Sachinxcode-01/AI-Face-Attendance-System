# Policy, Leave & Dispute Engine — API & Control Inventory

Mounted at `/api/v1/admin/attendance-governance` and `/management/attendance-governance` (`backend/api/src/api/v1/admin/attendance/governance.routes.js`):

| Method & Path | Permission | Description |
|---|---|---|
| `GET /policy/rules` | `attendance:command:read` | List scoped department/programme/subject/semester overrides |
| `POST /policy/rules` | `policy:manage` | Create or update scoped policy override (increments rule version) |
| `DELETE /policy/rules/:id` | `policy:manage` | Archive scoped policy override |
| `POST /policy/rollback/:version` | `policy:rollback` | Roll back `College.attendance_policy` to prior snapshot as new version |
| `GET /leaves` | `leave:read_all` | Searchable, filterable leave queue with overlap flags & stage tracking |
| `POST /leaves/bulk` | `leave:bulk:action` | Bulk Approve / Reject / Under Review / Clarification up to 100 items |
| `GET /leaves/:id/sync-preview` | `attendance:command:read` | Preview sessions in approved leave window |
| `POST /leaves/:id/sync-attendance` | `attendance:records:correct` | Mark unfinalised sessions in window as `Approved leave` |
| `GET /disputes` | `attendance:command:read` | Searchable dispute queue with category & SLA overdue filtering |
| `POST /disputes/sla-scan` | `dispute:sla:manage` | Scan & auto-escalate open disputes past SLA deadline |
| `POST /disputes/bulk` | `dispute:bulk:resolve` | Bulk Approve / Reject / Escalate respecting `is_finalised` guard |

## Frontend Panels (`portal/src/features/admin/attendance/components/`)
- `PolicyEnginePanel.tsx` (extended policy inputs, Leave Rules form, Scoped Overrides table, Version History & Rollback modal)
- `LeaveGovernancePanel.tsx` (search, filters, overlap/stage/attachment badges, bulk action bar, Approved Leave → Attendance Session Sync modal)
- `DisputeResolutionPanel.tsx` (search, filters, SLA scan, overdue badges, investigator assignment modal, audit trail modal, bulk actions)

## Nexa AI Integration
- `get_policy_and_governance_summary` (`backend/api/src/modules/nexa/tools/leave.tools.js`), read-only for `admin`, `super_admin`, `principal`, `hod`, `management`.
