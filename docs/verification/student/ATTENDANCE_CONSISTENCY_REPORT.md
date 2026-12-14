# Attendance Consistency Report

## 1. Single Source of Truth
Official percentages, attended/conducted counts, subject thresholds, allowable absences, and recovery forecasts across Dashboard, Analytics, Subjects, Reports, Calculator, and Nexa AI all compute through:
- `backend/api/src/services/studentAttendanceService.js`
- `backend/api/src/modules/attendance/attendance.calculator.js`

Frontend components never compute official percentages independently and never optimistically mark an attendance submission as successful before server confirmation.

## 2. Edge Cases Verified
- **Zero conducted classes:** Dashboard displays `No Records` / `0 Conducted` without fabricated percentages (`run_student_portal_validation.js` Check 2).
- **Cancelled sessions:** Excluded from conducted denominator (`run_student_portal_validation.js` Check 6).
- **Concurrent duplicate check-in:** Atomic session & attendance locking ensures zero duplicate records (`run_student_portal_validation.js` Check 5).
- **Holidays & weekends:** Heatmap classifies published holidays as `holiday` and Sundays as `non_teaching` instead of absences (`run_student_workspace_validation.js` Check 3).
- **Calculator scenarios:** Simulation requests (`POST /attendance/forecast/simulate`) are read-only projections; official attendance records remain immutable.
