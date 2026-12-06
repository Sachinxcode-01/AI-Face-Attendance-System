# STUDENT IDENTIFIER POLICY & ALLOCATION

## 1. Identifier Separation

| Identifier | Mutability | Scope & Constraints |
| :--- | :--- | :--- |
| `User._id` | Immutable | Permanent global SmartFace identity |
| `admission_number` | Institutional | Unique per `college_id` (partial unique index on `StudentAdmission` & `StudentIdentifierRecord`) |
| `registration_number` (`usn`) | Institutional | Unique per `college_id` across active `StudentIdentifierRecord` |
| `roll_number` | Term / Section | Unique per `(college_id, academic_year, roll_number)` among active enrolments; never used as PK and never rewrites historical attendance ownership |
| `AcademicEnrolment._id` | Immutable per term | Identifies each specific term enrolment attempt |

## 2. Configurable Patterns & Atomic Counters

- Patterns are stored per college in `College.enrolment_policy` (`admission_pattern`, `registration_pattern`, `roll_pattern`, `sequence_padding`). Supported tokens: `{PROG}`, `{YEAR}`, `{YY}`, `{SEC}`, `{SEQ}`.
- Atomic allocation uses `IdentifierCounter.findOneAndUpdate(..., { $inc: { seq: 1 } }, { upsert: true })` followed by uniqueness check so concurrent requests (`Promise.all`) never assign duplicate numbers.
- Leaving or transferring out of a section never renumbers existing enrolled students.
