# Automated Test Results

All Student Portal tests were re-executed after the final source code edits against live MongoDB (`mongodb://127.0.0.1:27017/smartface`).

## 1. Static Checks & Production Build
| Command | Result | Details |
|---|---|---|
| `npm run lint --workspace=backend/api` | **PASS** | `node scripts/syntax-check.js` passed for all **341** backend files |
| `npm run typecheck --workspace=portal` | **PASS** | `tsc --noEmit` exited `0` (zero errors) |
| `npm run build --workspace=portal` | **PASS** | `next build` succeeded (`74/74` pages statically/dynamically compiled) |
| Static XSS/eval scan | **PASS** | Zero matches for `dangerouslySetInnerHTML`, `eval(`, `new Function` in Student Portal files |

## 2. Student Portal Integration & Security Suites (Post-Final-Edit)
| Command | Result | Assertions |
|---|---|---|
| `node backend\api\tests\integration\run_student_portal_validation.js` | **PASS** | **10/10** assertions (Auth, empty-state dashboard, field locks, BOLA 403, QR expiry & concurrent anti-duplicate race protection, cancelled exclusion, simulation, leave overlap & withdrawal, dispute resolution recalc, notifications/ICS/reports/Nexa/password) |
| `node backend\api\tests\integration\run_student_workspace_validation.js` | **PASS** | **10/10** assertions (Unauth 401, cross-tenant calendar & announcements, 365d heatmap holiday classification, leave preview & draft lifecycle, dispute drafts/withdraw + BOLA, subjects/history/streaks/Digital ID tamper 400, guardian invite->redeem->revoke->403, reports & support ticket ownership, preference persistence & privilege lock, notification unread/archive/delete) |

## 3. Full Monorepo Regression Runner (`npm test --workspace=backend/api`)
Executed across all 14 unit scripts + 10 integration scripts:
- **Unit Tests:** **13/14 passed**. Pre-existing failure outside Student Portal: `tests/unit/test_colleges.js`.
- **Integration Tests:** **8/10 passed** (`run_validation.js`, `run_academic_validation.js`, `run_attendance_intel_validation.js`, `run_ai_validation.js`, `run_analytics_validation.js`, `run_notification_validation.js`, `run_student_portal_validation.js`, `run_student_workspace_validation.js`).
- **Two Pre-Existing Non-Student Failures Observed:**
  1. `tests/integration/run_calendar_validation.js`: failed creating teacher timetable slot (`"Institution assignment is required to schedule timetable slots."`).
  2. `tests/integration/run_teacher_portal_validation.js`: Checks 1–6 and 7a (leave approval after our `leave.js` route-order fix) passed; failed at line 436 (`409 !== 200`) when attempting teacher dispute approval on session `sid` that Check 6 had already finalised (`Underlying attendance record is finalised`).
