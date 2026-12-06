# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — DATABASE SCHEMA & INDEX REPORT

All schema updates remain backward-compatible with existing institutional documents and use `returnDocument: 'after'` for new update queries.

## 1. Newly Created Mongoose Collections (`backend/api/src/models/`)

| Model | Collection | Key Indexes & Constraints |
| :--- | :--- | :--- |
| `Campus.js` | `campuses` | `{ college_id: 1, code: 1 } (unique)`, `{ college_id: 1, status: 1 }` |
| `Curriculum.js` | `curricula` | `{ college_id: 1, programme_id: 1, version_label: 1 } (unique)`, `status` |
| `SubjectOffering.js` | `subject_offerings` | `{ college_id: 1, subject_id: 1, term_id: 1, section_id: 1 }`, `teacher_email`, `status` |
| `Classroom.js` | `classrooms` | `{ college_id: 1, room_number: 1 } (unique)`, `campus_id`, `availability` |
| `AcademicCohort.js` | `academic_cohorts` | `{ college_id: 1, code: 1 } (unique)`, `programme_id`, `status` |
| `AcademicTerm.js` | `academic_terms` | `{ college_id: 1, academic_year: 1, name: 1 }`, `academic_year_id`, `programme_id`, `status` |
| `AcademicCalendarEvent.js` | `academic_calendar_events` | `{ college_id: 1, start_date: 1, status: 1 }`, `category` |

---

## 2. Upgraded Existing Schemas & Non-Destructive Compatibility

- `Department.js`: added `campus_id`, `effective_date`, `version` (`return` compatible defaults).
- `Course.js`: added `qualification_type`, `curriculum_version`, `applicable_campuses`, `admission_eligibility`, `version`.
- `Subject.js`: relaxed `category` from fixed enum to flexible trimmed string (`default: 'core'`), added `description`, `theory_hours`, `practical_hours`, `applicable_programmes`, `version`.
- `Section.js`: added `code`, `campus_id`, `classroom_id`, `cohort_id`, `term_id`, `version`.
- `Holiday.js` & `AcademicYear.js`: added `campus_id`, `department_id`, `type`, `is_recurring`, `affects_attendance`, `status`, and optimistic concurrency `version`.
- No destructive collection drops or automated production data migrations are executed at startup.
