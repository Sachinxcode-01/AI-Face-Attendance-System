# Anomaly Detection & Reconciliation Workflow

## Anomaly Detection (`POST /anomalies/scan`)
Detects and deduplicates per `{ college_id, fingerprint }` in `AttendanceAnomaly`:
- `unclosed_session`: Active sessions exceeding `expires_at` by >15 minutes.
- `zero_attendance_session`: Closed/finalised sessions with zero non-voided records.
- `unrecorded_eligible_students`: Closed/under-review sessions missing >=30% of eligible cohort.
- `rapid_duplicate_attempts`: Sessions with `telemetry.duplicate_attempts >= 3`.
- `low_confidence_burst`: Facial scans `< 0.72` confidence within last 14 days.

## Reconciliation Queue (`POST /reconciliation/scan` & `/reconciliation/:id/resolve`)
- Flags eligible students unrecorded on closed/under-review sessions into `AttendanceReconciliation` (`pending`).
- Resolution atomically updates/upserts `Attendance` (`source: 'correction'`), appends `reconciliation.audit_trail`, emits `DOMAIN_EVENTS.ATTENDANCE_RECONCILED`, and records `AttendanceAuditLog` while enforcing finalised locks.
