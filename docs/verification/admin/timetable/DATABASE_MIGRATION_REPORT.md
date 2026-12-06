# DATABASE MIGRATION & ROLLBACK REPORT

## 1. Schema Changes Summary

- **Added 7 additive MongoDB collections** (`time_slots`, `timetable_versions`, `recurring_schedule_rules`, `scheduled_occurrences`, `schedule_exceptions`, `scheduling_constraints`, `scheduling_generation_jobs`) with explicit `college_id`-prefixed indexes and unique concurrency partial indexes on `scheduled_occurrences`.
- **Extended `Timetable` (`timetable`)** with optional nullable metadata fields (`timetable_version_id`, `rule_id`, `classroom_id`, `department_id`, `programme_id`, `term_id`, `campus_id`, `batch_group`, `start_time`, `end_time`, `duration_minutes`, `locked`, plus `superseded` status enum). Existing queries and documents remain 100% backward-compatible.
- **Extended `Session` (`sessions`)** with optional `timetable_version_id`, `occurrence_id`, `is_makeup`, `original_cancelled_occurrence_id`.
- **Zero destructive migrations executed:** No existing rows in `timetable`, `sessions`, `attendances`, or `holidays` were modified or deleted.

## 2. Rollback Instructions

1. Unmount `router.use('/timetable', require('../api/v1/admin/timetable'))` in `routes/management.js` if reverting to legacy UI.
2. All 7 newly created collections are cleanly isolated and can be dropped without affecting legacy `timetable` or `sessions` collections.
