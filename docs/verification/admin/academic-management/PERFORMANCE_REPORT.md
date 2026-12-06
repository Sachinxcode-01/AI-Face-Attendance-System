# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — PERFORMANCE REPORT

**Benchmark Date:** 2026-12-06  
**Backend Target:** `http://127.0.0.1:8062` (`src/server.js`, `NODE_ENV=test`, connected to remote MongoDB Atlas over WAN)  
**Frontend Build Target:** Next.js `15.1.12` production build (`cd portal; npm run build`)

---

## 1. Backend API Latency Measurements (1 Warmup + 3 Measured Samples per Endpoint)

All requests used an isolated temporary test institution (`College` + `admin` JWT) and returned HTTP `200`. Latency includes WAN round-trip time to MongoDB Atlas for auth session/user resolution and Mongoose queries. With `N = 3` measured samples per endpoint, `p95` corresponds to the highest of the 3 observed samples (`sorted[Math.ceil(0.95 * 3) - 1]`).

| Endpoint | HTTP Status | Sample Latencies (ms) | Average (ms) | Max / p95 (ms) |
| :--- | :---: | :--- | :---: | :---: |
| `GET /api/v1/admin/academics/dashboard` | `200` | `941.4, 766.1, 711.8` | `806.4` | `941.4` |
| `GET /api/v1/admin/academics/hierarchy-options` | `200` | `626.2, 627.5, 657.6` | `637.1` | `657.6` |
| `GET /api/v1/admin/academics/validation` | `200` | `582.4, 562.1, 575.2` | `573.2` | `582.4` |
| `GET /api/v1/admin/academics/departments` | `200` | `434.3, 435.2, 538.6` | `469.4` | `538.6` |
| `GET /api/v1/admin/academics/programmes` | `200` | `566.5, 663.2, 932.9` | `720.9` | `932.9` |
| `GET /api/v1/admin/academics/subjects` | `200` | `2350, 1340.2, 941.3` | `1543.8` | `2350.0` |
| `GET /api/v1/admin/academics/offerings` | `200` | `706.5, 748.8, 799.2` | `751.5` | `799.2` |
| `GET /api/v1/admin/academics/sections` | `200` | `918.3, 943.8, 1275.9` | `1046.0` | `1275.9` |
| `GET /api/v1/admin/academics/classrooms` | `200` | `953.1, 1034.6, 735.4` | `907.7` | `1034.6` |
| `GET /api/v1/admin/academics/academic-years` | `200` | `834.2, 812.3, 1061.7` | `902.7` | `1061.7` |
| `GET /api/v1/admin/academics/terms` | `200` | `924.4, 506, 647.4` | `692.6` | `924.4` |
| `GET /api/v1/admin/academics/cohorts` | `200` | `671.2, 694.1, 450.9` | `605.4` | `694.1` |
| `GET /api/v1/admin/academics/calendar` | `200` | `487.6, 655.2, 753.7` | `632.2` | `753.7` |
| `GET /api/v1/admin/academics/export?resource_type=departments&format=csv` | `200` | `638.4, 695, 665.8` | `666.4` | `695.0` |

### Notes on Measured Latencies
- Remote MongoDB Atlas WAN RTT dominates endpoint timings (~`430 ms` baseline per request cycle on this workstation).
- `/subjects` showed an initial cold Atlas query spike (`2350 ms`) dropping to `1340.2 ms` and `941.3 ms` on subsequent calls.
- Compound indexes were added across all new/upgraded Mongoose models (`Campus`, `Department`, `Course`, `Curriculum`, `Subject`, `SubjectOffering`, `Section`, `Classroom`, `AcademicYear`, `AcademicTerm`, `AcademicCohort`, `AcademicCalendarEvent`) to avoid collection scans under scale.

---

## 2. Frontend Next.js Production Bundle Size (`task-727`)

| Metric | Value | Source |
| :--- | :--- | :--- |
| **Route** | `/admin/academics` | `cd portal; npm run build` (`next build` 15.1.12) |
| **Route-Specific Page JS** | `9.45 kB` | Next.js build output (`59/59` routes) |
| **Total First Load JS (`/admin/academics`)** | `182 kB` | Next.js build output |
| **Shared First Load JS Baseline** | `106 kB` (`chunks/1517-17d565c4a4efa5b0.js` `50.9 kB` + `chunks/4bd1b696-7d428cc2a65a3cb9.js` `53 kB`) | Next.js build output |
