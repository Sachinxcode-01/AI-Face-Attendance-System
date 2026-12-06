# ENROLMENT API INVENTORY (`/api/v1/admin/enrolment` & `/management/enrolment`)

| Method | Path | Required Permission | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/dashboard` | `enrolments:read` | Live admission, enrolment, hold, transfer, completion & seat utilisation counts |
| `GET` | `/validation` | `enrolments:read` | Non-destructive academic integrity validation scan |
| `GET` | `/students/:id/history` | `enrolments:read` | Authoritative student academic profile & chronological timeline |
| `GET`, `POST`, `PATCH`, `POST /:id/:act`, `GET /export` | `/admissions*` | `admissions:read/create/update/approve`, `enrolments:export` | Complete admission lifecycle & export |
| `GET/PATCH /policy`, `POST /preview`, `GET /check`, `POST /assign`, `POST /bulk-allocate`, `GET /history`, `GET /export` | `/identifiers*` | `enrolments:read`, `identifiers:assign`, `enrolments:export` | Configurable pattern settings, atomic counters, assignment & audit history |
| `GET`, `POST`, `POST /:id/:act`, `DELETE /:id`, `GET /export` | `/enrolments*` | `enrolments:read/create/update/activate/archive/export` | Authoritative per-term enrolment lifecycle |
| `POST` | `/students/:id/assign-section`, `/sections/bulk-assign` | `sections:assign-student` | Atomic capacity-checked section placement |
| `GET`, `POST` | `/offerings`, `/students/:id/subjects`, `/students/:id/register-subject`, `/registrations/:id/end` | `enrolments:read`, `subjects:register-student` | Subject offering registration & drop/remove |
| `GET`, `POST` | `/transfers`, `/transfers/preview`, `/transfers/confirm`, `/transfers/:id/:act` | `transfers:preview/approve/execute` | Section, department, programme & campus transfer workflow |
| `GET`, `POST` | `/progression`, `/progression/preview`, `/progression/confirm`, `/progression/:batchId/retry`, `/students/:id/repeat-term` | `progression:preview/execute` | Eligibility check, idempotent batch promotion, retry & repeat semester |
| `GET`, `POST` | `/holds`, `/holds/:id/:act` | `enrolments:read`, `academic-holds:manage` | Targeted operational academic holds |
| `POST`, `GET` | `/students/:id/withdraw`, `/students/:id/break`, `/students/:id/readmit`, `/completion`, `/completion/confirm`, `/completion/export` | `enrolments:withdraw/readmit/update`, `completion:approve`, `graduation:record` | Exit, temporary break, re-admission, completion & graduation |
| `GET`, `POST` | `/import/template`, `/import/preview`, `/import/confirm` | `enrolments:import` | Relationship-validated CSV bulk import |
