# ATTENDANCE SESSION & FORECASTING INTEGRATION

**Wired Paths:** [sessions.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/routes/sessions.js), [Session.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/models/Session.js), and [studentAttendanceService.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/services/studentAttendanceService.js).

---

## 1. Attendance Session Startup Binding (`POST /api/sessions/start`)

1. Evaluates `evaluateFacultySessionAuthority` first (`403` for coordinator-only, revoked, or cancelled substitute users).
2. When `occurrence_id` is supplied:
   - Verifies referenced `ScheduledOccurrence` exists (`404` otherwise).
   - Blocks session initiation on `'cancelled'` or `'holiday_skipped'` occurrences (`409 Conflict`).
   - Prevents duplicate session creation for the same non-makeup occurrence when an active or non-cancelled `Session` is already linked (`409 Conflict`), while allowing explicit `is_makeup` sessions.
   - Persists `timetable_version_id`, `occurrence_id`, `is_makeup`, and `original_cancelled_occurrence_id` on `Session` and writes `linked_session_id` back to `ScheduledOccurrence`.
3. **Zero Fabricated Absences:** Scheduled occurrences never auto-create `Session` or `Absent` attendance rows unless an authorized teacher starts and conducts attendance.
4. **Forecasting & Student Portal Alignment:** `studentAttendanceService.js` skips `is_cancelled` slots and `Holiday` dates when computing `countRemainingScheduledClasses` and excludes non-published drafts across institutions.
5. **Facial Recognition Isolation:** Zero files under `backend/ai/` were modified.
