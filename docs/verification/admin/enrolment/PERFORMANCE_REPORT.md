# SMARTFACE STUDENT ENROLMENT & ACADEMIC PROGRESSION — PERFORMANCE REPORT

**Benchmark Date:** 2026-12-06  
**Backend Target:** `http://127.0.0.1:8064` (`src/server.js`, `NODE_ENV=test`, connected to remote MongoDB Atlas over WAN)  
**Frontend Build Target:** Next.js `15.1.12` production build (`task-962`)

---

## 1. Enrolment API Latency Measurements (1 Warmup + 3 Measured Samples per Endpoint)

| Endpoint | HTTP Status | Sample Latencies (ms) | Average (ms) | Max / p95 (ms) |
| :--- | :---: | :--- | :---: | :---: |
| `GET /api/v1/admin/enrolment/dashboard` | `200` | `1411.4, 494, 775.1` | `893.5` | `1411.4` |
| `GET /api/v1/admin/enrolment/validation` | `200` | `458, 548, 576.1` | `527.4` | `576.1` |
| `GET /api/v1/admin/enrolment/admissions` | `200` | `635, 397.6, 370.6` | `467.7` | `635.0` |
| `GET /api/v1/admin/enrolment/enrolments` | `200` | `355.1, 419.2, 363.7` | `379.3` | `419.2` |
| `GET /api/v1/admin/enrolment/identifiers/policy` | `200` | `323.9, 313.1, 285.5` | `307.5` | `323.9` |
| `GET /api/v1/admin/enrolment/identifiers/history` | `200` | `380.2, 437.4, 370.1` | `395.9` | `437.4` |
| `GET /api/v1/admin/enrolment/offerings` | `200` | `370.4, 484.6, 416` | `423.7` | `484.6` |
| `GET /api/v1/admin/enrolment/transfers` | `200` | `550.8, 509.1, 377.7` | `479.2` | `550.8` |
| `GET /api/v1/admin/enrolment/progression` | `200` | `402.5, 388.8, 426.2` | `405.8` | `426.2` |
| `GET /api/v1/admin/enrolment/holds` | `200` | `427.7, 1332.4, 438.6` | `732.9` | `1332.4` |
| `GET /api/v1/admin/enrolment/completion` | `200` | `381.7, 353.4, 386.3` | `373.8` | `386.3` |
| `GET /api/v1/admin/enrolment/enrolments/export` | `200` | `473.9, 468.3, 460.6` | `467.6` | `473.9` |
| `GET /api/v1/admin/enrolment/admissions/export` | `200` | `390.2, 388.9, 414.7` | `397.9` | `414.7` |

### Observations
- Standard enrolment/identifiers/progression reads average `307–480 ms` over WAN Atlas RTT (compared against ~`300–400 ms` baseline network RTT per request cycle), with sub-300 ms best single sample on `/identifiers/policy` (`285.5 ms`).
- Zero duplicate active enrolments and zero seat overflow occurred under `Promise.all` concurrency tests.

## 2. Frontend Next.js Production Bundle Size (`task-962`)

- **Route `/admin/students`:** `18.6 kB` page JS / `192 kB` First Load JS (`106 kB` shared chunks across all `59/59` routes).
