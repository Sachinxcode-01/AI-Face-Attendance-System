# SMARTFACE STUDENT ENROLMENT & PROGRESSION — ARCHITECTURE

## 1. Identity vs. Enrolment Separation

```text
User (Permanent SmartFace Identity: email, password/OAuth, MFA, college_id, institutions[])
 ├── StudentAdmission (Admission intake workflow + eligibility verification + invite)
 ├── StudentIdentifierRecord[] (Versioned admission_number, registration_number, roll_number)
 ├── AcademicEnrolment[] (Sequential per-term/programme history — NEVER overwritten)
 │    ├── SectionAssignment[] (Effective-dated section placements)
 │    └── SubjectRegistration[] (Compulsory/elective/lab/repeat/additional offerings)
 ├── AcademicTransfer[] (Section / Department / Programme / Campus transitions + impact snapshots)
 ├── AcademicProgression[] (Semester promotion & repeat batches with idempotency_key & retry)
 ├── AcademicHold[] (Operation-scoped administrative / review restrictions)
 ├── ProgrammeCompletion (Approved completion vs formally confirmed graduation + alumni access)
 └── Attendance[] (Immutable per-session attendance logs anchored to original offering/semester)
```

## 2. Backend Module Layout (`backend/api/src/modules/enrolment/`)

| Module File | Ownership |
| :--- | :--- |
| `enrolment.helpers.js` | Tenant resolution, atomic seat reservation/release, active snapshot projection onto `User`, audit & domain events |
| `enrolment.admissions.js` | Admission CRUD, eligibility verification, approval/rejection/cancel/archive/restore, invitation trigger |
| `enrolment.identifiers.js` | Institutional pattern settings, atomic `IdentifierCounter` allocation, conflict check, bulk roll allocator, export |
| `enrolment.lifecycle.js` | Enrolment CRUD/lifecycle, section placement, subject registration, academic holds |
| `enrolment.transfers.js` | Transfer impact preview, future scheduling, approval/execution re-validation, department/programme/campus transitions |
| `enrolment.progression.js` | Progression eligibility validation, bulk idempotent promotion, partial failure & retry, repeat semesters |
| `enrolment.exit-completion.js` | Withdrawal, temporary break, re-admission, completion/graduation, student academic timeline, dashboard, validation scan |
| `enrolment.import-export.js` | Relationship-validated bulk CSV import preview/confirm and formula-escaped CSV export |
| `enrolment.eligibility.js` | Real-time attendance eligibility gate invoked by student QR/face/kiosk and teacher roster/manual flows |

## 3. Frontend Module Layout (`portal/src/features/admin/enrolment/`)

- `api/enrolment.api.ts` & `types/enrolment.types.ts`
- `components/enrolment-console.tsx` (embedded inside `/admin/students` preserving existing registry view & SmartFace dark glass design)
- `components/enrolment-dashboard.tsx`, `admissions-panel.tsx`, `enrolments-panel.tsx`, `identifiers-panel.tsx`, `transfers-progression-panel.tsx`, `holds-completion-panel.tsx`, `student-history-modal.tsx`
