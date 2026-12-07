# Attendance Command Centre Architecture

## Layering & Boundaries
- **API Router**: `backend/api/src/api/v1/admin/attendance/index.js` mounted at `/management/attendance-center` and `/api/v1/admin/attendance-center` via `backend/api/src/routes/management.js` (alongside backward-compatible `backend/api/src/api/v1/admin/attendance.admin.routes.js`).
- **Modular Domain Service**: `backend/api/src/modules/attendance/`
  - `adminCommandCentre.service.js` — Facade exporting unified operations.
  - `adminCommandCentre.helpers.js` — Tenant isolation, policy mapping, eligible roster resolution (`evaluateAttendanceEligibility`), audit/event side-effects.
  - `adminCommandCentre.sessions.js` — Command KPIs, live session monitor, admin session creation, lifecycle interventions, eligible roster.
  - `adminCommandCentre.records.js` — Paginated ledger explorer, formula-safe CSV/Excel exports, manual draft sheets, impact preview, manual/bulk commits, audited correct/void, deterministic shortage reports, historical bucketing, CSV import dry-run & commit.
  - `adminCommandCentre.governance.js` — Anomaly scanning & resolution, discrepancy reconciliation workflow, scoped finalisation locks, controlled audited lock reopening.
- **Zero Cycles & Zero Boundary Violations**: Verified across `336` backend files by `check-architecture.js`.
- **AI Engine Isolation**: Zero edits to `backend/ai/`.
