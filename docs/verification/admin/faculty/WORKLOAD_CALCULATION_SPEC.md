# WORKLOAD CALCULATION SPECIFICATION

**Implementation:** `calculateFacultyWorkload` in `backend/api/src/modules/faculty/faculty.workload.js` and `parseTimeSlotRange` in `backend/api/src/modules/faculty/faculty.helpers.js`.

---

## 1. Deterministic Time Slot Duration Parser (`parseTimeSlotRange`)

- Parses both 24-hour (`"09:00-11:00"`) and 12-hour (`"09:00 AM - 10:30 AM"`) formats using `hh:mm (AM|PM)` conversion to minutes since midnight.
- Computes exact slot length `durationMinutes = endMinutes - startMinutes` (falls back to `60` minutes only when unparseable or invalid `end <= start`).

---

## 2. Workload Breakdown Metrics

For a tenant-validated faculty user (`faculty._id`, `email`), `calculateFacultyWorkload` resolves five live queries in parallel (`FacultyTeachingAssignment`, `Timetable`, `Session`, `FacultySubstitution`, `FacultyDepartmentAssignment`) and resolves the applicable published `FacultyWorkloadPolicy`:

1. **Scheduled Teaching Hours (by weighted timetable slot durations):**
   - Iterates `Timetable` slots (`status ∈ ['draft', 'published']`) matching `teacher_email`.
   - Slots with `is_cancelled === true` are **excluded** from active workload and accumulated separately in `cancelled_scheduled_hours`.
   - `session_type ∈ ['lab', 'practical']` slots accumulate into `practicalMinutes * policy.practical_weight` (`practical_scheduled_hours = +(practicalMinutes / 60).toFixed(2)`).
   - All other non-cancelled slots accumulate into `theoryMinutes * policy.theory_weight` (`theory_scheduled_hours = +(theoryMinutes / 60).toFixed(2)`).
2. **Assigned Weekly Hours:**
   - Sums `a.weekly_hours || (a.theory_hours + a.practical_hours)` over active unexpired `FacultyTeachingAssignment` records (excluding coordinator responsibilities).
3. **Substitute Hours:**
   - Sums `duration_minutes / 60` for non-cancelled `FacultySubstitution` records (`status ∈ ['approved', 'scheduled', 'active']` plus `completed` records within the past 7 days).
   - Included in `scheduled_teaching_hours` when `policy.substitute_counts_toward_limit === true`.
4. **Administrative Responsibility Hours:**
   - Adds `policy.admin_responsibility_hours` for each active coordinator assignment (`class_coordinator`, `assistant_coordinator`, `academic_coordinator`) and once if holding an active `hod` or `acting_hod` department appointment.
5. **Total Committed & Remaining Capacity:**
   - `total_committed_hours = Math.max(scheduledTeachingHours, assignedWeeklyHours) + adminHours`
   - `remaining_scheduled_capacity = Math.max(0, policy.max_weekly_hours - total_committed_hours)`
   - `over_limit = total_committed_hours > policy.max_weekly_hours`
   - `under_minimum = total_committed_hours < policy.min_weekly_hours`
   - `daily_max_scheduled_hours` tracks peak single-day minutes `/ 60`.
6. **Conducted Teaching Hours & Cancelled Tracking:**
   - `conducted_teaching_hours` sums `duration_minutes / 60` over `Session` records excluding `status === 'cancelled'`, `'scheduled'`, and `'ready'`.
   - `cancelled_session_count` separately reports cancelled `Session` documents.
