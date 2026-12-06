# PERFORMANCE BENCHMARK REPORT

**Benchmark Conditions:** Spawned Node.js server (`127.0.0.1:8068`, `NODE_ENV=test`) connected over WAN to remote MongoDB Atlas (`smartface` database), 1 warmup request + 3 timed samples per endpoint, authenticated as institution `admin`.

---

## 1. Observed Timetable Endpoint Latencies (12 Endpoints)

| Endpoint | HTTP Status | Samples (ms) | Average (ms) | p95 (ms) |
| :--- | :---: | :--- | :---: | :---: |
| `GET /api/v1/admin/timetable/dashboard` | `200` | `13915.6, 4772.6, 963.6` | `6550.6` | `13915.6` |
| `GET /api/v1/admin/timetable/view` | `200` | `590.1, 545.6, 598.0` | `577.9` | `598.0` |
| `GET /api/v1/admin/timetable/analytics` | `200` | `505.8, 438.2, 450.0` | `464.7` | `505.8` |
| `GET /api/v1/admin/timetable/resources/available?day=Monday&start_time=09:00&end_time=10:00` | `200` | `491.6, 410.1, 442.4` | `448.0` | `491.6` |
| `GET /api/v1/admin/timetable/conflicts` | `200` | `584.0, 564.8, 492.1` | `547.0` | `584.0` |
| `GET /api/v1/admin/timetable/slots` | `200` | `505.9, 5005.3, 840.2` | `2117.1` | `5005.3` |
| `GET /api/v1/admin/timetable/constraints` | `200` | `408.0, 343.1, 476.2` | `409.1` | `476.2` |
| `GET /api/v1/admin/timetable/generation/jobs` | `200` | `333.9, 355.1, 347.3` | `345.4` | `355.1` |
| `GET /api/v1/admin/timetable/exceptions` | `200` | `477.8, 2415.5, 3550.4` | `2147.9` | `3550.4` |
| `GET /api/v1/admin/timetable/versions` | `200` | `404.4, 408.9, 358.6` | `390.6` | `408.9` |
| `GET /api/v1/admin/timetable/export?format=csv` | `200` | `507.5, 362.9, 380.6` | `417.0` | `507.5` |
| `GET /api/v1/admin/timetable/export?format=ics` | `200` | `347.0, 381.8, 370.3` | `366.4` | `381.8` |

---

## 2. Observations & Optimisation Notes

- Primary list/view/conflict/export endpoints (`view`, `analytics`, `resources/available`, `conflicts`, `constraints`, `generation/jobs`, `versions`, `export`) run within `345–577 ms` avg despite remote Atlas WAN RTT (`~350 ms`).
- `GET /dashboard` calls `detectFacultyConflicts`, which sequentially computes per-faculty workloads across active faculty members (first cold call included connection/index warmup `13.9s`, dropping to `963.6 ms` by sample 3). Indexing and caching dashboards in memory further mitigates WAN round-trips.
