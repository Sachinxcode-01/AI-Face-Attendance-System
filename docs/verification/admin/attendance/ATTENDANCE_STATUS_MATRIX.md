# Attendance Status Classification Matrix

All calculations are evaluated deterministically in `backend/api/src/modules/attendance/attendance.calculator.js`.

| Raw Status | Conducted | Credit Weight | Default Policy Present? | Category |
|---|---|---|---|---|
| `Present` / `verified_face` / `verified_qr` / `Manually recorded` | Yes | `1.0` | Yes | `present` |
| `Late` | Yes | `1.0` / `0` | Controlled by `late_counts_as_present` (default `true`) | `late` |
| `Excused` / `Excused absence` | Yes | `1.0` / `0` | Controlled by `excused_counts_as_present` (default `true`) | `excused` |
| `Approved leave` / `Medical leave` / `Leave` | Yes | `1.0` / `0` | Controlled by `approved_leave_counts_as_present` (default `false`) | `leave` |
| `Half-day` / `half day` / `half_day` | Yes | `0.5` (`halfDayWeight`) | `0.5` fractional attendance | `half_day` |
| `Absent` | Yes | `0` | No | `absent` |
| `Pending verification` / `Not recorded` / `Unrecorded` | No | `0` | Excluded from denominator | `pending` / `unrecorded` |
| `Cancelled` / `Cancelled session` / `Voided` / `is_voided: true` | No | `0` | Excluded from denominator | `cancelled` / `voided` |
