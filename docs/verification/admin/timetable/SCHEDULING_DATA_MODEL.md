# SCHEDULING ENGINE DATA MODEL

| Model (`backend/api/src/models/`) | Collection | Purpose | Key Unique / Compound Indexes |
| :--- | :--- | :--- | :--- |
| `TimeSlot` | `time_slots` | Configurable institutional teaching/break/lab periods | `{ college_id: 1, campus_id: 1, status: 1, start_minutes: 1 }` |
| `TimetableVersion` | `timetable_versions` | Draft, validated, published, and superseded schedule containers | `{ college_id: 1, status: 1, term_id: 1, section_id: 1 }`, `{ college_id: 1, department_id: 1, academic_year: 1, version_number: -1 }` |
| `RecurringScheduleRule` | `recurring_schedule_rules` | Weekly/daily/alternate-week rules with batch & lock flags | `{ college_id: 1, timetable_version_id: 1, status: 1 }`, `{ college_id: 1, teacher_email: 1, status: 1 }`, `{ college_id: 1, room: 1, status: 1 }` |
| `ScheduledOccurrence` | `scheduled_occurrences` | Dated class instances synced on publication | Unique `{ college_id: 1, occurrence_key: 1 }`; Unique partial `{ college_id: 1, room: 1, date: 1, start_time: 1 }` & `{ college_id: 1, teacher_email: 1, date: 1, start_time: 1 }` on active statuses |
| `ScheduleException` | `schedule_exceptions` | Immutable exception trail (`before`/`after` snapshots & reason) | `{ college_id: 1, created_at: -1 }`, `{ college_id: 1, occurrence_id: 1 }` |
| `SchedulingConstraint` | `scheduling_constraints` | Tenant configurable hard rules & soft optimization weights | `{ college_id: 1, status: 1 }` |
| `GenerationJob` | `scheduling_generation_jobs` | Solver progress, feasibility shortages & ranked candidates | `{ college_id: 1, created_at: -1 }`, `{ college_id: 1, status: 1 }` |
| `Timetable` *(extended)* | `timetable` | Synced weekly view for existing Student/Teacher/Parent/Mobile APIs | Added optional `timetable_version_id`, `rule_id`, `batch_group`, `locked`, `classroom_id`, `term_id`, `department_id`, `programme_id`, `superseded` enum |
| `Session` *(extended)* | `sessions` | Attendance conduct record preserving version context | Added `timetable_version_id`, `occurrence_id`, `is_makeup`, `original_cancelled_occurrence_id` |
