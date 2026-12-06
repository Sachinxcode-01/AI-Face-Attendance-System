# EXTERNAL BLOCKERS & UNEXECUTED VERIFICATION BOUNDARIES

**Audit Date:** 2026-12-06

| Boundary / Constraint | Status | Explanation |
| :--- | :---: | :--- |
| **Interactive Live-Browser E2E Walkthrough** | `UNEXECUTED` | Static TypeScript validation (`tsc --noEmit`), Next.js production build (`next build`, `59/59` routes), and full backend HTTP E2E tests passed, while interactive browser clicks against `/admin/faculty` were not executed in Chrome in this session. |
| **MongoDB Atlas WAN Network Latency** | `ENVIRONMENT` | Integration and benchmark runs execute over WAN against remote MongoDB Atlas rather than local `mongod`, yielding `~400–836 ms` single-record latency and higher multi-query dashboard latency (`~5.8s` avg across 3 samples). |
| **Legacy `courses.course_code_1` Atlas Index** | `EXTERNAL_DB_STATE` | Shared Atlas `smartface.courses` retains a unique `course_code_1` index. New test fixtures provide unique `course_code` values explicitly. |
| **Nexa External LLM Model Deprecations (`test_nexa_phase2.js`)** | `UPSTREAM` | Upstream Groq (`llama-3.1-8b-instant`) and Gemini (`models/gemini-2.0-flash`) return HTTP `404` before Nexa local fallback completes all 10 unit checks cleanly. |
| **Facial Recognition Engine (`backend/ai/`)** | `POSTPONED (BY DESIGN)` | Left completely untouched per Strict UI/UX & Engine Isolation requirements. |
