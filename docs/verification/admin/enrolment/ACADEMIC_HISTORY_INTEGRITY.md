# ACADEMIC HISTORY & DATA INTEGRITY SAFEGUARDS

- **Immutable Past Terms & Transfers:** Past enrolments retain original `department_id`, `programme_id`, `curriculum_id`, `semester_number`, `section_id`, and `roll_number`. Historical `Attendance`, `Session`, `Leave`, and `AttendanceDispute` records are never rewritten during transfers, roll allocations, withdrawals, or promotions.
- **Deletion Protection:** `DELETE /enrolments/:id` rejects anything beyond clean `draft`/`pending_approval` records without active subject registrations or attendance (`409 Conflict`), directing administrators to archive instead.
- **No Unverified Graduation:** `POST /completion/confirm` requires non-empty `verification_evidence` and explicit `confirm_graduation: true` when setting `graduation_recorded: true`.
- **CSV Formula Neutralization:** All CSV exports (`admissions/export`, `enrolments/export`, `identifiers/export`, `completion/export`) prefix cells matching `/^[=+\-@\t\r]/` with `'`.
- **Validation Centre:** `GET /validation` performs non-destructive detection of duplicate active enrolments, active students missing an `AcademicEnrolment`, and active enrolments missing section/roll assignments.
