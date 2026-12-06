# TIMETABLE RBAC PERMISSION MATRIX

**Authority File:** [rbac.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/shared/security/rbac.js)

| Permission Key | `hod` | `management` | `principal` | `admin` / `super_admin` |
| :--- | :---: | :---: | :---: | :---: |
| `timetable:read` / `timetable:versions:read` | Yes | Yes | Yes | Yes |
| `timetable:conflicts:review` | Yes | Yes | Yes | Yes |
| `timetable:lectures:create` | Yes | — | Yes | Yes |
| `timetable:substitutions:manage` | Yes | — | Yes | Yes |
| `timetable:export` | — | Yes | Yes | Yes |
| `timetable:create` / `timetable:update` / `timetable:lectures:{update,reschedule,cancel}` | — | — | Yes | Yes |
| `timetable:generation:execute` / `timetable:constraints:manage` | — | — | Yes | Yes |
| `timetable:conflicts:resolve` / `timetable:classrooms:assign` | — | — | Yes | Yes |
| `timetable:validate` / `timetable:approve` / `timetable:publish` / `timetable:archive` | — | — | Yes | Yes |
| `timetable:import` / `timetable:emergency:manage` | — | — | Yes | Yes |

*Note:* `student`, `teacher`, and `parent` tokens are rejected from `/api/v1/admin/timetable/*` at the router gate (`403`) and consume published-only schedules through their scoped portal routes.
