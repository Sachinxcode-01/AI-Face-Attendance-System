# Performance & HTTP Endpoint Latency Report

Measured during live HTTP integration test execution (`test_attendance_command_centre_enterprise.js`) against MongoDB Atlas + Express gateway on `http://127.0.0.1:8069`:

| Endpoint | HTTP Status | Observed Latency |
|---|---|---|
| `GET /api/v1/admin/attendance-center/locks/:id/reopen` (denied HOD) | `403` | `193 ms` |
| `GET /api/v1/admin/attendance-center/records` | `200` | `590 ms` |
| `POST /api/v1/admin/attendance-center/records/:id/void` (locked guard) | `409` | `596 ms` |
| `POST /api/v1/admin/attendance-center/records/:id/correct` (stale version) | `409` | `598 ms` |
| `GET /api/v1/admin/attendance-center/sessions/:id/eligible-roster` | `200` | `748 ms` |
| `POST /api/v1/admin/attendance-center/drafts` | `200` | `855 ms` |
| `GET /api/v1/admin/attendance-center/live-monitor` | `200` | `1100 ms` |
| `POST /api/v1/admin/attendance-center/finalise` | `201` | `1345 ms` |
| `POST /api/v1/admin/attendance-center/sessions/:id/intervene` | `200` | `1389 ms` |
| `POST /api/v1/admin/attendance-center/preview-impact` | `200` | `1491 ms` |
| `POST /api/v1/admin/attendance-center/sessions` | `201` | `1755 ms` |
| `GET /api/v1/admin/attendance-center/dashboard` | `200` | `2146 ms` |
| `POST /api/v1/admin/attendance-center/bulk` | `200` | `2355 ms` |
| `GET /attendance/command-center` | `200` | `4825 ms` |

*Frontend bundle impact*: `/admin/attendance` First Load JS = `190 kB` (`17 kB` route chunk; shared baseline `106 kB`).
