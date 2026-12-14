# Browser End-to-End Test Results

**Runner:** `node portal\tests\student-portal.e2e.mjs` (Playwright `1.66.0` Chromium headless against live Express API `:8000` with `/ws/notifications` WebSocket + Next.js production server `:3002`).  
**Machine-readable log:** `docs/verification/student/e2e_results.json`  
**Console Errors:** `0` · **Uncaught Page Errors:** `0`

## 1. Interactive Workflows Verified
| Workflow | Result | Evidence |
|---|---|---|
| Student Sign In (`POST /auth/login-password` via UI) | **PASS** | Redirected to `/student`, JWT + WebSocket authenticated |
| Global Search Command Palette (`Ctrl+K`) | **PASS** | Filtered destinations and dismissed cleanly on `Escape` |
| QR Check-In via Rotating Server Token | **PASS** | Persisted attendance record in MongoDB and rendered `Receipt: SF-QR-*` confirmation |
| Attendance Calculator Target Scenario | **PASS** | Clicked `85%` preset and received server simulation (`desktop_calculator.png`) |
| Leave Application Preview & Server Draft | **PASS** | Rendered affected classes and saved draft to MongoDB, redirecting to `/student/leave` |
| Digital Student ID Flip & Online Verify | **PASS** | Rendered QR back (`<img alt*="QR">`) and confirmed `Verified online` (`desktop_digital_id.png`) |
| Nexa AI Workspace Prompt | **PASS** | Submitted query on `/student/ai-chat` and received backend response |
| Sign Out & Session Closure | **PASS** | Signed out from `/student/security` and redirected to `/auth/login` |

## 2. All 25 Student Portal Routes Verified (`HTTP 200`, Non-Empty, Zero Runtime Errors)
`/student`, `/student/checkin`, `/student/attendance`, `/student/attendance/heatmap`, `/student/analytics`, `/student/calculator`, `/student/streaks`, `/student/corrections`, `/student/timetable`, `/student/subjects`, `/student/calendar`, `/student/academic-history`, `/student/leave`, `/student/leave/apply`, `/student/digital-id`, `/student/reports`, `/student/guardians`, `/student/notifications`, `/student/announcements`, `/student/support`, `/student/ai-chat`, `/student/profile`, `/student/security`, `/student/preferences`, `/student/onboarding` (plus `/student/settings` built cleanly in `next build`).

## 3. Captured Screenshots
- `docs/verification/student/screenshots/desktop_dashboard.png` (`1440x900`)
- `docs/verification/student/screenshots/desktop_calculator.png` (`1440x900`)
- `docs/verification/student/screenshots/desktop_digital_id.png` (`1440x900`)
- `docs/verification/student/screenshots/mobile_dashboard.png` (`390x844`)
- `docs/verification/student/screenshots/mobile_timetable.png` (`390x844`)
