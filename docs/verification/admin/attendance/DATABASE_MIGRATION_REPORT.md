# Database Migration & Schema Evolution Report

All schema additions are strictly **additive and backwards-compatible**; existing documents hydrate cleanly without destructive migrations:
- **`sessions` (`Session.js`)**: Added optional foreign-key fields (`campus_id`, `department_id`, `programme_id`, `section_id`, `subject_id`, `subject_offering_id`, `academic_year_id`, `academic_term_id`, `created_by_email`, `created_by_role`, `archived_at`, `archived_by`, `session_type`), added `'archived'` to `status` enum, and added partial unique index `{ college_id: 1, occurrence_id: 1 }`.
- **`attendance` (`Attendance.js`)**: Added `source`, `is_voided`, `voided_at`, `voided_by`, `void_reason`, `finalised_at`, `finalised_by`, `version` (default `1`), academic context fields, and compound query indexes.
- **New Collections Created Safely by Mongoose Models**:
  - `attendance_drafts` (`AttendanceDraft.js`)
  - `attendance_anomalies` (`AttendanceAnomaly.js`)
  - `attendance_reconciliations` (`AttendanceReconciliation.js`)
  - `attendance_finalisation_locks` (`AttendanceFinalisationLock.js`)
- **`attendance_audit_logs` (`AttendanceAuditLog.js`)**: Extended `action` enum with `ATTENDANCE_BULK_MARKED`, `ATTENDANCE_VOIDED`, `ATTENDANCE_REOPENED`, `ATTENDANCE_IMPORTED`, `ATTENDANCE_RECONCILED`, `ANOMALY_RESOLVED`, `SESSION_ARCHIVED`.
