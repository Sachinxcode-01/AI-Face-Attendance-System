# CROSS-PORTAL INTEGRATION & ATTENDANCE SYNC

| Connected Surface | Integration Point | Authoritative Behaviour |
| :--- | :--- | :--- |
| **Student Portal (`/api/v1/student/enrolment`, `/profile`, `/digital-id`)** | `api/v1/student/profile.routes.js`, `syncUserCurrentAcademicSnapshot` | Reflects active term, programme, department, section, roll number, registered subject offerings, active academic holds, completion status, and past term history without mutating prior records. |
| **Teacher Rosters & Sessions** | `services/teacherService.js` (`isStudentInSessionRoster`) | Verifies roster membership against active section, active enrolment, holds, and registered subjects; historical attendance sessions keep past rosters intact. |
| **Parent / Guardian Portal** | `services/studentAttendanceService.js`, domain events | Updates ward placement summaries while keeping strict `GuardianRelationship` checks (academic changes never grant automatic guardian access). |
| **Attendance Engine (`routes/attendance.js`)** | `modules/enrolment/enrolment.eligibility.js` (`evaluateAttendanceEligibility`) | QR (`/mark`), Face (`/mark-face`), Kiosk (`/kiosk`), and Manual (`/mark/batch` via `teacherService`) block attendance (`403`) on active attendance holds, withdrawn/completed/break enrolments, section mismatches, or unregistered subjects. |
| **Domain Event Bus & Cache (`eventBus.js`, `interconnection.service.js`)** | 21 `DOMAIN_EVENTS` | Publishes post-commit tenant-scoped events that invalidate user/tenant caches and notify target clients (including Web/Flutter WebSockets). |
| **Nexa AI Assistant (`modules/nexa/tools/academic.tools.js`)** | `get_student_enrolment_status` | Read-only tool returning authoritative enrolment, subjects, holds, and progression history; Nexa cannot mutate enrolments or grant graduations. |
