# PERFORMANCE BENCHMARK REPORT

**Benchmark Conditions:** Node.js `v20+` spawned server (`127.0.0.1:8066`, `NODE_ENV=test`) connected over WAN to remote MongoDB Atlas (`smartface` database), 1 warmup call + 3 timed samples per endpoint, authenticated as institution `admin`.

---

## 1. Observed Endpoint Latencies (12 Faculty API Endpoints)

| Endpoint | HTTP Status | Samples (ms) | Average (ms) | p95 (ms) |
| :--- | :---: | :--- | :---: | :---: |
| `GET /api/v1/admin/faculty/dashboard` | `200` | `10176.4, 6175.7, 1114.1` | `5822.1` | `10176.4` |
| `GET /api/v1/admin/faculty/conflicts` | `200` | `787.3, 785.7, 3617.0` | `1730.0` | `3617.0` |
| `GET /api/v1/admin/faculty/policies` | `200` | `2780.5, 3408.3, 1854.8` | `2681.2` | `3408.3` |
| `GET /api/v1/admin/faculty/departments` | `200` | `445.1, 367.6, 393.4` | `402.0` | `445.1` |
| `GET /api/v1/admin/faculty/eligibility` | `200` | `484.9, 395.7, 1241.7` | `707.4` | `1241.7` |
| `GET /api/v1/admin/faculty/assignments` | `200` | `2650.5, 443.5, 445.2` | `1179.7` | `2650.5` |
| `GET /api/v1/admin/faculty/substitutions` | `200` | `479.2, 471.6, 464.8` | `471.9` | `479.2` |
| `GET /api/v1/admin/faculty/transfers` | `200` | `2763.4, 2610.4, 438.8` | `1937.5` | `2763.4` |
| `GET /api/v1/admin/faculty/:id/workload` | `200` | `721.2, 636.9, 836.1` | `731.4` | `836.1` |
| `GET /api/v1/admin/faculty/:id/availability` | `200` | `3513.4, 552.1, 489.5` | `1518.3` | `3513.4` |
| `GET /api/v1/admin/faculty/:id/history` | `200` | `690.2, 640.9, 2142.4` | `1157.8` | `2142.4` |
| `GET /api/v1/admin/faculty/reports/export?type=assignments` | `200` | `1866.4, 702.3, 616.7` | `1061.8` | `1866.4` |

---

## 2. Bottleneck Notes

- Single-record / filtered list reads (`departments`, `substitutions`, `:id/workload`) settle around `400–836 ms` driven primarily by WAN RTT to MongoDB Atlas (~`350–450 ms` per round-trip).
- `GET /dashboard` and `GET /conflicts` loop `calculateFacultyWorkload` per active faculty member sequentially across multiple MongoDB Atlas round-trips; replacing per-faculty `calculateFacultyWorkload` loops with bulk institutional query aggregation is recommended if institutional faculty headcount grows significantly.
