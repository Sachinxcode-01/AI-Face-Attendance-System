# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — ENTITY RELATIONSHIPS

Enforced server-side by `backend/api/src/modules/academics/academics.relationships.js` (`validateRelationshipRefs`).

## 1. Hierarchical & Many-to-Many Graph

```text
College (college_id)
├── Campus (college_id, code [unique/college])
│   ├── Classroom / Lab (campus_id, room_number [unique/college], availability)
│   └── Department (campus_id, code [unique/college], hod_email)
│       ├── Programme / Course (department_id, code [unique/dept], duration_years, total_semesters)
│       │   ├── Curriculum (programme_id, version_label [unique], subjects[], status)
│       │   ├── AcademicCohort (programme_id, curriculum_id, term_id, admission_year..completion)
│       │   └── Section (course_id, term_id, cohort_id, classroom_id, semester, academic_year)
│       └── Subject (college_id, department_id, course_id, applicable_programmes[], credits)
├── AcademicYear (college_id, name [unique/college], start_date < end_date)
│   └── AcademicTerm (academic_year_id, programme_id, curriculum_id, term_number, start_date..end_date)
├── SubjectOffering (subject_id, programme_id, academic_year_id, term_id, section_id, teacher_email, policy_version)
└── AcademicCalendarEvent (college_id, campus_id, department_id, programme_id, category, status)
    └── Syncs Holiday (title, date, college_id, affects_attendance)
```

---

## 2. Validated Referential & Policy Invariants

1. **Tenant Ownership Verification**: Every reference submitted (`campus_id`, `department_id`, `programme_id`, `curriculum_id`, `subject_id`, `section_id`, `classroom_id`, `academic_year_id`, `term_id`, `cohort_id`) is verified against the caller's `college_id` (cross-tenant IDs return `403 Forbidden`).
2. **Active Status Eligibility**: Archived departments, programmes, subjects, sections, or inactive campuses (`status !== 'active'`) cannot be attached as parents to new entities (`400 Bad Request`).
3. **Facility Cross-Campus & Availability Check**: Classrooms must belong to the same campus when `campus_id` is specified and be `availability === 'available'` (`under_maintenance` / `inactive` returns `409 Conflict` in both `validateRelationshipRefs` and `POST /academic/timetable`).
4. **Faculty Membership Check**: `teacher_email`, `hod_email`, and `coordinator_email` must resolve to an active institutional faculty/admin account belonging to the same college (`400`/`403`).
5. **Curriculum ↔ Programme Lock**: Assigning a `curriculum_id` to an offering or cohort validates `Curriculum.programme_id === programme_id`.
