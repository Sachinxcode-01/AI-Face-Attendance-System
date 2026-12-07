# Bulk Operation & CSV Import/Export Report

## Supported Bulk Operations
1. **Bulk Session Sheet Marking (`POST /api/v1/admin/attendance-center/bulk`)**:
   - Processes up to `500` entries per batch.
   - Records `source: 'bulk'`, `verified_by: 'manual'`, assigns unique `receipt_id`, appends `edit_history`, marks linked `AttendanceDraft` as `published`, and reports structured `updated` vs `rejected` arrays.
2. **Dry-Run CSV Import (`POST /import/preview` & `POST /import/commit`)**:
   - Caps batches at `500` rows.
   - Validates student identity (`email`, `student_id`, `usn`), status normalization (`normalizeManualStatus`), session ownership, `evaluateAttendanceEligibility`, and finalised lock status prior to commit.
3. **Scoped Period Finalisation (`POST /finalise`)**:
   - Atomically locks matching `Session` docs (`status: 'finalised'`, `is_active: false`) and `Attendance` docs (`is_finalised: true`) across `session`, `section`, `subject`, `date_range`, `academic_term`, or `academic_year` using MongoDB multi-document transactions (with standalone rollback-safe fallback).
4. **CSV / Excel Export (`GET /records/export`)**:
   - Neutralizes spreadsheet formula injection (`csvCell` prefixing `'=`/`+`/`-`/`@`) and audits `ATTENDANCE_EXPORT`.
