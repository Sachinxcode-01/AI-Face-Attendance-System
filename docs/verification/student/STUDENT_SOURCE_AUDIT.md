# SmartFace Student Portal — Source Audit & Remediation Report

**Audit Date:** 2026-12-14  
**Scope:** `portal/src/app/student/`, `portal/src/features/student/`, `portal/src/components/layout/student/`, `backend/api/src/api/v1/student/`, and authoritative student-facing endpoints in `backend/api/src/routes/`.  
**Unchanged Scope Boundaries:** Admin, Teacher, Parent, and Super Admin portal layouts/UIs and facial recognition algorithms/models/thresholds were preserved untouched.

---

## 1. Confirmed Original Defects Identified & Fixed

1. **Leave Summary Field Mismatch (`/api/v1/student/leave` & `/summary`)**
   - **Original Defect:** `backend/api/src/api/v1/student/leave.routes.js` queried `Leave.find({ student_email: req.userEmail })`, whereas the Mongoose `Leave` model stores ownership in `user_id`. Consequently, `/api/v1/student/leave/summary` returned empty arrays for every student, and `/api/v1/student/leave` returned `404`.
   - **Resolution:** Updated `leave.routes.js` to query `{ user_id: req.userEmail.toLowerCase() }` and serve both `GET /api/v1/student/leave` and `GET /api/v1/student/leave/summary` via one shared helper. Verified in `run_student_portal_validation.js` and `run_student_workspace_validation.js`.

2. **Calendar Cross-Tenant Leak (`GET /academic/calendar`)**
   - **Original Defect:** `Holiday.find({})` inside `backend/api/src/routes/academic.js` lacked `college_id` filtering and did not include published institutional `AcademicCalendarEvent` or `AcademicTerm` records.
   - **Resolution:** Scoped `Holiday.find` to the authenticated user's `college_id` (or global untagged records) and merged published `AcademicCalendarEvent` (`status: 'published'`) and `AcademicTerm` dates. Cross-tenant isolation verified in `run_student_workspace_validation.js`.

3. **Heatmap Holiday & Leave Representation (`GET /attendance/heatmap`)**
   - **Original Defect:** Attendance heatmap capped at short ranges without explicit classification for published holidays, approved leaves, or non-teaching days.
   - **Resolution:** Extended `/attendance/heatmap` up to `365` days with per-day `day_status` (`holiday`, `approved_leave`, `present`, `late`, `absent`, `non_teaching`, `unrecorded`), `holiday_title`, and `breakdown` counts. Updated `StudentHeatmapView.tsx` to render color + icon/text combinations and 30/60/90/365-day ranges.

4. **Student v1 Router Path Forwarding (`backend/api/src/api/v1/student/index.js`)**
   - **Original Defect:** Mounted compatibility routes rewrote `req.url` directly in a way that dropped subpaths for `/checkin`, `/timetable`, and `/reports`.
   - **Resolution:** Fixed subpath forwarding and mounted the new `workspace.routes.js` covering `/subjects`, `/academic-history`, `/streaks`, `/digital-id/verify`, `/guardians*`, `/announcements`, `/reports/jobs*`, `/support/*`, and `/security-activity`.

5. **Nexa Chat Missing Streaming & Recovery Controls (`StudentNexaChatView.tsx`)**
   - **Original Defect:** Used non-streaming `POST /ai/chat` without stop/abort, retry, copy, conversation rename, or safe markdown rendering.
   - **Resolution:** Connected `StudentNexaChatView.tsx` to SSE `api.ai.streamChat` with `AbortController` stop support, copy, retry, inline conversation rename (`api.ai.updateConversation`), and pure-React markdown rendering (no `dangerouslySetInnerHTML`).

6. **Leave Express Parameter Shadowing (`backend/api/src/routes/leave.js`)**
   - **Defect Caught During Regression:** Adding `PATCH /leave/:id` above `PATCH /leave/action` caused Express to intercept teacher leave approvals (`403 Forbidden`).
   - **Resolution:** Moved `router.patch('/:id', ...)` after `PATCH /action` and `GET /analytics`. Verified teacher leave approval passes (`run_teacher_portal_validation.js` Check 7a).

7. **Responsive Overflow at `1024px` (`StudentDashboardView.tsx`)**
   - **Defect Caught During E2E:** 8-column quick-actions grid inside `764px` (`1024px - 260px` sidebar) caused `29px` horizontal overflow (`scrollWidth: 1053`).
   - **Resolution:** Updated to `grid-cols-2 sm:grid-cols-4 xl:grid-cols-8` with `min-w-0` and `overflow-x-hidden` on `StudentWorkspaceShell`. Re-tested via Playwright: `scrollWidth === innerWidth` across `320px–1920px`.

---

## 2. Classification Summary

| Classification | Count | Scope Notes |
|---|---:|---|
| `VERIFIED` | 25 routes | All 25 Student Portal App Router pages verified in production `next build` and Playwright headless Chromium |
| `FIXED_AND_VERIFIED` | 7 | Leave summary `user_id` fix, calendar tenant leak, heatmap holiday status, v1 router mounts, Nexa streaming, leave route order, `1024px` responsive overflow |
| `BLOCKED_EXTERNAL` | 2 | Live cloud LLM inference (configured Groq `llama-3.1-8b-instant` & Gemini `gemini-2.0-flash` returned HTTP `404` — Nexa falls back to deterministic tools), Automated Live Hardware Facial Biometric Inference (external Python Face AI server + real camera not attached in automated headless Chromium; UI tested cleanly) |
