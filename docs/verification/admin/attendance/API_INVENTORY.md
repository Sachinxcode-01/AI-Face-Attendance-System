# Enterprise Attendance Command Centre — API Inventory

All endpoints are mounted under `/api/v1/admin/attendance-center` and `/management/attendance-center` (with existing `/management/attendance`, `/management/sessions/:id/*`, `/management/policy/*` preserved cleanly).

| Method & Path | Permission | Purpose |
|---|---|---|
| `GET /dashboard` | `attendance:command:read` | Institutional KPIs & source/dept breakdown |
| `GET /live-monitor` | `attendance:command:read` | Live session telemetry & unrecorded roster gaps |
| `GET /live-stream` | `attendance:command:read` | Tenant-scoped SSE live event stream |
| `GET /sessions` | `attendance:command:read` | Paginated institutional session directory |
| `POST /sessions` | `sessions:admin:create` | Create/schedule session w/ duplicate & authority guard |
| `POST /sessions/:id/intervene` | `sessions:admin:intervene` | Transition session (`ready`..`archive` / `extend`) |
| `GET /sessions/:id/eligible-roster` | `attendance:command:read` | Eligible/blocked students & current attendance status |
| `GET /records` | `attendance:command:read` | Multi-filter sorted & paginated attendance explorer |
| `GET /records/export` | `attendance:export` | Formula-safe CSV / Excel / JSON export |
| `GET /drafts/:sessionId` & `POST /drafts` | `attendance:manual:record` | Retrieve/persist session marking draft |
| `POST /preview-impact` | `attendance:manual:record` | Dry-run impact & student % delta preview |
| `POST /manual` & `POST /bulk` | `attendance:manual:record` / `attendance:bulk:record` | Eligible-checked & lock-guarded marking commit |
| `POST /records/:id/correct` & `/void` | `attendance:records:correct` | Versioned correction or immutable soft-void |
| `GET /shortages` & `GET /historical` | `attendance:command:read` | Shortage forecast & academic-year breakdown |
| `POST /import/preview` & `/import/commit` | `attendance:import` | CSV import dry-run & atomic commit |
| `POST /anomalies/scan`, `GET /anomalies`, `POST /anomalies/:id/resolve` | `attendance:anomalies:manage` | Anomaly detection & triage workflow |
| `POST /reconciliation/scan`, `GET /reconciliation`, `POST /reconciliation/:id/resolve` | `attendance:reconcile` | Discrepancy detection & resolution |
| `POST /finalise`, `GET /locks`, `POST /locks/:id/reopen` | `attendance:finalise` / `attendance:reopen-finalised` | Scoped finalisation & controlled reopen |
