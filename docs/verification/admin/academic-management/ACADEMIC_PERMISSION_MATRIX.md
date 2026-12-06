# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — PERMISSION MATRIX

Source of Truth: `backend/api/src/shared/security/rbac.js` and `backend/api/src/api/v1/admin/academics/index.js`.

## 1. Canonical Academic Permissions (`rbac.js`)

- `academics:read`, `campuses:manage`, `departments:manage`, `programmes:manage`, `curricula:publish`, `subjects:manage`, `academic_terms:close`, `calendar:publish`, `academics:import`, `academics:export`, `academics:delete`.

---

## 2. Role Access Matrix

| Role | View Dashboard, Hierarchy, Validation & Lists | Create / Update / Publish / Close / Import / Export / Bulk / Archive | Delete Eligible Records | Cross-Tenant Access |
| :--- | :---: | :---: | :---: | :---: |
| `super_admin` | Yes | Yes | Yes (dependency-gated) | Explicitly scoped when `college_id` supplied |
| `admin` | Yes (own `college_id`) | Yes (`WRITE_ROLES`, own institution) | Yes (`WRITE_ROLES`, dependency-gated `409`) | Rejected (`403 Forbidden`) |
| `principal` | Yes (own `college_id`) | Yes (`WRITE_ROLES`, own institution) | Yes (`WRITE_ROLES`, dependency-gated `409`) | Rejected (`403 Forbidden`) |
| `management` | Read-only (`ADMIN_ROLES`) | Denied (`403 Forbidden`) | Denied (`403 Forbidden`) | Rejected (`403 Forbidden`) |
| `hod` | Read-only + timetable slot creation/cancellation | Denied mutating `WRITE_ROLES` hierarchy endpoints (`403`) | Denied (`403 Forbidden`) | Rejected (`403 Forbidden`) |
| `teacher` / `staff` / `parent` / `student` | Denied `/api/v1/admin/academics/*` (`403`); Students/Teachers read own authorised schedules via `/academic/timetable` | Denied (`403`) | Denied (`403`) | Denied (`403`) |
