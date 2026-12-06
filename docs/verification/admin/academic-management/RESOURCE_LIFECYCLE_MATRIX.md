# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — RESOURCE LIFECYCLE MATRIX

Implemented in `backend/api/src/modules/academics/academics.service.js` (`transitionAcademicResource`, `updateAcademicResource`, `deleteAcademicResource`).

| Resource | Supported States | Protected / Immutable Rules | Safe Archive & Delete Conditions |
| :--- | :--- | :--- | :--- |
| **Campus** | `active`, `inactive`, `archived` | Active institutions require coordinator/scope integrity | Archive/Delete blocked (`409`) if active departments, classrooms, students, faculty, devices, or open sessions reference the campus. |
| **Department** | `active`, `inactive`, `archived` | Duplicate `(college_id, code)` rejected (`409`) | Archive/Delete blocked (`409`) if active courses, subjects, students, faculty, or live sessions depend on it. |
| **Programme (`Course`)** | `active`, `inactive`, `archived` | Optimistic concurrency `if_version` (`409`) | Delete blocked (`409`) if subjects, sections, students, curricula, offerings, or cohorts reference it. |
| **Curriculum** | `draft`, `validated`, `published`, `archived` | **Published curricula are immutable (`409` on PATCH)**; `duplicate` creates editable draft copy; cannot publish empty subject list (`400`) | Delete allowed only when `draft` with zero cohorts/offerings; published versions archive safely. |
| **Subject** | `active`, `inactive`, `archived` | Flexible category support; attendance threshold versioned | Delete blocked (`409`) if conducted sessions, timetable slots, or offerings reference it. |
| **Subject Offering** | `draft`, `active`, `closed`, `archived` | Historical attendance records stay tied to their original offering | Closing freezes operational scheduling; delete blocked (`409`) if recorded sessions or timetables exist. |
| **Section** | `active`, `inactive`, `archived` | Unique `(course_id, name, semester, academic_year)` | Delete blocked (`409`) if enrolled students, timetable slots, or active sessions exist. |
| **Classroom / Lab** | `available`, `under_maintenance`, `inactive`, `archived` | `under_maintenance` blocks new `POST /academic/timetable` bookings (`409`) while keeping historical sessions intact | Delete blocked (`409`) if sections, timetables, or active sessions reference the facility. |
| **Academic Year** | `draft`, `scheduled`, `active`, `closed`, `archived` | `end_date > start_date` validated (`400`); activating closes prior `active` year cleanly | Cannot archive while `active`; delete blocked if sections/sessions exist. |
| **Academic Term** | `draft`, `active`, `closing`, `closed`, `archived` | **Close gated by `inspectAcademicDependencies('academic_term')`** (`409` if open sessions, pending leaves, or pending disputes exist) | Draft deletes only when no active sections or offerings are linked. |
| **Academic Cohort** | `active`, `completed`, `closed`, `archived` | Cohort dates never auto-promote students silently | Delete blocked (`409`) if active sections reference cohort. |
| **Calendar / Holiday** | `draft`, `published`, `cancelled`, `archived` | Publishing `category: 'holiday'` syncs `Holiday.js` + invalidates timetable caches; past attendance untouched | Deletable when safe; archive preferred for published calendars. |
