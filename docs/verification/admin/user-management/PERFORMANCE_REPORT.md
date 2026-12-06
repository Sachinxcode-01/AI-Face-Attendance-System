# SMARTFACE USER MANAGEMENT CENTRE — PERFORMANCE BENCHMARK REPORT

Measured via local benchmark probe (`task-607`) against spawned `src/server.js` (`NODE_ENV=test`) connected over WAN/TLS to remote MongoDB Atlas (`smartface`), plus Next.js 15.1.12 production bundle sizes (`task-556`).

## 1. User Management API Latencies (`task-607`, Post-Warmup, 3 Samples Each)

| Endpoint | HTTP Status | Samples (ms) | Observed p95 (ms) | Mean (ms) | Notes |
| :--- | :---: | :--- | :---: | :---: | :--- |
| `GET /api/v1/admin/users?limit=25` | `200` | `739.6, 443.5, 452.3` | `739.6` | `545.1` | Server-paginated indexed directory + latest invitation status join |
| `GET /api/v1/admin/users/:id` | `200` | `711.1, 1065.8, 755.9` | `1065.8` | `844.3` | Aggregates user doc, invitations, leaves, disputes, audit events, guardians, sessions & dependencies (`Promise.all`) |
| `GET /api/v1/admin/users/:id/dependencies` | `200` | `740.1, 622.6, 589.5` | `740.1` | `650.7` | Parallel count queries across 10+ collections |
| `GET /api/v1/admin/users/:id/sessions` | `200` | `428.8, 441.6, 393.6` | `441.6` | `421.3` | Indexed `UserSession` lookup by `userId` |
| `GET /api/v1/admin/users/export?format=csv` | `200` | `525.4, 447.1, 442.8` | `525.4` | `471.8` | Filtered export + formula escaping + audit log write |
| `PATCH /api/v1/admin/users/:id` | `200` | `587.1, 458.6, 460` | `587.1` | `501.9` | Concurrency check + conflict check + atomic `$inc: { version: 1 }` + audit log |

---

## 2. Target Assessment & Bottleneck Analysis

- **Remote Atlas RTT Contribution**: Measurements include remote cross-internet TLS round-trips from a local Windows host to MongoDB Atlas (~200–350ms per sequential DB query round-trip). As a result, observed developer-machine p95 latencies (`441ms–1065ms`) exceed ideal co-located production targets (`<300ms` directory / `<500ms` update).
- **Optimizations Applied**: Added compound indexes on `User` (`college_id + department + account_status`, `college_id + student_id`, `college_id + employee_id`, `created_at: -1`), batched `Promise.all` reads in `getUserDetail` and `inspectUserDependencies`, enforced `limit <= 100` server-side directory pagination, and excluded raw vectors/secret fields via projections.
- **Frontend Bundle**: `/admin/users` built cleanly at `13.3 kB` route JS (`184 kB` First Load JS including `106 kB` shared chunk).
