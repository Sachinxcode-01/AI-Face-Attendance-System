# SMARTFACE USER MANAGEMENT CENTRE — PERMISSION & SECURITY BOUNDARY MATRIX

Source of Truth: `backend/api/src/shared/security/rbac.js` and `backend/api/src/modules/users/user.policy.js`.

## 1. Role Authority & Provisioning Matrix

| Caller Role | View Tenant Directory | Create / Invite Roles | Edit Profiles | Lifecycle (`suspend`/`archive`/`restore`/`delete`) | Role Assign / Revoke & Recovery |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `super_admin` (`100`) | All colleges (incl. `super_admin` when requested) | All roles | Yes | Yes | All permissions |
| `admin` (`80`) | Own institution (`super_admin` hidden) | `student`, `teacher`, `parent`, `staff`, `hod`, `principal`, `management` (`admin`/`super_admin` -> `403`) | Own institution only (`if_version` required for concurrency; high-risk fields blocked on `PATCH`) | Own institution, lower hierarchy only (self -> `400`, equal/higher -> `403`, dependencies -> `409`) | Own institution; cannot self-assign or grant `admin`/`super_admin` or `colleges:manage`/`system:config` (`403`); final active admin protected (`409`) |
| `principal` (`70`) | Own institution (`super_admin` hidden) | Same as `admin` (hierarchy <= 60) | Lower hierarchy only (`403` on admin/equal) | Lower hierarchy only | Lower hierarchy only (`403` on escalation) |
| `management` (`60`) | Read-only own institution | Denied (`403`) | Denied (`403`) | Denied (`403`) | Denied (`403`) |
| `hod` (`50`) | Own department only (`403` if dept unset) | `student`, `teacher`, `staff` in own dept only | Own dept users only (`PATCH`/`PUT`) | Denied on `WRITE_ROLES` actions (`403`) | Denied (`403`) |
| `teacher`/`parent`/`staff`/`student` | Denied (`403`) | Denied (`403`) | Denied (`403`) | Denied (`403`) | Denied (`403`) |

---

## 2. Sensitive Data Exclusion & Security Invariants

- **Credentials & Biometrics**: Zero endpoints return `password`, `mfa.totp_secret_encrypted`, `mfa.recovery_code_hashes`, `Invitation.token_hash`, `UserSession.tokenHash`, `UserSession.refreshTokenHash`, OTP plaintexts, password reset tokens, or raw biometric embeddings.
- **High-Risk Operation Segregation (`PATCH /users/:id`)**: Attempts to mutate `email`, `role`, `password`, `mfa`, `institutions`, `college`, `college_id`, `account_status`, `permissions_override`, or `custom_role` via the generic profile endpoint are rejected with HTTP `400`.
- **Spreadsheet Formula Injection Protection**: Both `user.export.service.js` and `user.import.service.js` neutralize/block leading `=`, `+`, `-`, `@`, `\t`, `\r` payloads.
