# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — API INVENTORY

All new endpoints are mounted under both `/api/v1/admin/academics/*` and `/management/academics/*` (`backend/api/src/api/v1/admin/academics/index.js`), while preserving legacy `/management/{departments,courses,subjects,sections,academic-years,semesters,holidays}` and `/academic/timetable*` routes.

**Valid `:resource` values:** `campuses`, `departments`, `programmes`, `courses`, `curricula`, `subjects`, `offerings`, `sections`, `classrooms`, `academic-years`, `terms`, `cohorts`, `calendar`.

| Method | Endpoint | Roles | Behaviour |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/admin/academics/dashboard` | `ADMIN_ROLES` | Live institutional counts across all 12 hierarchy entities + live validation summary |
| `GET` | `/api/v1/admin/academics/hierarchy-options` | `ADMIN_ROLES` | Cascading options filtered by `campus_id`, `department_id`, `programme_id`, `academic_year_id`, `section_id` |
| `GET` | `/api/v1/admin/academics/validation` | `ADMIN_ROLES` | Executes `runAcademicValidation(tenant)` detecting configuration & scheduling defects |
| `GET` | `/api/v1/admin/academics/import/template` | `ADMIN_ROLES` | Downloads CSV template (`type=departments|programmes|subjects|classrooms|sections|offerings|calendar`) |
| `POST` | `/api/v1/admin/academics/import/preview` | `WRITE_ROLES` | Validates rows, detects duplicate codes & missing parents, blocks formula prefixes, returns `failed_rows_csv` |
| `POST` | `/api/v1/admin/academics/import/confirm` | `WRITE_ROLES` | Persists valid rows, reports `partial_success` & exact `errors[]`, logs `ACADEMICS_BULK_IMPORTED` |
| `GET` | `/api/v1/admin/academics/export` | `WRITE_ROLES` | Filtered CSV/Excel (`format=csv|excel`) with `csvCell` formula neutralization & `ACADEMICS_EXPORTED` audit |
| `GET` | `/api/v1/admin/academics/:resource` | `ADMIN_ROLES` | Paginated search (`q`), status & parent filters with populated relationship labels |
| `POST` | `/api/v1/admin/academics/:resource` | `WRITE_ROLES` | Creates resource after `validateRelationshipRefs` tenant/status validation (`201` / `400` / `403` / `409`) |
| `GET` | `/api/v1/admin/academics/:resource/:id` | `ADMIN_ROLES` | Authoritative detail + dependency summary + live department metrics |
| `PATCH` | `/api/v1/admin/academics/:resource/:id` | `WRITE_ROLES` | Updates editable fields, enforces `if_version` concurrency (`409`) and published-curriculum immutability (`409`) |
| `GET` | `/api/v1/admin/academics/:resource/:id/dependencies` | `ADMIN_ROLES` | Real DB counts of active/historical dependent records + `safeToDelete` / `safeToArchive` |
| `POST` | `/api/v1/admin/academics/:resource/:id/:action` | `WRITE_ROLES` | Lifecycle transitions: `activate`, `deactivate`, `archive`, `restore`, `publish`, `close`, `duplicate`, `maintenance`, `available` |
| `POST` | `/api/v1/admin/academics/:resource/bulk` | `WRITE_ROLES` | Bulk lifecycle execution returning per-ID `outcomes[]` and `partial_success` |
| `DELETE` | `/api/v1/admin/academics/:resource/:id` | `WRITE_ROLES` | Dependency-gated permanent deletion (`409` if referenced/historical) |
