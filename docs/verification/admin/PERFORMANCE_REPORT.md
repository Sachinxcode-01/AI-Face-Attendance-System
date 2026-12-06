# SMARTFACE ADMIN PORTAL — PERFORMANCE BENCHMARK REPORT

Measurements below were captured directly against a spawned local Node.js backend (`src/server.js`, `NODE_ENV=test`) connected to remote MongoDB Atlas (`smartface`) and from the Next.js 15.1.12 production build (`next build`).

## 1. Backend Admin Endpoint Latency (Remote MongoDB Atlas RTT Included)

### Probe 1 (`task-344` — Initial Process Startup)
| Endpoint | HTTP Status | Sample Latencies (ms) | Mean (ms) | Notes |
| :--- | :---: | :--- | :---: | :--- |
| `/liveness` | `200` | `13.2, 13.5, 5.5` | `10.7` | Process-local health probe |
| `/management/stats` *(incl. DB cold connect)* | `200` | `13189.5, 679.1, 657` | `4841.9` | Sample 1 waited for initial Atlas TLS handshake (`13.2s`); samples 2–3 reflect normal warmed query latency (`657–679ms`) |
| `/management/users?limit=20` | `200` | `399.1, 443.6, 398` | `413.6` | Paginated directory query |
| `/management/departments` | `200` | `324.7, 319.1, 316.8` | `320.2` | Tenant-filtered collection |
| `/management/courses` | `200` | `397.8, 396.2, 384.9` | `393.0` | Tenant-filtered collection |
| `/management/subjects` | `200` | `338.7, 305.1, 316.5` | `320.1` | Tenant-filtered collection |
| `/management/sections` | `200` | `501.5, 476.6, 479.8` | `486.0` | Tenant-filtered collection |
| `/management/attendance?limit=20` | `200` | `394.4, 416, 526.1` | `445.5` | Paginated institutional attendance ledger |
| `/management/biometrics` | `200` | `444.3, 440, 400.5` | `428.3` | Enrolment status projection (vectors excluded) |
| `/management/devices` | `200` | `337.8, 320.7, 360.8` | `339.8` | Device inventory query |
| `/management/audit-logs` | `200` | `337, 328.1, 321.4` | `328.8` | Immutable compliance trail query |
| `/management/governance/requests` | `200` | `311.8, 300.4, 305` | `305.7` | DSAR / governance queue |
| `/management/reports/jobs` | `200` | `294.7, 319.4, 321.4` | `311.8` | Persisted export jobs |

### Probe 2 (`task-350` — Post-Warmup Steady State)
| Endpoint | HTTP Status | Sample Latencies (ms) | Mean (ms) | Notes |
| :--- | :---: | :--- | :---: | :--- |
| `/management/stats` *(warmed)* | `200` | `710.3, 1033.2, 725.2` | `822.9` | Multi-collection aggregate + tenant health |
| `/security/logs` | `200` | `317.7, 318.1, 322.9` | `319.6` | Tenant-scoped security incidents |
| `/management/sessions` | `200` | `396.8, 398, 404.3` | `399.7` | Institutional lecture sessions |
| `/management/roles` | `200` | `237.9, 275, 243.5` | `252.1` | Institutional role & RBAC catalog |
| `/management/backups` | `200` | `279.5, 307.3, 326.4` | `304.4` | Tenant-scoped backup metadata |
| `/management/announcements` | `200` | `351.7, 315, 298.3` | `321.7` | Announcements feed |
| `/management/holidays` | `200` | `321.3, 301.8, 324.8` | `316.0` | Academic holiday calendar |

---

## 2. Frontend Next.js Admin Bundle Sizes (`next build`)

- Shared First Load JS across app: `106 kB` (`chunks/1517`: `50.9 kB`, `chunks/4bd1b696`: `53 kB`)
- Admin route payloads:
  - `/admin`: `10.9 kB` (`177 kB` First Load)
  - `/admin/academics`: `9.55 kB` (`176 kB` First Load)
  - `/admin/students`: `9.23 kB` (`179 kB` First Load)
  - `/admin/faculty`: `8.28 kB` (`178 kB` First Load)
  - `/admin/governance`: `7.22 kB` (`173 kB` First Load)
  - `/admin/devices`: `7.01 kB` (`173 kB` First Load)
  - `/admin/attendance`: `6.8 kB` (`177 kB` First Load)
  - `/admin/biometrics`: `6.63 kB` (`173 kB` First Load)
  - `/admin/communications`: `6.51 kB` (`173 kB` First Load)
  - `/admin/analytics`: `5.89 kB` (`172 kB` First Load)
  - `/admin/security`: `5.51 kB` (`172 kB` First Load)
  - `/admin/ai-chat`: `5.35 kB` (`172 kB` First Load)
  - `/admin/super-admin`: `14.6 kB` (`181 kB` First Load)

## 3. Observations & Load Considerations

- No N+1 unbounded collection scans were introduced: `/management/users`, `/management/attendance`, and `/management/biometrics` enforce pagination/limits (`limit=20`..`200`).
- **Recommendation for Production:** Co-locate the Node.js API cluster in the same cloud region as MongoDB Atlas to cut remote TLS round-trip overhead (`~250–320ms` baseline per DB round-trip observed from local developer workstation). Also note `/readiness` rather than `/liveness` should gate traffic after startup so initial Atlas connection handshake (`~13s` cold connect in probe 1) completes before user requests hit `/management/stats`.
