# GRANULAR RBAC PERMISSION MATRIX (`shared/security/rbac.js`)

| Permission | `student` / `parent` / `teacher` | `hod` | `management` | `principal` | `admin` | `super_admin` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `admissions:read` | — | Yes | Yes | Yes | Yes | Yes |
| `admissions:create` / `admissions:update` / `admissions:approve` | — | — | — | Yes | Yes | Yes |
| `enrolments:read` | — | Yes | Yes | Yes | Yes | Yes |
| `enrolments:create` / `update` / `activate` / `archive` | — | — | — | Yes | Yes | Yes |
| `enrolments:withdraw` / `readmit` / `import` / `export` | — | — | — | Yes | Yes | Yes |
| `identifiers:assign` | — | — | — | Yes | Yes | Yes |
| `sections:assign-student` | — | Yes | — | Yes | Yes | Yes |
| `subjects:register-student` | — | Yes | — | Yes | Yes | Yes |
| `transfers:preview` | — | Yes | Yes | Yes | Yes | Yes |
| `transfers:approve` / `transfers:execute` | — | — | — | Yes | Yes | Yes |
| `progression:preview` | — | Yes | Yes | Yes | Yes | Yes |
| `progression:approve` / `progression:execute` | — | — | — | Yes | Yes | Yes |
| `academic-holds:manage` | — | — | — | Yes | Yes | Yes |
| `completion:approve` / `graduation:record` | — | — | — | Yes | Yes | Yes |

All endpoints additionally require `authenticate` and strict institutional isolation (`college_id`) via `resolveAdminTenant` and entity-level ownership checks.
