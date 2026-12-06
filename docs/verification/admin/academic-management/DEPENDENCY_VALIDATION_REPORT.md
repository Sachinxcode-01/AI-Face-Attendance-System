# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — DEPENDENCY VALIDATION REPORT

Implemented in `backend/api/src/modules/academics/academics.dependencies.js` (`inspectAcademicDependencies`) and invoked before `archive`, `deactivate`, `close`, and `delete` operations to prevent time-of-check/time-of-use (TOCTOU) unsafe mutations.

## 1. Verified Blocking Matrix

| Entity | Queried Collections | Blocked Operation & HTTP Status | Observed Verification |
| :--- | :--- | :--- | :--- |
| `campus` | `Department`, `Classroom`, `User` (students/faculty), `CampusDevice`, `Session` | `archive`/`delete` -> `409` when active dependencies exist | `test_academic_management_enterprise.js`: Archiving campus with active dept/room returned `409` |
| `department` | `Course`, `Subject`, `User` (students/faculty), `Session` (`is_active: true`) | `archive`/`delete` -> `409` when referenced | `test_admin_portal.js` (`409`), `adminOperations.js` |
| `programme` (`course`) | `Subject`, `Section`, `User`, `Curriculum`, `SubjectOffering`, `AcademicCohort`, `Session` | `delete` -> `409` when children exist | Enforced in `inspectAcademicDependencies` |
| `curriculum` | `AcademicCohort`, `SubjectOffering`, `status === 'published'` | `PATCH` / `delete` -> `409` once published | `test_academic_management_enterprise.js`: Tamper on published curriculum rejected `409` |
| `subject` | `Timetable`, `Session`, `Attendance` | `delete` -> `409` when linked | Preserves historical attendance records |
| `subject_offering` | `Session` (`subject_offering_id`), `Timetable` | `delete` -> `409` unless draft & unused | Preserves attendance ledger references |
| `classroom` | `Section`, `Timetable`, `Session` (`is_active: true`) | `delete` -> `409`; `maintenance` -> blocks `POST /academic/timetable` (`409`) | `test_academic_management_enterprise.js`: Maintenance facility rejected new timetable slot `409` |
| `academic_term` | `Session` (`is_active`), `Leave` (`Pending`/`Clarification`), `AttendanceDispute` (`Pending`/`Escalated`), `SubjectOffering`, `Section` | `close` -> `409` while open sessions/leaves/disputes exist; `delete` -> `409` if linked | `test_academic_management_enterprise.js`: Term closure blocked `409` while open session existed |
| `cohort` / `section` / `academic_year` | Child `Section` / `Timetable` / `Session` / `User` | `delete` -> `409` | Safe archival supported |
