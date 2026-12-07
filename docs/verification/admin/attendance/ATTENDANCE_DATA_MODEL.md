# Attendance Data Model

## Modified Core Models
- **`Session` (`sessions`)**:
  - `status` enum extended to 10 states: `scheduled`, `ready`, `active`, `paused`, `resumed`, `closed`, `cancelled`, `under_review`, `finalised`, `archived`.
  - Indexes: `{ teacher_id: 1, subject: 1 }` (`partialFilterExpression: { is_active: true }`), `{ college_id: 1, occurrence_id: 1 }` (`partialFilterExpression: { occurrence_id: { $type: 'objectId' }, status: { $in: [...] } }`).
- **`Attendance` (`attendance`)**:
  - Added fields: `campus_id`, `department`, `department_id`, `programme_id`, `section`, `section_id`, `subject_id`, `subject_offering_id`, `faculty_email`, `academic_year`, `academic_year_id`, `academic_term_id`, `source`, `finalised_at`, `finalised_by`, `is_voided`, `voided_at`, `voided_by`, `void_reason`, `version`.
  - Unique partial/compound key: `{ student_email: 1, session_id: 1 }`.

## Additive Governance Models
1. **`AttendanceDraft` (`attendance_drafts`)**: Pending manual/bulk session sheets (`draft` -> `published` / `discarded`).
2. **`AttendanceAnomaly` (`attendance_anomalies`)**: Deduplicated per `{ college_id, fingerprint }` for `unclosed_session`, `zero_attendance_session`, `unrecorded_eligible_students`, `rapid_duplicate_attempts`, `low_confidence_burst`, `orphan_record`, `conflict_mismatch`.
3. **`AttendanceReconciliation` (`attendance_reconciliations`)**: Tracks source discrepancies and `unrecorded_eligible` gaps through `pending` -> `in_review` -> `reconciled` / `rejected` with full `audit_trail`.
4. **`AttendanceFinalisationLock` (`attendance_finalisation_locks`)**: Authoritative lock records for `session`, `section`, `subject`, `date_range`, `academic_term`, `academic_year` with immutable `unlock_history`.
