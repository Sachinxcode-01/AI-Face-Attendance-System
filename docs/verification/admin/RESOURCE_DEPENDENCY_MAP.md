# SMARTFACE ADMIN PORTAL — RESOURCE DEPENDENCY & SAFE LIFECYCLE MAP

Authoritative Implementation: `backend/api/src/modules/admin/dependency.service.js` (`evaluateDependencies`) exposed via `GET /management/dependencies/:type/:id` and consumed by `portal/src/features/admin/shared/DependencyModal.tsx`.

## 1. Pre-Delete Dependency Graph

| Resource Type (`:type`) | Collections Checked Before Delete / Archive | Blocking Criteria for Hard Delete (`409 Conflict`) | Recommended Safe Alternative |
| :--- | :--- | :--- | :--- |
| `user` (`student`, `teacher`, `parent`) | `Attendance`, `Session` (conducted & active), `Leave`, `AttendanceDispute`, `GuardianRelationship`, `Timetable` | `historicalRecords > 0` (`attendance + sessions + leaves + disputes`) OR `guardianLinksCount > 0` | `POST /management/users/:id/archive` (blocked only if `active_sessions > 0`) |
| `department` | `Course`, `Subject`, `User` (students & faculty), `Session` (`is_active: true`) | Any active `Course`, `Subject`, student, or faculty member (`courses + subjects + students + faculty > 0`) blocks hard delete; `active_sessions > 0` (as well as active courses, students, or faculty) blocks archival even with 0 deleted-blocking items (`safeToArchive`) | Reassign courses/users first and close active sessions, then `POST /management/departments/:id/archive` |
| `course` | `Subject`, `Section`, `User`, `Session` (`is_active: true`) | Associated subjects, sections, students, or active sessions | Archive via `POST /management/courses/:id/archive` |
| `subject` | `Timetable`, `Session`, `Attendance` | Conducted sessions, attendance history, or scheduled timetable slots | Archive via `POST /management/subjects/:id/archive` |
| `section` | `User` (enrolled students), `Timetable`, `Session` (`is_active: true`) | Active enrolled students, timetable slots, or active sessions | Transfer students first, then `POST /management/sections/:id/archive` |
| `academic_year` | `Section`, `Attendance`, `Session` | Any linked academic sections, sessions, or attendance history | Close (`POST /academic-years/:id/close`) or archive (`POST /academic-years/:id/archive`) |

---

## 2. Additional Lifecycle Integrity Rules

- **Published Announcements (`DELETE /management/announcements/:id`)**: Blocked with `409 Conflict` once status transitions to `published` (`test_admin_enterprise_full.js`); Admins must archive (`POST /management/announcements/:id/archive`) instead.
- **Finalised Attendance Sessions (`PATCH /management/sessions/:id/status`)**: Cannot be silently reopened once marked `finalised` (`409 Conflict` confirmed in `test_admin_enterprise_full.js`).
- **Student Transfers (`POST /management/users/:id/transfer`)**: Updates student's current `department`/`section`/`semester` while preserving existing `Attendance.semester` & `Attendance` ledger history untouched (`test_admin_enterprise_full.js`).
- **SystemAuditLog**: No deletion or purge endpoint exists for Admins; audit logs remain append-only.
