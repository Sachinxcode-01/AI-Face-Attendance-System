# Historical Record Integrity & Soft-Voiding

## Guarantees Implemented
1. **No Hard Deletion of Attendance History**: Administrative voiding (`POST /records/:id/void`) sets `is_voided: true`, `voided_at`, `voided_by`, `void_reason`, `status: 'Voided'`, preserving the original timestamp, `previous_status`, and immutable `edit_history`.
2. **Append-Only Audit Trail**: Every correction, bulk commit, override, void, finalisation, and reopening appends to `Attendance.edit_history`, `AttendanceAuditLog`, and `SystemAuditLog`.
3. **Finalised Lock Protection**: Locked records (`is_finalised: true`) and finalised locks (`AttendanceFinalisationLock`) block unconfirmed mutations with `HTTP 409`. Reopening requires `ATTENDANCE_REOPEN_FINALISED` (`admin`, `principal`, `super_admin`), minimum 10-character reason, and writes immutable `unlock_history`.
4. **Academic Year & Term Preservation**: Historical queries (`GET /historical`) group by `academic_year` and `semester`, preserving records independently of student promotion or term rollover.
