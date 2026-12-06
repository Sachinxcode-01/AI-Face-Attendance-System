# DATABASE SCHEMA & MIGRATION REPORT

## 1. New MongoDB Collections & Indexes Created

| Collection | Mongoose Model | Critical Constraints & Indexes |
| :--- | :--- | :--- |
| `student_admissions` | `StudentAdmission.js` | Partial unique index `{ college_id: 1, admission_number: 1 }` (`$gt: ''`), lookup `{ college_id: 1, student_user_id: 1, status: 1 }` |
| `academic_enrolments` | `AcademicEnrolment.js` | Partial unique indexes preventing duplicate active/pending/hold/break enrolments per `(college_id, student_user_id, term_id)` and per `(college_id, student_user_id, programme_id, semester_number, academic_year)`, plus unique active `(college_id, roll_number, academic_year)` |
| `section_assignments` | `SectionAssignment.js` | `{ college_id: 1, section_id: 1, status: 1 }`, `{ enrolment_id: 1, effective_from: -1 }` |
| `subject_registrations` | `SubjectRegistration.js` | Partial unique active index `{ college_id: 1, enrolment_id: 1, offering_id: 1 }` where `status: 'active'` |
| `academic_transfers` | `AcademicTransfer.js` | `{ college_id: 1, student_user_id: 1, created_at: -1 }`, `{ college_id: 1, status: 1, effective_date: 1 }` |
| `academic_progressions` | `AcademicProgression.js` | Partial unique `{ college_id: 1, idempotency_key: 1 }` preventing duplicate batch execution |
| `academic_holds` | `AcademicHold.js` | `{ college_id: 1, student_user_id: 1, status: 1 }` |
| `programme_completions` | `ProgrammeCompletion.js` | Partial unique `{ college_id: 1, student_user_id: 1, programme_id: 1 }` |
| `student_identifier_records` | `StudentIdentifierRecord.js` | Partial unique `{ college_id: 1, identifier_type: 1, identifier_value: 1 }` where `is_current: true` |
| `identifier_counters` | `IdentifierCounter.js` | Atomic `$inc` sequence documents keyed by `${collegeId}:${type}:${scope}` |

## 2. Existing Schema Extensions (Additive & Backward-Compatible)

- `Section.js`: added `enrolled_count: { type: Number, default: 0, min: 0 }` for atomic seat reservations.
- `College.js`: added `enrolment_policy` (`admission_pattern`, `registration_pattern`, `roll_pattern`, `sequence_padding`, `allow_multiple_active_enrolments`, `require_progression_approval`, `break_exempts_attendance`).

## 3. Rollback Plan

All schema extensions use optional fields with defaults and separate new collections. Reverting the commit leaves existing `users`, `attendance`, `sessions`, and `academics` collections completely untouched.
