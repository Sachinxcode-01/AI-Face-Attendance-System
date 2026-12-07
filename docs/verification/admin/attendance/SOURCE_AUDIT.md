# Enterprise Attendance Command Centre — Source Audit

## Inspected Modules & Findings
- **`portal/src/app/admin/attendance/page.tsx`**: Previously limited to 5 basic tabs (`ledger`, `sessions`, `policy`, `leaves`, `disputes`) without live monitor cards, eligible roster visibility, draft/bulk manual entry, anomaly scanning, reconciliation queue, shortage forecasting, CSV import, or lock management.
- **`backend/api/src/routes/attendance.js`**: `GET /attendance/command-center` previously returned `85` when no `AttendanceAnalytics` aggregate row existed (`const avgHealth = totals ? Math.round(totals.avgHealth) : 85;`). Fixed to return `null` when empty.
- **`backend/api/src/routes/adminOperations.js`**: `GET /sessions` previously queried only `teacher_id` from faculty emails; expanded to query by canonical `college_id` as well as legacy faculty emails.
- **`backend/api/src/models/Session.js`**: Extended with `archived` status, academic structure foreign references (`department_id`, `programme_id`, `section_id`, `subject_id`, `subject_offering_id`, `academic_year_id`, `academic_term_id`, `campus_id`), session creation provenance, and partial unique index on `{ college_id: 1, occurrence_id: 1 }` preventing duplicate active/scheduled sessions per occurrence.
- **`backend/api/src/models/Attendance.js`**: Extended with immutable soft-void fields (`is_voided`, `voided_at`, `voided_by`, `void_reason`), provenance `source`, optimistic `version`, finalisation metadata, and academic context fields.
- **`backend/api/src/modules/attendance/attendance.calculator.js`**: Reused as the single source of truth; added `Half-day` (configurable `0.5` weight) and `Voided` non-conducted exclusion without altering existing integer basis-point recovery math.
