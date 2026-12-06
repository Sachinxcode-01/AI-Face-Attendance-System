# EXTERNAL BLOCKERS & UNEXECUTED VERIFICATION BOUNDARIES

**Audit Date:** 2026-12-06

| Boundary / Constraint | Status | Explanation |
| :--- | :---: | :--- |
| **Interactive Live-Browser E2E Walkthrough** | `UNEXECUTED` | Static TypeScript validation (`tsc --noEmit`), Next.js production build (`next build`, `59/59` routes), and full backend HTTP E2E tests passed, while interactive browser UI automation against a live frontend server was not executed in this turn. |
| **MongoDB Atlas WAN Network Latency** | `ENVIRONMENT` | Integration/benchmark suites execute over WAN to remote MongoDB Atlas rather than local `mongod`, inflating HTTP p95 above local sub-300 ms targets (~`300–480 ms` WAN RTT). |
| **Legacy `courses.course_code_1` Atlas Index** | `EXTERNAL_DB_STATE` | The shared Atlas `smartface.courses` collection retains a legacy unique index on `course_code`. New test fixtures specify unique `course_code` values cleanly; existing production programme endpoints work as before. |
| **Nexa External Model Deprecations (`test_nexa_phase2.js`)** | `UPSTREAM` | Upstream Groq (`llama-3.1-8b-instant`) and Gemini (`models/gemini-2.0-flash`) return HTTP `404` before local fallback handles the test suite cleanly. |
| **Facial Recognition Engine (`backend/ai/`)** | `POSTPONED (BY DESIGN)` | Untouched per Strict Design Lock. |
