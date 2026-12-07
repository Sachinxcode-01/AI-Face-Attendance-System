# Calculation Integrity Report

## Authoritative Calculation Rules
All command centre KPIs, shortage lists, historical rollups, and previews delegate strictly to `backend/api/src/modules/attendance/attendance.calculator.js`.
- **Integer Basis Points**: Eligibility & target recovery math (`calculateTargetMetrics`) executes in basis points (`1% = 100 bp`), preventing floating-point drift (verified on 85% of 20 and 80% of 25 boundaries).
- **Zero-Denominator Protection**: When `conducted === 0`, `tallyRecords()` returns `percentage: null` (and command dashboard KPIs return `today_rate_pct: null` / `overall_rate_pct: null`). Zero fabricated defaults are returned.
- **Unrecorded & Voided Handling**: `Unrecorded`, `Pending verification`, `Cancelled session`, and `Voided` (`is_voided: true`) are strictly excluded from conducted counts. Unrecorded entries are never silently converted to `Absent`.
- **Legacy Bug Remediated**: `GET /attendance/command-center` in `backend/api/src/routes/attendance.js` previously returned hardcoded `85` when empty; remediated to return `null`.
- **Deterministic Test Verification**: `test_attendance_calculator.js` (`10/10` test blocks) + `test_attendance_command_centre_enterprise.js` all passed.
