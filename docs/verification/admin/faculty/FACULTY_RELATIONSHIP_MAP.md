# FACULTY ENTITY RELATIONSHIP MAP

---

## 1. Authoritative Schema Graph

```text
College (college_id)
 ├── User (role ∈ ['teacher','hod'], permanent identity, account_status)
 │    ├── 0..N ─▶ FacultyDepartmentAssignment (department_id, campus_id, is_primary, role_type ∈ ['member','hod','acting_hod'])
 │    ├── 0..N ─▶ FacultySubjectEligibility (subject_id, is_exceptional, status)
 │    ├── 0..N ─▶ FacultyTeachingAssignment (department_id, programme_id, subject_id, subject_offering_id, section_id, term_id, responsibility, previous_assignment_id)
 │    ├── 0..1 ─▶ FacultyAvailability (working_days[], available_slots[], unavailable_slots[], exceptions[], history[])
 │    ├── 0..N ─▶ FacultySubstitution (as original_faculty_id OR substitute_faculty_id, linked to subject_offering_id, section_id, timetable_slot_id, session_id)
 │    └── 0..N ─▶ FacultyTransfer (from_department_id -> to_department_id, from_campus_id -> to_campus_id, impact_snapshot)
 ├── FacultyWorkloadPolicy (college_id, optional department_id, faculty_category, limits & weights, status)
 ├── Timetable (college_id str, teacher_email, day, time, session_type, is_cancelled, status)
 └── Session (college_id str, teacher_id email, subject, duration_minutes, status, is_active)
```

---

## 2. Cross-Collection Validation & Referential Rules

1. **Tenant Ownership Validation (`assertFacultyInTenant` & `validateRelationshipRefs`):**
   - Every assignment, eligibility, availability, substitution, and transfer validates `isSameTenant(tenant, faculty)` and requires a teaching role (`teacher`, `hod`).
   - All hierarchy IDs (`campus_id`, `department_id`, `programme_id`, `subject_id`, `section_id`, `term_id`) are verified via `academics.relationships.validateRelationshipRefs`.
2. **Account Status Enforcement:**
   - Faculty with `account_status !== 'active'` are blocked (`409 Conflict`) from receiving department appointments, teaching assignments, or substitute bookings.
   - `evaluateFacultySessionAuthority` additionally blocks non-active faculty accounts (`403`) during runtime session startup.
3. **Head of Department (HOD) Integrity:**
   - Appointing `role_type: 'hod'` or `'acting_hod'` updates `Department.hod_email` only when the appointment is active (`status === 'active'`), while emitting `DOMAIN_EVENTS.FACULTY_HOD_ASSIGNED` for both active and scheduled appointments.
   - Crucially, `assignDepartment` **never elevates `User.role`** to `admin` or `super_admin` (verified at line 101 of `faculty.assignments.js` and tested in `test_faculty_management_enterprise.js`).
4. **Replacement Chain Provenance:**
   - `transitionAssignment(..., 'replace')` creates a new `FacultyTeachingAssignment` pointing back via `previous_assignment_id` and `replaced_faculty_email` before marking the prior record `replaced`.
