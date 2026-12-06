# SCHEDULING CONSTRAINT SPECIFICATION

**Authoritative Profile Store:** `SchedulingConstraint` (`scheduling_constraints`), evaluated uniformly by `validateProposedRule`, `detectVersionConflicts`, and `solveWithBacktracking`.

---

## 1. Hard Constraints (Blocking Publication & Mutation)

| Rule Key | Default | Enforced Behaviour |
| :--- | :---: | :--- |
| `enforce_faculty_overlap` | `true` | Blocks a faculty member from teaching overlapping `[startMinutes, endMinutes + buffer]` intervals across the same version and any concurrent published versions (`409`). |
| `enforce_room_overlap` | `true` | Blocks incompatible simultaneous reservations of any classroom or laboratory (`409`). |
| `enforce_section_overlap` | `true` | Blocks same section overlaps while allowing distinct `batch_group` splits (e.g., `Batch 1` & `Batch 2`) across parallel rooms (`409` / `201`). |
| `enforce_faculty_availability` | `true` | Enforces `FacultyAvailability.working_days` and `unavailable_slots` (`409`). |
| `enforce_workload_limit` | `true` | Calls `calculateFacultyWorkload` and rejects additions exceeding `FacultyWorkloadPolicy.max_weekly_hours` (`409`). |
| `enforce_room_capacity` | `true` | Rejects rooms whose `capacity < active section enrolment count` (`409`). |
| `enforce_lab_facility` | `true` | Requires `Classroom.category === 'laboratory'` for `'lab'` and `'practical'` sessions (`409`). |
| `respect_holidays` | `true` | Marks single-date rules on holidays as `holiday_conflict` and sets occurrence status `'holiday_skipped'` during materialization. |
| `respect_locked_schedules` | `true` | Prevents solver relocation or un-unlocked edits of `locked: true` rules (`409`). |
| `transition_buffer_minutes` | `0` (`0..60`) | Expands interval overlap checks by `buffer` minutes between consecutive sessions. |

---

## 2. Soft Optimization Preferences & Quality Calculation

Weights (`0..10` integer scale) configure candidate prioritization in `timetable.solver.js` without falsely invalidating feasible schedules:
- `minimise_student_gaps`, `minimise_faculty_gaps`, `distribute_across_week`, `avoid_consecutive_lectures`, `classroom_stability`, `prefer_morning_labs`, `max_consecutive_hours`.
- Explainable quality metrics computed directly from solution geometry (`evaluateCandidateMetrics` & `evaluateVersionQuality`): `hard_violations`, `coverage_pct`, `student_gaps`, `faculty_gaps`, `assigned_count`, `unassigned_count`, and `preference_score`.
