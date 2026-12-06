# SMARTFACE USER MANAGEMENT CENTRE — CROSS-MODULE INTERCONNECTION MAP

All events publish after authoritative database writes via `backend/api/src/modules/users/user.events.js` -> `emitAdminDomainEvent` (`modules/admin/interconnection.service.js`) on `events/eventBus.js`.

| User Management Operation | Domain Event Emitted | Real-Time & Downstream Module Synchronization |
| :--- | :--- | :--- |
| User Created / Invited (`POST /users`, `POST /users/:id/invite`) | `user.created` | Creates SHA-256 `Invitation` token, dispatches invitation email via `EmailService`, writes `USER_CREATED`/`USER_INVITED` to `SystemAuditLog`, invalidates analytics cache |
| User Profile Edited (`PATCH`/`PUT /users/:id`) | `user.updated` / `student.transferred` | Increments `User.version`, invalidates user/tenant analytics cache, pushes socket update to affected account |
| Student Transferred (`POST /users/:id/transfer`) | `student.transferred` | Updates future section/semester/dept without modifying historical `Attendance.semester`, clears analytics caches, notifies student |
| Teacher Assigned (`POST /teachers/:id/assign`) | `teacher.assignment_changed` | Validates active faculty & active subjects/sections (`400`/`409`), syncs `assigned_subjects`/`assigned_sections`, notifies teacher |
| Membership Suspended / Archived / Revoked | `membership.suspended` / `membership.archived` | Transitions `institutions[]` entry for caller tenant, revokes tenant-scoped `UserSession` records, keeps unrelated colleges active for multi-tenant accounts |
| Membership Reactivated / Restored | `membership.reactivated` / `membership.restored` | Validates lifecycle transition graph, optionally applies verified `academic_override`, restores login eligibility in `login.policy.js` & `auth.js` |
| Role / Permission Assigned or Revoked (`assign-role` / `revoke-role`) | `user.role.assigned` / `user.role.revoked` | Updates `role`/`custom_role`/`department_scope`/`campus_scope`, revokes active institutional `UserSession` tokens, invalidates permission caches |
| Guardian Linked / Updated / Revoked | `guardian.revoked` / `guardian.relationship.changed` | Updates `GuardianRelationship` + `User.children`/`linked_children`, clears caches, immediately enforces `403` on Parent Portal `/parent/child/dashboard/:email` |
| Admin Password Recovery (`POST /users/:id/recovery-request`) | `otp_generated` *(via `recovery.events`)* | Reuses `modules/auth/recovery/forgot-password.service.js` (`requestPasswordReset`), logs `USER_RECOVERY_INITIATED` without leaking OTP/tokens |
