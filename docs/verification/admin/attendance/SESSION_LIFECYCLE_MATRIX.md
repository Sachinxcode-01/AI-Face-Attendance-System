# Session Lifecycle Transition Matrix

Authoritative transition graph in `backend/api/src/services/teacherService.js` (`SESSION_TRANSITIONS`) and `backend/api/src/models/Session.js`:

| Current State | Allowed Next States |
|---|---|
| `scheduled` | `ready`, `active`, `cancelled`, `archived` |
| `ready` | `active`, `cancelled`, `archived` |
| `active` | `paused`, `closed`, `under_review`, `cancelled` |
| `paused` | `resumed`, `closed`, `cancelled` |
| `resumed` | `paused`, `closed`, `under_review`, `cancelled` |
| `closed` | `under_review`, `finalised`, `archived` |
| `under_review` | `finalised`, `closed` |
| `finalised` | `archived` (only `AttendanceFinalisationLock` reopening returns records to `under_review`) |
| `cancelled` | `archived` |
| `archived` | Terminal (no transitions) |

## Concurrency & Finalisation Guarantees
- State transitions use conditional atomic `findOneAndUpdate` against source status.
- Finalising a session locks associated `Attendance` records (`is_finalised: true`), writes an `AttendanceFinalisationLock`, and emits `DOMAIN_EVENTS.ATTENDANCE_FINALISED`.
- Verified in `test_teacher_lifecycle_qr.js` and `test_attendance_command_centre_enterprise.js`.
