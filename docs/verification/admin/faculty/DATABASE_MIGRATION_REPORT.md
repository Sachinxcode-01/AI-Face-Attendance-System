# DATABASE MIGRATION & INDEX REPORT

---

## 1. Newly Introduced Collections & Schema Indexes

| Mongoose Model | Collection Name | Key Indexes Defined | Legacy Impact |
| :--- | :--- | :--- | :--- |
| `FacultyDepartmentAssignment` | `faculty_department_assignments` | Unique partial index `{ college_id: 1, faculty_user_id: 1, department_id: 1, role_type: 1 }` on `status ∈ ['active', 'scheduled']`; compound `{ college_id: 1, department_id: 1, status: 1 }` | Safe additive collection; `User.department` synchronized on primary changes. |
| `FacultySubjectEligibility` | `faculty_subject_eligibility` | Unique partial index `{ college_id: 1, faculty_user_id: 1, subject_id: 1 }` on `status === 'active'` | Safe additive collection; enforced automatically when eligibility entries exist for a subject. |
| `FacultyTeachingAssignment` | `faculty_teaching_assignments` | `{ college_id: 1, faculty_user_id: 1, status: 1 }` and `{ college_id: 1, subject_offering_id: 1, status: 1 }` | Safe additive collection; legacy `User.assigned_subjects` / `assigned_sections` remain synced. |
| `FacultyAvailability` | `faculty_availability` | Unique `{ college_id: 1, faculty_user_id: 1 }` | Stores `working_days[]`, `available_slots[]`, `unavailable_slots[]`, `exceptions[]`, and append-only `history[]`. |
| `FacultyWorkloadPolicy` | `faculty_workload_policies` | `{ college_id: 1, department_id: 1, faculty_category: 1, status: 1 }` | Falls back cleanly to `DEFAULT_WORKLOAD_POLICY` when unconfigured. |
| `FacultySubstitution` | `faculty_substitutions` | `{ college_id: 1, substitute_faculty_id: 1, substitute_date: 1, status: 1 }` | Preserves `original_faculty_id` vs `substitute_faculty_id` separation without mutating base assignments. |
| `FacultyTransfer` | `faculty_transfers` | `{ college_id: 1, faculty_user_id: 1, created_at: -1 }` | Stores pre-execution `impact_snapshot` and actor trail. |

---

## 2. Backward Compatibility Notes

- Zero destructive migrations were executed against existing `users`, `timetables`, `sessions`, or `attendances` documents.
- `migrations/002_faculty_partial_unique_indexes.js` (`npm run migrate`) creates the partial unique indexes for `FacultyDepartmentAssignment` (`faculty_department_assignments`) and `FacultySubjectEligibility` (`faculty_subject_eligibility`) ahead of application writes on fresh/empty databases, and `connectDB()` awaits `createIndexes()` for both models upon connecting.
- `evaluateFacultySessionAuthority` intentionally falls back (`legacyFallback: true`) only when a teacher account has zero `FacultyTeachingAssignment` and zero `FacultySubstitution` documents, preventing regressions in existing unit tests (`test_teacher_lifecycle_qr.js`, etc.).
