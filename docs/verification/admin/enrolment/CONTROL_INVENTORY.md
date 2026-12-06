# ADMIN ENROLMENT UI CONTROL INVENTORY

| Tab / Surface | Control / Action | Backend Endpoint | Verification Status |
| :--- | :--- | :--- | :---: |
| `Student Registry` Tab | Existing student table, search, filters, edit, suspend, archive/delete dependency modal | `/api/v1/admin/users*` | `VERIFIED` |
| `Lifecycle Overview` Tab | 12 live metric cards (clickable queue navigation) + Validation issues panel | `GET /enrolment/dashboard`, `GET /enrolment/validation` | `VERIFIED` |
| `Admissions` Tab | Dependent selector intake form, Verify Eligibility, Approve & Invite, Reject, Archive/Restore, CSV Export | `/enrolment/admissions*` | `VERIFIED` |
| `Enrolments & Subjects` Tab | Cascading hierarchy filter, Create/Activate/Hold/Archive/Restore, Section Allocation, Subject Offerings registration/drop, Bulk Roll Allocate, CSV Import & Export | `/enrolment/enrolments*`, `/assign-section`, `/register-subject`, `/import/*` | `VERIFIED` |
| `Identifiers & Roll Nos` Tab | Configurable regex/token pattern form, Preview Next N, Manual/Sequential assignment, Bulk Allocate Missing, Export | `/enrolment/identifiers/*` | `VERIFIED` |
| `Transfers & Progression` Tab | Transfer Impact Preview + Confirm/Execute, Semester Promotion & Repeat Preview/Batch Execute/Retry Failed | `/enrolment/transfers/*`, `/enrolment/progression/*` | `VERIFIED` |
| `Holds, Exit & Completion` Tab | Apply/Resolve Academic Holds, Withdraw, Start/End Break, Re-admit, Record Completion & Graduation + CSV Export | `/enrolment/holds*`, `/withdraw`, `/break`, `/readmit`, `/completion/*` | `VERIFIED` |
| `Timeline Modal` | Chronological history across all lifecycle collections + live attendance summary | `GET /enrolment/students/:id/history` | `VERIFIED` |
