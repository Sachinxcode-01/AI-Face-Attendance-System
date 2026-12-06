# CROSS-PORTAL & NEXA INTEGRATION REPORT

---

## 1. Real-Time Enforcement & Sync Hooks

| Connected Module | Source File | Behaviour Wired |
| :--- | :--- | :--- |
| **Teacher Attendance Session Startup** | [sessions.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/routes/sessions.js#L71-L78) | `POST /api/sessions/start` invokes `evaluateFacultySessionAuthority({ teacherUser, subject, section })`. Allows `admin`/`super_admin`/`principal`, active unexpired non-coordinator `FacultyTeachingAssignment` holders, and approved same-day `FacultySubstitution` holders; denies coordinator-only, revoked, or cancelled substitute accounts (`403`). Keeps graceful fallback only when a legacy teacher fixture has zero assignment/substitution records. |
| **Academic Timetable Scheduling** | [academic.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/routes/academic.js#L391-L410) | `POST /api/academic/timetable` checks active tenant teacher ownership (`403` cross-tenant), `FacultyAvailability.working_days`, and `FacultyAvailability.unavailable_slots` overlap (`409 Conflict`) alongside facility & slot conflict checks. |
| **User Profile, Section & Offering Snapshots** | [faculty.helpers.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/faculty/faculty.helpers.js#L105-L141) & [faculty.assignments.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/faculty/faculty.assignments.js#L374-L382) | Activating, revoking, replacing, transferring, or restoring updates `User.department`, `User.assigned_subjects`, `User.assigned_sections`, `Department.hod_email`, `SubjectOffering.teacher_email`, and `Section.coordinator_email`. |
| **Domain Event Bus & Admin Notification Sync** | [eventBus.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/events/eventBus.js#L70-L87) & [interconnection.service.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/admin/interconnection.service.js) | Added 18 `FACULTY_*` domain events routed to `notificationService.sendPersonalAlert` and `broadcastLiveLogs`. |
| **Nexa AI Read-Only Assistant** | [academic.tools.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/nexa/tools/academic.tools.js#L200-L243) | Registered read-only `get_faculty_workload_summary` tool for `['teacher', 'hod', 'principal', 'management', 'admin']` with strict same-tenant enforcement and teacher self-scope restriction. |
| **Facial Recognition Engine (`backend/ai/`)** | — | Zero modifications per Strict UI/UX & Engine Isolation lock. |
