# Student Backend Architecture Report

## 1. Single Authoritative Student Domain Architecture
The Student Portal delegates to the existing modular Express backend (`backend/api/src/`) with zero competing databases or duplicated attendance rules:
- **Authoritative Attendance Summary & History:** `backend/api/src/services/studentAttendanceService.js`
- **Deterministic Calculation & Forecast Engine:** `backend/api/src/modules/attendance/attendance.calculator.js` (`tallyRecords`, `calculateTargetMetrics`, `simulateScenario`, `estimateRecoveryDate`)
- **Guardian Consent Engine:** `backend/api/src/services/guardianService.js` (invitation redemption, relationship approval/revocation, cache invalidation)
- **Notification & Real-time Gateway:** `notificationService.js` + `infrastructure/websocket/websocket.server.js` (`/ws/notifications`)
- **Nexa Orchestration:** `backend/api/src/modules/nexa/orchestration/orchestrator.js` using student-scoped read-only tools (`attendance.tools.js`, `academic.tools.js`).

## 2. Database Schema Updates
No destructive migrations were introduced; additive fields and one new collection were added with backward compatibility:
- `backend/api/src/models/User.js`: added `workspace_preferences` (`reduced_motion`, `default_academic_view`, `timetable_view`, `preferred_report_format`, `compact_density`).
- `backend/api/src/models/AttendanceDispute.js`: added `'Draft'` and `'Withdrawn'` to `status` enum.
- `backend/api/src/models/Notification.js`: added `archived` (`Boolean`, indexed) and `archived_at` (`Date`).
- `backend/api/src/models/SupportTicket.js`: new student support ticket model (`student_email`, `college_id`, `category`, `subject`, `description`, `attachment_url`, `status`, `messages`, `closed_at`).
