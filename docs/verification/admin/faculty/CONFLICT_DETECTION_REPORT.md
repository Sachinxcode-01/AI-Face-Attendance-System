# CONFLICT DETECTION & PREVENTION REPORT

**Core Engines:** `detectFacultyConflicts`, `recommendFacultyForOffering` (`faculty.workload.js`), `previewSubstitution` (`faculty.substitutions.js`), and `POST /academic/timetable` availability validation (`routes/academic.js`).

---

## 1. Conflict Categories Scanned (`GET /api/v1/admin/faculty/conflicts`)

| Conflict Category | Severity | Detection Logic |
| :--- | :---: | :--- |
| `timetable_double_booking` | `high` | Pairs of non-cancelled `Timetable` slots (`status ∈ ['draft', 'published']`) for the same teacher on the same day with overlapping `[startMinutes, endMinutes]`. |
| `outside_availability_day` | `medium` | Timetable slot scheduled on a day excluded from `FacultyAvailability.working_days`. |
| `unavailable_period_conflict` | `medium` | Timetable slot overlapping a configured `FacultyAvailability.unavailable_slots` window on that day. |
| `max_workload_violation` | `high` | Faculty `total_committed_hours` exceeds applicable `policy.max_weekly_hours`. |
| `daily_limit_violation` | `medium` | Faculty peak single-day scheduled hours (`daily_max_scheduled_hours`) exceeds `policy.daily_limit_hours`. |
| `invalid_effective_date_range` | `high` | Active/scheduled `FacultyTeachingAssignment` with `effective_end_date < effective_start_date`. |
| `inactive_subject_offering` | `medium` | Active/scheduled assignment referencing a `SubjectOffering` whose `status !== 'active'`. |
| `substitute_overlap` | `high` | Two active/approved/scheduled `FacultySubstitution` bookings for the same substitute faculty on the same `substitute_date` with overlapping time windows. |

---

## 2. Synchronous Mutation & Scheduling Prevention Gates

1. **Assignment Eligibility Gate (`createAssignment`):** Rejects with `409 Conflict` when subject eligibility records exist for the target subject and the teacher lacks an active `FacultySubjectEligibility` (unless `allow_exceptional_eligibility` is explicitly supplied).
2. **Workload Cap Gate (`createAssignment`):** Rejects with `409 Conflict` when `workload.total_committed_hours + weeklyH > policy.max_weekly_hours` (unless `override_workload_limit` is supplied).
3. **Duplicate Assignment Gate (`createAssignment`):** Rejects with `409 Conflict` when matching `(faculty_user_id, subject_id, subject_offering_id, section_id, responsibility, lab_group)` already exists in `['active', 'scheduled']`.
4. **Timetable Creation Availability Gate (`POST /academic/timetable`):** Queries `FacultyAvailability` for the scheduled teacher and returns `409 Conflict` when scheduling outside `working_days` or overlapping `unavailable_slots`, prior to existing room/teacher overlap checks.
5. **Explainable Faculty Recommendations (`POST /api/v1/admin/faculty/recommendations`):** Advisory-only (`advisory_only: true`) scorer combining subject eligibility (`+50`), timetable & working-day availability + free capacity (`+30`), and remaining weekly hours (`+0..20`), returning explicit `conflict_summary` strings without auto-committing assignments.
