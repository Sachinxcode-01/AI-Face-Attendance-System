# SMARTFACE — CROSS-ROLE REAL-TIME & DATABASE SYNCHRONISATION MAP

Initialized in `backend/api/src/server.js` via `initAdminInterconnectionListeners()` (`backend/api/src/modules/admin/interconnection.service.js`) on `events/eventBus.js`.

## 1. Domain Event Propagation Table

| Admin Action | Domain Event Published | Downstream Backend Effect | Affected Portals (Student / Teacher / Parent / Mobile) |
| :--- | :--- | :--- | :--- |
| User / Student Updated, Archived, Restored, Bulk Assigned | User lifecycle DB mutation + `emitAdminDomainEvent` | Invalidates `cache` analytics (`t:*` + user keys), logs `SystemAuditLog` | Student/Teacher/Parent logins and dashboards immediately reflect new status/assignments |
| Student Section / Semester Transferred (`POST /users/:id/transfer`) | `student.transferred` | Preserves historical `Attendance` docs, invalidates analytics caches, notifies student & active parents | Student sees updated section & timetable; historic semester attendance remains intact |
| Teacher Subject/Section Assigned (`POST /teachers/:id/assign`) | `teacher.assignment_changed` | Updates `assigned_subjects`/`assigned_sections`, clears cache, notifies teacher | Teacher portal roster/create-session reflects new assignments |
| Timetable Created / Published / Cancelled (`routes/academic.js`, `academics.admin.routes.js`) | `TIMETABLE_UPDATED` (`DOMAIN_EVENTS`) | Invalidates timetable caches, calls `notificationService.sendPersonalMessage` to affected students/teacher | Students & Teachers receive updated schedule immediately; double-booking returns `409` |
| Attendance Record Corrected (`POST /attendance/:id/correct`) | `ATTENDANCE_CORRECTED` (`DOMAIN_EVENTS`) | Writes `AttendanceAuditLog` (`previous_status`, `reason`), invalidates analytics caches, broadcasts live log | Student percentage, Teacher roster, and Parent dashboard recalculate cleanly |
| Attendance Session Finalised / Cancelled (`POST /sessions/:id/finalise`, `cancel`) | `SESSION_CLOSED` (`DOMAIN_EVENTS`) | Locks session against QR/manual modifications & silent reopen, clears caches, notifies teacher | Teacher session closes cleanly; Student QR check-in sees finalized state |
| Parent Guardian Unlinked (`DELETE /parents/unlink`) or Revoked | `GUARDIAN_REVOKED` (`DOMAIN_EVENTS`) | Updates `GuardianRelationship` status, clears caches, sends socket/notification notice | Parent immediately loses access (`403` confirmed on `/parent/child/dashboard/:email` in `test_admin_enterprise_full.js`) |
| Device Approved / Revoked / Status Changed | `DEVICE_STATUS_CHANGED` (`DOMAIN_EVENTS`) | Broadcasts live status update to connected dashboards & invalidates device connectivity telemetry | Classroom kiosk/camera credentials immediately become invalid on revocation |
| Role / Permission Changed (`POST /users/:id/permissions`) | `permission.changed` | Optionally deletes active `UserSession` tokens in MongoDB, notifies target user | Target user's privileged sessions revoke cleanly; subsequent tokens carry authoritative permissions |
