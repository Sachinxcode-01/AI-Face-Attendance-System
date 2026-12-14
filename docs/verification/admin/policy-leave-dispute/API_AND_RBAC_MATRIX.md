# Policy, Leave & Dispute API & RBAC Inventory

| Endpoint | Permission | Description |
|---|---|---|
| `GET /policy/rules` | `attendance:command:read` | List active scoped policy overrides |
| `POST /policy/rules` | `policy:manage` | Create/update scoped policy override |
| `DELETE /policy/rules/:id` | `policy:manage` | Archive scoped policy override |
| `POST /policy/rollback/:version` | `policy:rollback` | Restore historical policy snapshot as new version (`admin`/`principal`/`super_admin`) |
| `GET /leaves` | `leave:read_all` | Filterable admin leave queue with overlap & stage flags |
| `POST /leaves/bulk` | `leave:bulk:action` | Bulk approve/reject/review leave applications |
| `GET /leaves/:id/sync-preview` | `attendance:command:read` | Preview sessions matched to approved leave window |
| `POST /leaves/:id/sync-attendance` | `attendance:records:correct` | Mark unfinalised matched sessions as `Approved leave` |
| `GET /disputes` | `attendance:command:read` | Filterable disputes queue with `sla_overdue` evaluation |
| `POST /disputes/sla-scan` | `dispute:sla:manage` | Detect & auto-escalate SLA-breached disputes (`Escalated`) |
| `POST /disputes/bulk` | `dispute:bulk:resolve` | Atomic bulk approve/reject/escalate respecting `is_finalised` lock |

Mounted under `/api/v1/admin/attendance-governance` and `/management/attendance-governance`. Read-only Nexa tool `get_policy_and_governance_summary` registered in `backend/api/src/modules/nexa/tools/leave.tools.js`.
