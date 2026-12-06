# FACULTY ENGINE RBAC PERMISSION MATRIX

**Authority Definition:** [rbac.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/shared/security/rbac.js) (`PERMISSIONS` & `ROLE_PERMISSIONS`) + `READ_ROLES` router gate (`['admin', 'super_admin', 'principal', 'management', 'hod']`).

---

## 1. Permission Definitions & Role Grants

| Permission Key | `teacher` | `hod` | `management` | `principal` | `admin` / `super_admin` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| `faculty:read` | — | Yes | Yes | Yes | Yes |
| `faculty:workload:read` | — (self via Nexa tool) | Yes | Yes | Yes | Yes |
| `faculty:update` | — | — | — | Yes | Yes |
| `faculty:departments:assign` | — | — | — | Yes | Yes |
| `faculty:departments:transfer` | — | — | — | Yes | Yes |
| `faculty:department-heads:assign` | — | — | — | Yes | Yes |
| `faculty:subjects:manage-eligibility` | — | — | — | Yes | Yes |
| `faculty:assignments:create` | — | Yes | — | Yes | Yes |
| `faculty:assignments:update` | — | — | — | Yes | Yes |
| `faculty:assignments:approve` | — | — | — | Yes | Yes |
| `faculty:assignments:revoke` | — | — | — | Yes | Yes |
| `faculty:assignments:archive` | — | — | — | Yes | Yes |
| `faculty:workload:configure` | — | — | — | Yes | Yes |
| `faculty:availability:manage` | — | — | — | Yes | Yes |
| `faculty:coordinators:assign` | — | — | — | Yes | Yes |
| `faculty:substitutions:create` | — | Yes | — | Yes | Yes |
| `faculty:substitutions:approve` | — | — | — | Yes | Yes |
| `faculty:substitutions:cancel` | — | — | — | Yes | Yes |
| `faculty:transfers:approve` | — | — | — | Yes | Yes |
| `faculty:transfers:execute` | — | — | — | Yes | Yes |
| `faculty:import` | — | — | — | Yes | Yes |
| `faculty:export` | — | — | — | Yes | Yes |

*Verified Isolation Checks:* Cross-institution requests fail with `403 Forbidden`; `management` attempts to appoint HOD fail with `403 Forbidden`; `User.role` remains `'teacher'` after HOD appointment (zero privilege escalation).
