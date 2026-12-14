# Student Portal Control Inventory

Every interactive control across the 25 Student Portal routes traces to a real Next.js destination or backend API service.

| Feature | Key Controls | Destination / API Endpoint | Service / Model | Required Auth / Role | Verification |
|---|---|---|---|---|---|
| Global Command Palette | `Ctrl+K`, search input, item select, `Esc` | Navigates all 25 `/student/*` routes | Client nav index + router | Student shell | Playwright E2E `PASS` |
| Dashboard | Sync, Mark Attendance, Open Scanner, KPI cards, Quick Actions, Ask Nexa | `GET /attendance/dashboard`, `GET /api/v1/student/announcements`, `sf:open-nexa` | `studentAttendanceService` | Student (`authenticate`, `student`) | Playwright E2E `PASS` |
| Onboarding | Stepper, Send OTP, Verify Email, Prefs checkboxes, Save Setup | `GET /api/v1/student/enrolment`, `POST /auth/send-verification`, `POST /auth/verify-email`, `POST /auth/update-profile` | `User`, `AcademicEnrolment`, `OtpToken` | Student | E2E render + API verified |
| Mark Attendance | Session selector, Mode tabs (`QR`/`Face`), Camera select, Torch, Token submit | `GET /sessions/active`, `POST /attendance/mark-qr`, `POST /attendance/face-verify` | `attendance.js`, `attendanceQr.js` | Student + Session eligibility | Playwright E2E `PASS` |
| Attendance History | View tabs (`List`/`Date`/`Subject`/`Monthly`), Search, Filter, Reset, Dispute btn | `GET /attendance/student/:email`, `POST /attendance/disputes` | `studentAttendanceService` | Student (`self`) | Integration + E2E `PASS` |
| Heatmap | `30d`/`60d`/`90d`/`365d` selector, Interactive day square click | `GET /attendance/heatmap?days=` | `Attendance`, `Holiday`, `Leave` | Student | Integration + E2E `PASS` |
| Analytics | Target chips (`75%`/`80%`/`85%`), Subject filter, Open Planner link | `GET /attendance/analytics/:email` | `studentAttendanceService`, `attendanceCalculator` | Student | Integration + E2E `PASS` |
| Calculator | Scope select, Target slider & presets, `+`/`-` counters, Reset, Ask Nexa | `POST /attendance/forecast/simulate` | `attendanceCalculator.simulateScenario` | Student | Playwright E2E `PASS` |
| Streaks | Milestone cards, Recent date links -> History | `GET /api/v1/student/streaks` | `workspace.routes.js` (`Attendance`, `Holiday`, `Leave`) | Student | Integration + E2E `PASS` |
| Corrections | New Request modal, Evidence upload, Save Draft, Submit, Timeline modal, Withdraw | `POST/PATCH /attendance/disputes*` | `AttendanceDispute` | Student (`owner`) | Integration `PASS` |
| Timetable | `Day`/`Week`/`7-Day`/`Monthly` views, Date picker, Subject filter, Details modal, `.ICS` export | `GET /academic/timetable/summary`, `GET /academic/timetable/ics` | `Timetable`, `Holiday` | Student (published & tenant-scoped) | Integration + E2E `PASS` |
| Subjects | Filter chips (`All`/`Below`/`On Track`), Details modal, Plan, Export CSV, Ask Nexa | `GET /api/v1/student/subjects`, `POST /api/v1/student/reports/jobs` | `SubjectRegistration`, `SubjectOffering` | Student | Integration + E2E `PASS` |
| Calendar | Month prev/next, Category filter, Event details modal, `.ICS` export | `GET /academic/calendar` | `Holiday`, `AcademicCalendarEvent`, `AcademicTerm` | Student | Integration + E2E `PASS` |
| Academic History | Semester selector, Download Authorised Record | `GET /api/v1/student/academic-history` | `AcademicEnrolment`, `SectionAssignment`, `AcademicProgression` | Student | Integration + E2E `PASS` |
| Leave Apply | Type chips, Dates, Session Preview, Attach PDF/Img, Save Draft, Submit | `GET /leave/preview-sessions`, `POST /leave/apply`, `PATCH /leave/:id`, `POST /leave/upload-document` | `Leave` | Student | Integration + E2E `PASS` |
| Leave List | Status counters, Timeline modal, Edit Draft link, Withdraw btn, View Attachment | `GET /leave/student/:email`, `PATCH /leave/:id/withdraw` | `Leave` | Student (`owner`) | Integration + E2E `PASS` |
| Digital ID | Flip Front/Back, Full Screen, Print, Refresh Code, Verify Online, Save QR PNG | `GET /api/v1/student/digital-id`, `GET /api/v1/student/digital-id/verify` | HMAC-SHA256 signed token | Student (`owner`) | Integration + E2E `PASS` |
| Reports | Report type, Format (`CSV`/`Excel`/`HTML`/`JSON`), Filter, Generate, Download, Delete | `GET/POST/DELETE /api/v1/student/reports/jobs*` | `ReportJob`, `studentAttendanceService` | Student (`requested_by`) | Integration + E2E `PASS` |
| Guardians | Invite form, Copy code, Approve/Reject, Granular permission checkboxes, Revoke | `GET/POST /api/v1/student/guardians*` | `guardianService`, `GuardianRelationship` | Student (`owner`) | Integration + E2E `PASS` |
| Notifications | Unread filter, Category chips, Deep link, Mark read/unread, Archive, Delete | `GET/PATCH/DELETE /notifications*` | `Notification` | User (`user_id`) | Integration + E2E `PASS` |
| Announcements | Search, Category filter, Bookmark toggle, Read Notice modal | `GET /api/v1/student/announcements` | `Announcement`, `Notification` | Student (`published` & audience-matched) | Integration + E2E `PASS` |
| Support | FAQ search, Category filter, Create ticket + Upload, Thread modal, Reply, Close | `/api/v1/student/support/*` | `SupportTicket` | Student (`student_email`) | Integration + E2E `PASS` |
| Nexa AI | Prompt chips, Language selector, New Chat, Rename/Delete Conv, Stream/Stop/Copy/Retry/Feedback | `POST /ai/chat/stream`, `GET/PATCH/DELETE /ai/conversations*`, `POST /ai/feedback` | `modules/nexa/orchestrator` | Authenticated User (`student` tools) | Unit + E2E `PASS` |
| Profile | Photo upload, Full name/Phone/Language inputs, Cancel, Save, Biometric delete, Privacy export | `POST /auth/update-profile`, `POST /auth/upload-avatar`, `GET /auth/privacy/export` | `User`, `BiometricProfile` | Student (`self`) | Integration + E2E `PASS` |
| Security & Devices | Password change, OAuth link card, Revoke device, Sign out others, Sign out | `POST /auth/change-password`, `GET/DELETE /sessions/devices*`, `GET /api/v1/student/security-activity` | `AuthService`, `AttendanceAuditLog` | Authenticated User (`self`) | Integration + E2E `PASS` |
| Preferences | Reduced motion toggle, Density toggle, Language, Timetable/Report defaults, Notif toggles | `POST /auth/update-profile`, `POST /auth/update-notification-preferences` | `User` | Student (`self`) | Integration + E2E `PASS` |
