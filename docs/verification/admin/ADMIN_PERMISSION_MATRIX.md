# SMARTFACE ADMIN PORTAL — PERMISSION & AUTHORITY BOUNDARY MATRIX

Source of Truth: `backend/api/src/shared/security/rbac.js`, `backend/api/src/utils/tenantScope.js`, `backend/api/src/api/v1/admin/operations.admin.routes.js`.

## 1. Role Hierarchy & Institutional Boundaries (`rbac.js`)

| Role | Hierarchy Weight | Operational Scope | Explicitly Forbidden Actions |
| :--- | :---: | :--- | :--- |
| `super_admin` | `100` | Platform-wide (`Object.values(PERMISSIONS)`) across all institutions | N/A (Platform tier; UI locked in `/admin/super-admin`) |
| `admin` | `80` | Assigned institution (`college_id`), all departments & campuses within own tenant | Cannot access other institutions (`403`); cannot assign `super_admin` or `colleges:manage`/`system:config`; cannot alter platform billing; cannot read raw biometric embeddings or user password hashes; cannot delete `SystemAuditLog` |
| `principal` | `70` | Assigned institution operational oversight (`WRITE_ROLES` on institutional resources, including `POST /management/biometrics/:userId/:action` (`suspend`/`reenable`/`revoke`) and `DELETE /management/users/:id/biometrics` gated by `WRITE_ROLES`) | No `colleges:manage`, no `biometric:manage` permission in `rbac.js` (`biometric:manage` is separate from `WRITE_ROLES` route checks; no `/erase` route exists under `/biometrics`), no cross-tenant access, no self-escalation |
| `management` | `60` | Institutional read analytics, sessions, leaves, security audit, system health (`ADMIN_ROLES` read) | No mutating `WRITE_ROLES` endpoints unless explicitly promoted |
| `hod` | `50` | Assigned department within institution; can read department summary/risk, manage/invite users & publish department notices/cancellations | Denied institution-wide `WRITE_ROLES` deletes/finalise/policy updates (`403`) |
| `teacher` | `30` | Own teaching sessions, QR projection, class roster, leave/dispute reviews | Denied Admin `/management/*` endpoints (`403`); may submit leave clarify when assigned |
| `parent` | `20` | Active linked wards only (`GuardianRelationship.status === 'active'`) | Immediately blocked (`403`) on ward dashboards when Admin revokes guardian link |
| `student` | `10` | Own attendance, timetable, leave applications, own biometric self-erasure | Denied all `/management/*` endpoints (`403`) |

---

## 2. Backend Enforcement Guarantees Verified in Code & Tests

1. **Tenant Pinning (`resolveAdminTenant` & `isSameTenant`)**:
   - Every `/management/*`, `/api/v1/admin/*`, `/security/*`, `/sis/*`, `/notifications/*`, and `/attendance/student/:email` route resolves `req.userEmail` to the database user's `college_id` (or `college`).
   - Query params or request bodies attempting to override `college_id` / `collegeCode` by non-`super_admin` users return `403 Forbidden`.
   - Non-`super_admin` updates to `PUT /users/:id` cannot rewrite `college` or `college_id` to escape their tenant.
2. **Anti-Escalation Guards (`management.js`, `operations.admin.routes.js`)**:
   - Creating or updating a user or granting permissions (`POST /management/users/:id/permissions`, `POST /management/roles`) rejects `super_admin` target role assignment and rejects platform permissions (`colleges:manage`, `system:config`) with `403`.
   - Institutional Admins cannot assign themselves elevated privileges (`403` confirmed in `test_admin_enterprise_full.js`).
   - Last active Admin archival/suspension protection prevents institutional lockout.
   - `POST /management/users/:id/permissions` revokes active `UserSession` records when privilege revocations occur (`permission.changed` listener in `interconnection.service.js`).
3. **Biometric & Privacy Controls (`adminOperations.js`, `management.js`, `operations.admin.routes.js`)**:
   - `GET /management/biometrics` explicitly projects out raw face embeddings (`User` + `BiometricProfile` metadata only: consent status, quality score, lock state).
   - No password hashes (`password_hash`) or Nexa private student chat transcripts are exposed on Admin APIs.
4. **Audit Immutability (`SystemAuditLog.js`, `auditService.js`)**:
   - Neither `routes/adminOperations.js` nor `api/v1/admin/*` exposes any `DELETE` or `PATCH` endpoint for `SystemAuditLog`.
   - All consequential mutations (`USER_UPDATED`, `ATTENDANCE_CORRECTED`, `ATTENDANCE_POLICY_UPDATED`, `SECURITY_INCIDENT_UPDATED`, `CUSTOM_ROLE_CREATED`, `BIOMETRIC_ERASED`, `CAMPUS_DEVICE_*`, `TIMETABLE_*`, etc.) write `college_id`, `actor`, `action`, `module`, and IP metadata.
