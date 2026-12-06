# WORKLOAD POLICY MATRIX

**Model:** `FacultyWorkloadPolicy` (`faculty_workload_policies`)  
**Policy Resolution:** `resolveApplicablePolicy(collegeId, departmentId)` in `backend/api/src/modules/faculty/faculty.workload.js`.

---

## 1. Precedence & Fallback Rules

1. Department-specific published policy (`status === 'published'` & matching `department_id`), sorted newest `published_at` first.
2. Institution-wide published policy (`status === 'published'` & `department_id === null`).
3. Immutable safe fallback `DEFAULT_WORKLOAD_POLICY` when no published policy exists for the institution.

---

## 2. Configurable Parameters & Validated Bounds

| Parameter | Schema Default | Allowed Range / Validation | Enforcement Effect |
| :--- | :---: | :--- | :--- |
| `faculty_category` | `'all'` | `'all'`, `'regular'`, `'part_time'`, `'visiting'` | Policy segmentation by appointment category. |
| `min_weekly_hours` | `4` | `0 <= min <= standard <= max` (max `40`) | Flags `under_minimum` in workload summary and dashboard `under_workload_minimum`. |
| `standard_weekly_hours` | `16` | `1..60`, must be `>= min` and `<= max` | Baseline institutional teaching expectation. |
| `max_weekly_hours` | `22` | `1..70`, must be `>= standard` | Enforced strictly in `createAssignment` (`409 Conflict` when `total_committed_hours + weeklyH > max_weekly_hours` without explicit override) and scanned by `detectFacultyConflicts` (`max_workload_violation`). |
| `daily_limit_hours` | `6` | `1..14` | Compared against `daily_max_scheduled_hours` in `detectFacultyConflicts` (`daily_limit_violation`). |
| `max_consecutive_hours` | `3` | `1..8` | Stored constraint on continuous block allocation. |
| `theory_weight` | `1.0` | `0.25..3` | Multiplier applied to lecture/theory timetable minutes in `calculateFacultyWorkload`. |
| `practical_weight` | `1.0` | `0.25..3` | Multiplier applied to `lab`/`practical` timetable minutes in `calculateFacultyWorkload`. |
| `admin_responsibility_hours` | `2` | `0..20` | Weekly workload allowance credited per active coordinator duty and active HOD appointment. |
| `substitute_counts_toward_limit` | `true` | `boolean` | Determines whether approved/recent substitute hours add into `scheduled_teaching_hours` and cap checks. |
| `status` | `'draft'` | `'draft'`, `'validated'`, `'published'`, `'archived'` | Only `'published'` policies take effect during assignment validation and conflict scanning. |
