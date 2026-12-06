# SUBSTITUTE & REPLACEMENT WORKFLOW SPECIFICATION

**Modules:** `backend/api/src/modules/faculty/faculty.substitutions.js`, `faculty.assignments.js`, `faculty.authorization.js`, and `portal/src/features/admin/faculty/components/{assignments-panel.tsx,substitutes-transfers-panel.tsx}`.

---

## 1. Temporary Substitute Teacher Flow

1. **Preview Compatibility (`POST /api/v1/admin/faculty/substitutions/preview`):**
   - Verifies both `original_faculty_id` and `substitute_faculty_id` exist in the same tenant with teaching roles (`teacher`/`hod`).
   - Enforces `original !== substitute` (`400`) and `substitute.account_status === 'active'` (`409`).
   - Checks three conflict sources for the target `substitute_date` and `[start_time, end_time]`:
     - Substitute's own non-cancelled `Timetable` classes on that weekday.
     - Existing active/approved/scheduled `FacultySubstitution` bookings on that exact date.
     - Configured `FacultyAvailability.working_days` and unavailability `exceptions[]`.
   - Computes substitute's live `remaining_scheduled_capacity` via `calculateFacultyWorkload`.
2. **Confirm & Schedule (`POST /api/v1/admin/faculty/substitutions/confirm`):**
   - Requires explicit `reason` and `subject_name`. Re-runs `previewSubstitution`; rejects conflicts with `409 Conflict` unless `override_conflicts` is specified.
   - Assigns `'scheduled'` when `substitute_date` is after today (UTC date), `'approved'` when today/current, or `'pending'` when `approve === false`.
   - **Never mutates** the original faculty member's `FacultyTeachingAssignment` records.
   - Emits `FACULTY_SUBSTITUTE_ASSIGNED` and records a `FACULTY_SUBSTITUTION_CREATED` audit log.
3. **Lifecycle Transitions & Real-Time Authority Revocation:**
   - Supports `approve`, `complete`, `cancel`, and `reject` via `POST /api/v1/admin/faculty/substitutions/:id/:action`.
   - `evaluateFacultySessionAuthority` (`POST /api/sessions/start`) allows the substitute to start attendance sessions **only** when `status ∈ ['approved', 'scheduled', 'active']` and `substitute_date` matches today's UTC date (`200`). Cancelling or rejecting immediately revokes session creation (`403`).

---

## 2. Permanent Faculty Replacement & Transfer Flows

- **Assignment Replacement (`POST /api/v1/admin/faculty/assignments/:id/replace`):** Validates assignment dependencies (`getAssignmentDependencies`), creates a linked replacement `FacultyTeachingAssignment` (`assignment_type: 'replacement'`, `previous_assignment_id`, `replaced_faculty_email`), transitions the outgoing record to `'replaced'`, updates `User` snapshots for both faculty, preserves conducted sessions/attendance, and emits `FACULTY_REPLACEMENT_COMPLETED`.
- **Department / Campus Transfer (`POST /api/v1/admin/faculty/transfers/{preview,confirm}`):** Previews active teaching duties and published timetable slot count as impact warnings, creates an auditable `FacultyTransfer` (`scheduled` if future `effective_date`, `executed` otherwise), transitions the prior primary `FacultyDepartmentAssignment` to `'transferred'`, creates the new primary `'active'` department assignment, re-syncs `User.department`, and preserves all historical assignments and sessions.
