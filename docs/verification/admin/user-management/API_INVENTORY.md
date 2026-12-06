# SMARTFACE USER MANAGEMENT CENTRE — API CONTRACT INVENTORY

Exposed identically under `/management/*` and `/api/v1/admin/*` (`routes/management.js`, `routes/adminOperations.js`, `api/v1/admin/users.admin.routes.js` -> `modules/users/*`).

| Method | Path | Role Access | Purpose & Key Guards |
| :--- | :--- | :--- | :--- |
| `GET` | `/users` | `ADMIN_ROLES` | Unified paginated directory (`q`, `role`, `department`, `course`, `section`, `semester`, `academic_year`, `campus`, `account_status`, `email_verified`, `invitation_status`, `from`, `to`, `sort_by`, `sort_order`). Excludes `super_admin` for non-super_admin. |
| `POST` | `/users` | `admin`, `super_admin`, `principal`, `hod` | Provisions user with unique CSPRNG secret (`crypto.randomBytes`), optional invite token dispatch, duplicate email/`student_id`/`employee_id` `409` check, `student_quota` `403` check. |
| `GET` | `/users/:id` | `ADMIN_ROLES` | Sectioned user profile (General, Academic, Account/Security, Attendance, Leaves, Disputes, Guardian links, Active institutional sessions, Audit timeline, Dependencies). |
| `PATCH` | `/users/:id` | `admin`, `super_admin`, `principal`, `hod` | Safe profile edit strictly rejecting `HIGH_RISK_PROFILE_FIELDS` (`400`), enforcing `if_version` concurrency (`409`) and duplicate ID checks. |
| `PUT` | `/users/:id` | `admin`, `super_admin`, `principal`, `hod` | Backward-compatible profile update enforcing concurrency + blocking inline privilege/credential changes. |
| `GET` | `/users/:id/dependencies` | `ADMIN_ROLES` | Pre-delete/archive dependency graph (`Attendance`, `Session`, `Leave`, `AttendanceDispute`, `GuardianRelationship`, `Timetable`, `BiometricProfile`, `ReportJob`, `UserSession`, `SystemAuditLog`, external `institutions`). |
| `GET` | `/users/:id/activity` | `ADMIN_ROLES` | Activity & compliance timeline for the target user. |
| `DELETE` | `/users/:id` | `WRITE_ROLES` | Permanent delete gated by `inspectUserDependencies` (`409 Conflict` when any academic/attendance/guardian/external-institution records exist). |
| `POST` | `/users/:id/invite`, `/resend-invitation`, `/resend-invite` | `WRITE_ROLES` | Revokes stale pending invites and issues CSPRNG SHA-256 invitation link (`EmailService.sendInvitationEmail`). |
| `POST` | `/users/:id/recovery-request` | `WRITE_ROLES` | Delegates to `modules/auth/recovery/forgot-password.service.js` (`requestPasswordReset`), audits `USER_RECOVERY_INITIATED`, never leaks OTP/reset tokens. |
| `POST` | `/users/:id/suspend`, `/reactivate` | `WRITE_ROLES` | Tenant-isolated membership lifecycle transition (`applyMembershipTransition`), preserving unrelated college memberships. |
| `POST` | `/users/:id/archive`, `/restore` | `WRITE_ROLES` | Dependency-checked archival (`active_sessions` guard) & controlled restoration with optional `academic_override`. |
| `PATCH` | `/users/:id/status` | `WRITE_ROLES` | Status update routed through `transitionMembershipStatus`. |
| `GET` | `/users/:id/sessions` | `ADMIN_ROLES` | Active institutional `UserSession` list (`tokenHash`/`refreshTokenHash` stripped). |
| `POST` | `/users/:id/revoke-session` | `WRITE_ROLES` | Revokes specific `session_id` or all institutional sessions scoped to `college_id`. |
| `POST` | `/users/:id/assign-role`, `/revoke-role` | `WRITE_ROLES` | Institutional role/custom-role/scope (`department_scope`, `campus_scope`) management blocking `super_admin`/`admin` escalation, self-mutation, and last active admin removal (`409`); clears cached access & sessions. |
| `POST` | `/users/:id/transfer` | `WRITE_ROLES` | Moves student to new dept/course/semester/section while leaving historical `Attendance` unchanged. |
| `GET` | `/users/import/template` | `ADMIN_ROLES` | Downloads CSV templates (`student`, `teacher`, `guardian`, `staff`). |
| `POST` | `/users/import/preview` | `WRITE_ROLES` | Parses JSON or CSV/TSV + column map, validates roles/tenant/duplicates/formula injection, returns `failed_rows_csv`. |
| `POST` | `/users/import/confirm` | `WRITE_ROLES` | Confirms import, returns accurate `partial_success`, per-record `outcomes[]`, and `failed_rows_csv`. |
| `POST` | `/users/bulk-update`, `/bulk-status`, `/bulk-archive`, `/bulk-restore`, `/bulk-assign` | `WRITE_ROLES` | Per-tenant batch operations reporting `modified_count` and per-ID `outcomes[]` where lifecycle checks apply. |
| `GET` / `POST` | `/users/export` | `WRITE_ROLES` | Formula-safe CSV/Excel filtered export (`USERS_EXPORTED` audited; secrets stripped). |
