# SMARTFACE USER MANAGEMENT CENTRE — RESOURCE DEPENDENCY MAP

Implemented in `backend/api/src/modules/users/user.dependencies.js` (`inspectUserDependencies`) and `backend/api/src/modules/admin/dependency.service.js`, exposed via `GET /api/v1/admin/users/:id/dependencies` (and `/management/users/:id/dependencies`), and rendered in `DependencyModal.tsx`.

## 1. Inspected User Dependencies Before Archival or Deletion

| Dependency Check | Authoritative Model Queried | Effect on `Archive` | Effect on `Permanent Delete` |
| :--- | :--- | :--- | :--- |
| Institutional Memberships | `User.institutions` (other colleges) | Isolated per tenant (`applyMembershipTransition`) | Blocked (`409 Conflict`) if user holds any external institutional membership (`other_institution_memberships > 0`) |
| Historical Attendance | `Attendance` (`student_email`) | Preserved intact | Blocked (`409 Conflict`) |
| Teaching & Active Sessions | `Session` (`teacher_id`, `is_active`) | Blocked (`409`) only if `active_sessions > 0` | Blocked (`409 Conflict`) when `teaching_sessions > 0` |
| Leave Requests | `Leave` (`user_id`) | Preserved intact | Blocked (`409 Conflict`) |
| Attendance Disputes | `AttendanceDispute` (`student_email`) | Preserved intact | Blocked (`409 Conflict`) |
| Guardian Relationships | `GuardianRelationship` (`status: 'active'`) | Preserved / reviewed independently | Blocked (`409 Conflict`) when `guardian_links > 0` |
| Biometric Profiles | `BiometricProfile` (`user_email`) | Reported in summary | Reported in summary (`safeToDelete` remains gated by historical & membership links; biometric purge runs via `DELETE /users/:id/biometrics`) |
| Active Login Sessions | `UserSession` (`userId`, `college_id`) | Revoked for caller's institution only | Deleted for caller's institution upon approved permanent deletion |
| Reports & Audit Logs | `ReportJob`, `SystemAuditLog` | Never deleted | Never deleted (`SystemAuditLog` remains append-only immutable compliance evidence) |
