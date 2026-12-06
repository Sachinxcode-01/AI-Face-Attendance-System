# ADMISSION WORKFLOW SPECIFICATION

1. **Identity Selection / Creation:** Administrator either selects an existing `student` account in the institution or creates a new pending `User` identity (`account_status: 'pending'`), preventing unrestricted access prior to approval.
2. **Academic & Tenant Validation:** `validateRelationshipRefs` verifies campus, department, programme, curriculum, cohort, and optional section belong to the caller's institution and are active.
3. **Duplicate Prevention:** Duplicate non-rejected/non-cancelled admissions for the same student and programme return `409 Conflict`; duplicate `admission_number` returns `409`.
4. **Sequential Numbering:** When `admission_number` is omitted, `allocateSequentialUnique` generates a collision-free institutional number using `IdentifierCounter`.
5. **Eligibility Verification & Approval:** `verify` sets `eligibility_verified = true`. `approve` requires `eligibility_verified`, reserves any initial `Section` seat atomically, creates the initial `active` `AcademicEnrolment` + `SectionAssignment`, triggers `Invitation` delivery where needed, activates institutional membership, and emits `student.admitted`.
6. **Rejection, Cancellation, Archive & Restore:** Draft/pending admissions can be `rejected` or `cancelled`. Admissions without active enrolments can be `archived` and later `restored`.
