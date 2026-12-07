# Cross-Portal & Engine Synchronisation

- **Admin Portal (`/admin/attendance`)**: Directly connected to `/management/attendance-center/*`, `/ws/live-logs`, and `/management/*` policy/leave/dispute APIs.
- **Faculty & Teacher Portal**: Lifecycle transitions (`scheduled`..`archived`) in `backend/api/src/services/teacherService.js` share `SESSION_TRANSITIONS`; admin overrides/interventions emit `notificationService.sendPersonalMessage` to `session.teacher_id`.
- **Student & Parent Portals**: Manual/bulk/reconciliation/void changes invalidate analytics cache (`cache.invalidateAnalyticsForUser`) and dispatch real-time personal alerts + guardian alerts (`notifyAuthorizedGuardians`) respecting consent & authorization.
- **Nexa AI Tool Registry (`backend/api/src/modules/nexa/tools/attendance.tools.js`)**: Added read-only `get_institutional_attendance_snapshot` restricted to `['admin', 'super_admin', 'principal', 'hod', 'management']`, verified to return institutional KPIs for admin and deny (`denied: true`) for students.
- **Academic & Timetable Integrations**: Uses `evaluateAttendanceEligibility` (`AcademicEnrolment`, `AcademicHold`, `SubjectRegistration`, `Section`), `evaluateFacultySessionAuthority`, and `ScheduledOccurrence` duplicate session prevention.
