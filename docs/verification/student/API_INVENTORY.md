# Student Portal API Inventory

All routes derive identity from JWT (`authenticate`), enforce institutional membership & tenant scoping, and reject cross-student or unauthenticated access.

## 1. Student Role v1 Surface (`/api/v1/student/*`)
Mounted in `backend/api/src/api/v1/student/index.js` with `router.use(authenticate, requireRole(['student']))`.

| Method & Endpoint | Source Module | Purpose |
|---|---|---|
| `GET /api/v1/student/dashboard` | `dashboard.routes.js` | Student attendance summary, timetable, counts, policy |
| `GET /api/v1/student/attendance` | `attendance.routes.js` | Paginated history filterable by date/subject/status |
| `GET /api/v1/student/profile` | `profile.routes.js` | Authenticated student identity + `mfa_enabled` |
| `GET /api/v1/student/digital-id` | `profile.routes.js` | Institutional ID card payload + short-lived HMAC-SHA256 `verification_token` |
| `GET /api/v1/student/digital-id/verify` | `workspace.routes.js` | Online verification of opaque Digital ID token |
| `GET /api/v1/student/enrolment` | `profile.routes.js` | Active enrolment, registered subjects, holds |
| `GET /api/v1/student/subjects` | `workspace.routes.js` | Registered subjects, offering threshold, faculty, timetable slots, recovery |
| `GET /api/v1/student/academic-history` | `workspace.routes.js` | Semester history, section assignments, progressions, completion |
| `GET /api/v1/student/streaks` | `workspace.routes.js` | Attendance streak metrics, milestones, fair streak rules |
| `GET /api/v1/student/announcements` | `workspace.routes.js` | Tenant- and audience-scoped published announcements |
| `GET/POST /api/v1/student/guardians*` | `workspace.routes.js` | List, invite (`guardianService`), approve, reject, permissions, revoke |
| `GET/POST/DELETE /api/v1/student/reports/jobs*` | `workspace.routes.js` | Generate, list, download (`CSV`/`XLS`/`HTML`/`JSON`), delete own `ReportJob` |
| `GET/POST/PATCH /api/v1/student/support/*` | `workspace.routes.js` | Help articles, support ticket creation, magic-byte attachments, messages, close |
| `GET /api/v1/student/security-activity` | `workspace.routes.js` | Student-scoped recent `AttendanceAuditLog` entries |
| `GET /api/v1/student/leave` & `/summary` | `leave.routes.js` | Fixed `user_id` lookup for student leave summary |
| `POST /api/v1/student/checkin/*` | `index.js -> attendance.js` | Subpath forwarding to check-in routes |
| `GET /api/v1/student/timetable/*` | `index.js -> academic.js` | Subpath forwarding to timetable endpoints |

## 2. Core Compatibility Endpoints Used by Student Portal

| Method & Endpoint | Source File | Security & Functional Enhancement |
|---|---|---|
| `GET /attendance/heatmap?days=365` | `attendance.js` | Tenant-scoped `Holiday`, approved `Leave`, non-teaching classification |
| `POST /attendance/forecast/simulate` | `attendance.js` | Delegates to deterministic `attendanceCalculator.simulateScenario` |
| `POST/PATCH /attendance/disputes*` | `attendance.js` | Added draft lifecycle (`Draft`), edit/submit, withdraw (`Withdrawn`), magic-byte evidence upload |
| `GET /academic/calendar` | `academic.js` | Fixed `Holiday.find` tenant leak; merged published `AcademicCalendarEvent` & `AcademicTerm` |
| `GET /leave/preview-sessions`, `POST /leave/apply`, `PATCH /leave/:id` | `leave.js` | Added session impact preview, `save_as_draft`, edit/submit drafts; fixed Express route ordering before `PATCH /action` |
| `GET/PATCH/DELETE /notifications*` | `notifications.js` | Default exclusion of archived notices; added `/unread`, `/archive`, `DELETE /:id` |
| `POST /auth/update-profile` | `auth.js` | Whitelisted `workspace_preferences` & `setup_completed`; blocks role/department/college tampering |
| `POST /ai/chat/stream`, `PATCH /ai/conversations/:id` | `ai.js` | SSE streamed Nexa responses & conversation title management |
