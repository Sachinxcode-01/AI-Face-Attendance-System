# SmartFace Phase 01 — Architecture Gaps (Prioritised)

| Priority | Gap | Evidence / Location | Impact |
|---|---|---|---|
| **P0** | `academic.js` assignments, exams, and results endpoints return hardcoded empty arrays (`[]`, `{ cgpa: null, results: [] }`) | `backend/api/src/routes/academic.js:542-567` | Causes `tests/integration/run_academic_validation.js` to fail; Student academic hub lacks persisted assignments/exams/results. |
| **P0** | `core/attendance_system.py` SHA-256 mismatch in `backend/ai/tests/test_face_api.py` | `EXPECTED_ATTENDANCE_HASH` vs `7F4BF644...` | 1/13 Python AI tests fails. |
| **P1** | 12/26 unit tests and 2/11 integration tests in `backend/api/tests/` are NOT registered in `tests/run_all.js` | `tests/run_all.js` vs `tests/{unit,integration}/` | Security/enterprise tests (including `run_enterprise_v1_validation.js`, `run_parent_portal_validation.js`, `test_enterprise_auth_security.js`) do not run on `npm test`. |
| **P1** | `src/controllers/` and `src/repositories/` are bypassed by monolithic `src/routes/*.js` files (`auth.js` 2,527 lines, `attendance.js` 1,765 lines) | `src/routes/*.js` | Business logic, validation, and Mongoose queries remain coupled inside route handlers. |
| **P1** | 7 `src/modules/*` directories are thin re-export facades | `src/modules/{attendance,auth,audit,forecasting,guardian-relationships,notifications,qr}/index.js` | Domain logic still lives in `src/services/` and `src/utils/` instead of cohesive modules. |
| **P1** | `requireEntitlement()` middleware is defined but not wired into plan-gated routes | `modules/entitlements/entitlements.service.js` | Plan limits (`sis_sync`, `white_label`, `student_quota`, `max_devices`) are not enforced at request time on `sis.js`, `whiteLabel.js`, or user/device creation. |
| **P1** | Teacher, Admin, Parent, and Super Admin frontend portals lack feature-sliced modularisation (`portal/src/features/student/` pattern) | `portal/src/features/teacher/` (2 files), `portal/src/features/parent/` (5 tab files), `portal/src/app/admin/` (inline page logic) | High coupling in UI pages and `portal/src/lib/api.ts` (977 lines). |
| **P2** | `routes/management.js` duplicates `ROLE_HIERARCHY` locally | `backend/api/src/routes/management.js:18-27` | Minor drift risk vs `shared/security/rbac.js`. |
| **P2** | `services/supabaseAttendanceService.js` is dead/orphaned code | `backend/api/src/services/supabaseAttendanceService.js` | Confuses database ownership; never called at runtime. |
| **P2** | No Playwright browser E2E suite in `portal/tests/` | `portal/` | No automated browser verification of login, OAuth redirects, QR projector, or cross-role UI flows. |
| **P3** | `migrations/migrate.js` lacks distributed lock and duplicate-data pre-check | `backend/api/migrations/migrate.js` | Concurrent deploys running migrations simultaneously could race. |
