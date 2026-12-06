# SMARTFACE ADMIN PORTAL — BACKEND API INVENTORY

**Mount Architecture:** `backend/api/src/routes/adminOperations.js` mounts the 4 modular routers from `backend/api/src/api/v1/admin/` (`users.admin.routes.js`, `academics.admin.routes.js`, `attendance.admin.routes.js`, `operations.admin.routes.js`) after `routes/management.js` handles its top-level endpoints. Both `/management/*` and `/api/v1/admin/*` expose this unified router without duplicating handler code.

**Notation:** `ADMIN_ROLES = ['admin', 'super_admin', 'principal', 'hod', 'management']`, `WRITE_ROLES = ['admin', 'super_admin', 'principal']`.

---

## 1. Dashboard, User, Faculty & Guardian APIs

| Method | Path (under `/management` & `/api/v1/admin`) | Auth Roles | Handler Source |
| :--- | :--- | :--- | :--- |
| `GET` | `/stats` | `ADMIN_ROLES` | `routes/adminOperations.js` |
| `GET` | `/hod/summary`, `/principal/summary`, `/health-score`, `/risk/critical` | `hod`/`principal`/`admin`/`super_admin` | `routes/management.js` |
| `GET` | `/users` | `ADMIN_ROLES` | `routes/management.js` |
| `POST` | `/users` | `admin`, `super_admin`, `principal`, `hod` | `routes/management.js` |
| `PUT` | `/users/:id` | `admin`, `super_admin`, `principal`, `hod` | `routes/management.js` |
| `PATCH` | `/users/:id/status` | `WRITE_ROLES` | `routes/adminOperations.js` |
| `DELETE` | `/users/:id` | `WRITE_ROLES` | `routes/management.js` |
| `POST` | `/users/bulk`, `/users/bulk/preview` | `WRITE_ROLES` | `routes/management.js`, `adminOperations.js` |
| `GET` | `/dependencies/:type/:id` | `ADMIN_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `POST` | `/users/:id/invite`, `/users/:id/resend-invite` | `WRITE_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `POST` | `/users/:id/archive`, `/users/:id/restore`, `/users/:id/transfer` | `WRITE_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `GET` | `/users/:id/activity` | `ADMIN_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `POST` | `/users/bulk-status`, `/users/bulk-assign` | `WRITE_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `GET` | `/students/export` | `WRITE_ROLES` | `routes/adminOperations.js` |
| `POST` | `/students/promote/preview`, `/students/promote` | `WRITE_ROLES` | `users.admin.routes.js`, `adminOperations.js` |
| `POST` | `/teachers/:id/assign` | `WRITE_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `GET` | `/teachers/:id/workload` | `ADMIN_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `GET` | `/parents`, `/parents/relationships` | `ADMIN_ROLES` | `adminOperations.js`, `users.admin.routes.js` |
| `POST` | `/parents/link`, `/parents/invite` | `WRITE_ROLES` | `adminOperations.js`, `users.admin.routes.js` |
| `PATCH` | `/parents/relationships/:id` | `WRITE_ROLES` | `api/v1/admin/users.admin.routes.js` |
| `DELETE` | `/parents/unlink` | `WRITE_ROLES` | `routes/adminOperations.js` |

---

## 2. Academic Structure & Timetable APIs

| Method | Path | Auth Roles | Handler Source |
| :--- | :--- | :--- | :--- |
| `GET` | `/departments`, `/courses`, `/sections`, `/semesters`, `/holidays` | `ADMIN_ROLES` | `routes/adminOperations.js` |
| `POST/PATCH/DELETE` | `/departments`, `/departments/:id` | `WRITE_ROLES` | `routes/adminOperations.js` |
| `POST` | `/departments/:id/archive`, `/departments/:id/restore` | `WRITE_ROLES` | `api/v1/admin/academics.admin.routes.js` |
| `POST/PATCH/DELETE` | `/courses`, `/courses/:id`, `/courses/:id/archive`, `/courses/:id/restore` | `WRITE_ROLES` | `adminOperations.js`, `academics.admin.routes.js` |
| `GET` | `/subjects` | `ADMIN_ROLES` | `api/v1/admin/academics.admin.routes.js` |
| `POST/PATCH/DELETE` | `/subjects`, `/subjects/:id`, `/subjects/:id/archive`, `/subjects/:id/restore` | `WRITE_ROLES` | `api/v1/admin/academics.admin.routes.js` |
| `POST/PATCH/DELETE` | `/sections`, `/sections/:id`, `/sections/:id/archive`, `/sections/:id/restore` | `WRITE_ROLES` | `adminOperations.js`, `academics.admin.routes.js` |
| `GET` | `/academic-years` | `ADMIN_ROLES` | `api/v1/admin/academics.admin.routes.js` |
| `POST` | `/academic-years`, `/:id/activate`, `/:id/close`, `/:id/archive` | `WRITE_ROLES` | `api/v1/admin/academics.admin.routes.js` |
| `POST` | `/semesters`, `PATCH /semesters/:termId/status` | `WRITE_ROLES` | `routes/adminOperations.js` |
| `POST/DELETE` | `/holidays`, `DELETE /holidays/:id` | `WRITE_ROLES` | `adminOperations.js`, `academics.admin.routes.js` |
| `POST` | `/timetable/:id/cancel` | `admin`, `super_admin`, `principal`, `hod` | `api/v1/admin/academics.admin.routes.js` |
| `POST` | `/timetable/publish-drafts` | `WRITE_ROLES` | `api/v1/admin/academics.admin.routes.js` |
| `GET/POST/PUT/DELETE` | `/academic/timetable*` (`/institution`, `/bulk`, `/conflicts`) | `admin`, `super_admin`, `principal`, `hod`, `teacher` | `routes/academic.js` |

---

## 3. Attendance, Sessions, Leaves, Disputes & Policy APIs

| Method | Path | Auth Roles | Handler Source |
| :--- | :--- | :--- | :--- |
| `GET` | `/attendance` | `ADMIN_ROLES` | `api/v1/admin/attendance.admin.routes.js` |
| `POST` | `/attendance/:id/correct` | `WRITE_ROLES` | `api/v1/admin/attendance.admin.routes.js` |
| `GET` | `/sessions`, `/sessions/:id/roster` | `ADMIN_ROLES` | `adminOperations.js`, `attendance.admin.routes.js` |
| `PATCH` | `/sessions/:id/status` | `WRITE_ROLES` | `routes/adminOperations.js` |
| `POST` | `/sessions/:id/finalise`, `/sessions/:id/cancel` | `WRITE_ROLES` | `api/v1/admin/attendance.admin.routes.js` |
| `GET/PUT` | `/policy` | `ADMIN_ROLES` (GET) / `WRITE_ROLES` (PUT) | `routes/adminOperations.js` |
| `POST` | `/policy/preview` | `ADMIN_ROLES` | `api/v1/admin/attendance.admin.routes.js` |
| `GET` | `/leaves`, `/disputes` | `ADMIN_ROLES` | `routes/adminOperations.js` |
| `GET/PUT` | `/leave/rules` | `ADMIN_ROLES` (GET) / `WRITE_ROLES` (PUT) | `api/v1/admin/attendance.admin.routes.js` |
| `POST` | `/leave/:id/clarify`, `/leave/:id/reverse` | `admin`..`teacher` / `WRITE_ROLES` | `api/v1/admin/attendance.admin.routes.js` |
| `POST` | `/disputes/:id/assign` | `WRITE_ROLES` | `api/v1/admin/attendance.admin.routes.js` |

---

## 4. Biometrics, Devices, Security, Communications, Governance & Nexa APIs

| Method | Path | Auth Roles | Handler Source |
| :--- | :--- | :--- | :--- |
| `GET` | `/biometrics`, `/calibration` | `ADMIN_ROLES` | `routes/adminOperations.js` |
| `PATCH` | `/calibration` | `WRITE_ROLES` | `routes/adminOperations.js` |
| `POST/DELETE` | `/biometrics/:userId/:action`, `DELETE /users/:id/biometrics` | `WRITE_ROLES` (plus `student` self-erase) | `operations.admin.routes.js`, `management.js` |
| `GET/POST/PATCH` | `/devices`, `/devices/:id`, `/devices/:id/rotate-credential` | `ADMIN_ROLES` / `WRITE_ROLES` | `routes/adminOperations.js` |
| `GET/POST` | `/devices/:id/connectivity`, `/approve`, `/revoke`, `/archive` | `ADMIN_ROLES` / `WRITE_ROLES` | `api/v1/admin/operations.admin.routes.js` |
| `GET` | `/threats` | `ADMIN_ROLES` | `routes/adminOperations.js` |
| `GET/POST/PATCH` | `/security/logs`, `/security/acknowledge`, `/security/incidents/:id` | `admin`, `super_admin`, `hod`, `principal` | `routes/security.js` |
| `GET/POST` | `/roles`, `POST /users/:id/permissions` | `ADMIN_ROLES` / `WRITE_ROLES` | `api/v1/admin/operations.admin.routes.js` |
| `GET/POST/PATCH/DELETE` | `/announcements`, `/announcements/:id`, `/:id/:action` | `ADMIN_ROLES` / `admin..hod` / `WRITE_ROLES` | `adminOperations.js`, `operations.admin.routes.js` |
| `POST/GET/PUT` | `/notifications/broadcast`, `/deliveries`, `/deliveries/:id/retry`, `/policy` | `ADMIN_ROLES` / `WRITE_ROLES` | `adminOperations.js`, `operations.admin.routes.js` |
| `GET/POST/DELETE` | `/reports/jobs`, `/reports/generate`, `/reports/jobs/:id/download`, `/reports/jobs/:id` | `ADMIN_ROLES` / `WRITE_ROLES` | `api/v1/admin/operations.admin.routes.js` |
| `GET` | `/audit-logs`, `/audit-logs/export` | `WRITE_ROLES` | `adminOperations.js`, `operations.admin.routes.js` |
| `GET/POST` | `/governance/requests`, `/governance/requests/:id/review` | `WRITE_ROLES` | `api/v1/admin/operations.admin.routes.js` |
| `GET/POST` | `/backups`, `/backups/verify` | `WRITE_ROLES` | `routes/adminOperations.js` |
| `GET/PUT` | `/settings`, `/nexa/admin-config` | `WRITE_ROLES` (`GET /nexa` allows `ADMIN_ROLES`) | `adminOperations.js`, `operations.admin.routes.js` |
| `GET/POST` | `/sis/connectors`, `/sis/test-connection`, `/sis/configure`, `/sis/sync`, `/sis/oneroster/validate-csv` | `super_admin`, `admin` (+ `principal` read) | `routes/sis.js` |
