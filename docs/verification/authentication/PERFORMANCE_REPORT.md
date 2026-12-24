# Performance Report — Unified Authentication & Workspaces

Measured locally against loopback Express (`backend/api/tests/integration/run_unified_workspace_auth_e2e.js`) connected to the configured remote MongoDB Atlas cluster (`MONGODB_URL`, dbName `smartface`), without weakening scrypt/bcrypt password hashing, TOTP checks, or session revocation queries.

## Measured Backend Latencies (Latest E2E Run)

| Endpoint / Flow | Measured p95 | Target | Notes |
|---|---|---|---|
| Standard Login (`POST /api/v1/auth/login`) | `657.05 ms` (`n=2`) | `<= 800 ms` | **Met** target; includes password verification, workspace resolution, `UserSession` write, and audit logging. |
| Workspace Select / Switch (`POST /api/v1/auth/workspaces/select` & `switch`) | `775.04 ms` (`n=2`) | `<= 500 ms` | Includes live MongoDB `User` + `College` + `UserSession` update + `AttendanceAuditLog` write across remote Atlas TLS RTT. |
| Workspace Discovery (`GET /api/v1/auth/workspaces`) | `856.45 ms` (`n=11`) | `<= 100 ms` | Over remote MongoDB Atlas from local dev workstation; includes `User` query, `resolveUserWorkspaces`, and `College.find`. With regional co-located DB/cache, RTT drops dramatically, whereas remote Atlas RTT dominated here. |

## Measured Frontend / Web Vitals Status
- Production Next.js build (`portal/`) succeeded across all 77 routes (shared first-load JS bundle: `106 kB`, Edge Middleware: `32.8 kB`).
- **Unmeasured**: Interactive browser Core Web Vitals (`LCP <= 2.5s`, `INP <= 200ms`, `CLS <= 0.1`) were not measured in a live browser runner in this session and remain flagged for staging browser profiling.
