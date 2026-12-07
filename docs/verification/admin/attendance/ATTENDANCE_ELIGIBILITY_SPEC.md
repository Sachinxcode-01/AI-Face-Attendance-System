# Attendance Eligibility Specification

## Authoritative Verification Chain
Invoked for every manual/bulk marking row, eligible roster computation, and CSV import via:
- `backend/api/src/modules/enrolment/enrolment.eligibility.js` (`evaluateAttendanceEligibility`)
- `backend/api/src/modules/attendance/adminCommandCentre.helpers.js` (`resolveEligibleStudentsForSession`)

## Enforced Rules
1. **Account Lifecycle**: Non-active student accounts (`suspended`, `archived`, `withdrawn`) are marked ineligible (`403`).
2. **Academic Holds**: Any active `AcademicHold` with `'attendance'` in `blocked_operations` blocks attendance eligibility until resolved or explicitly overridden by an administrator with an audit justification.
3. **Academic Enrolment**: When authoritative `AcademicEnrolment` documents exist, the student must hold an `active` enrolment within valid date bounds.
4. **Section & Subject Offering Scope**: Students must belong to the session's `Section` and hold an active `SubjectRegistration` matching `session.subject` / `session.subject_code`.
5. **Legacy Compatibility**: Pre-enrolment user fixtures without `AcademicEnrolment` rows fall back strictly to same-institution `User.section` / `User.semester` matching.
