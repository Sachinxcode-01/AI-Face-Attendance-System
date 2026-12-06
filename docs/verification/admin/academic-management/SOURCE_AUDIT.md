# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — SOURCE CODE AUDIT

**Audit Date:** 2026-12-06  
**Scope:** `portal/src/app/admin/academics/page.tsx`, `portal/src/features/admin/academics/**`, `backend/api/src/modules/academics/**`, `backend/api/src/api/v1/admin/academics/**`, `routes/academic.js`, `routes/adminOperations.js`, and MongoDB Mongoose models.

---

## 1. Confirmed Defects & Gaps Identified Before Implementation

| ID | Component | Initial Classification | Defect / Gap Description | Remediation Implemented | Post-Fix Status |
| :--- | :--- | :---: | :--- | :--- | :---: |
| **ACA-AUD-01** | Campus Entity (`College.campuses`) | `PARTIAL` | Campuses existed only as raw strings (`['Main Campus']`); lacked campus code, address, coordinator, timezone, facilities, dependency validation, and archive/restore lifecycle. | Created first-class `Campus.js` model, relationship checks, dependency inspection, and parameterized v1 API/UI panels. | `VERIFIED` |
| **ACA-AUD-02** | Curriculum Versioning | `MISSING` | Programmes/Courses lacked curriculum drafts, subject placement, credits/hours, validation, immutable published versions, or draft duplication. | Created `Curriculum.js` (`draft|validated|published|archived`), enforced immutability (`409`) once published, and added `duplicate` draft workflow. | `VERIFIED` |
| **ACA-AUD-03** | Subject Offerings vs Catalogue Subjects | `MISSING` | Catalogue `Subject` was not separated from term/section-specific offerings with teacher assignments and policy version locks. | Created `SubjectOffering.js` linking `subject_id`, `programme_id`, `term_id`, `section_id`, `curriculum_id`, `teacher_email`, and policy version. | `VERIFIED` |
| **ACA-AUD-04** | Classrooms & Laboratories | `MISSING` | `Section.classroom` and `Timetable.room` accepted free-text strings; no facility capacity, availability status (`under_maintenance`), or booking conflict enforcement existed. | Created `Classroom.js`, wired `POST /academic/timetable` to reject `under_maintenance`/`inactive` rooms (`409 Conflict`), and surfaced issues in Validation Centre. | `VERIFIED` |
| **ACA-AUD-05** | Academic Terms & Cohorts | `PARTIAL` / `MISSING` | Terms lived inside `College.academic_terms[]` without `programme_id`, term closure dependency guards, or cohort tracking (`AcademicCohort`). | Created `AcademicTerm.js` (with `409` open session/leave/dispute closure guard) and `AcademicCohort.js`. | `VERIFIED` |
| **ACA-AUD-06** | Academic Calendar Events | `MISSING` | Only `Holiday.js` existed; no draft/publish calendar workflow for teaching days, exams, opening/closing, timetable exceptions, or campus/dept scope. | Created `AcademicCalendarEvent.js` syncing published holidays cleanly with `Holiday.js`, cache invalidation, and real-time domain events. | `VERIFIED` |
| **ACA-AUD-07** | Validation Centre, Dependent Dropdowns, Import/Export | `MISSING` | No validation engine for misconfigured offerings/rooms/dates, no cascading hierarchy selector endpoint, and no academic CSV import/export service. | Created `academics.validation.js`, `academics.relationships.js` (`GET /hierarchy-options`), and `academics.import-export.service.js` with formula neutralization. | `VERIFIED` |
| **ACA-AUD-08** | Duplicate Route Protection (`users.admin.routes.js`) | `BROKEN` (Minor) | Legacy `/dependencies/:type/:id` handler coexisted after adding upgraded `academicsModule.inspectAcademicDependencies` handler. | Removed duplicate route handler cleanly while preserving single unified endpoint for all User & Academic dependency types. | `VERIFIED` |
| **ACA-AUD-09** | Flexible Subject Categories (`Subject.js`) | `PARTIAL` | Rigid 6-value enum prevented institutional custom categories (e.g., `tutorial`, `honours`). | Changed `Subject.category` to flexible trimmed string with `'core'` default plus `description`, `theory_hours`, `practical_hours`, and `applicable_programmes`. | `VERIFIED` |
