# Identity, Membership & Session Data Model

SmartFace reuses existing MongoDB Mongoose collections without duplicating identity tables.

## Entities & Fields

### `User` (`backend/api/src/models/User.js`)
- **Identity & Credentials**: `email` (unique, indexed lowercase), `full_name`, `password` (scrypt/legacy bcrypt), `oauth_providers[]` (`provider`, `provider_id`, `email`, `linked_at`), `email_verified`, `account_status` (`active | suspended | archived | pending | invited | inactive | revoked`), `password_changed_at`, `permissions_changed_at`.
- **MFA State**: `mfa.enabled`, `mfa.totp_secret_encrypted` (AES-256-GCM via `TotpService`), `mfa.recovery_code_hashes[]` (SHA-256 hashes, single-use `$pull` consumption), `mfa.enrolled_at`.
- **Workspace Preference**: `last_workspace_id`, `remember_workspace_enabled` (advisory UX preference only; re-validated server-side on every sign-in).
- **Institutional Memberships (`institutions[]`)**: `college_id`, `college_name`, `role`, `roles: [String]`, `custom_role`, `permissions_override: [String]`, `department_scope`, `campus_scope`, `status` (`active | pending_verification | pending_approval | suspended | revoked | ...`), `joined_at`, `updated_at`, `updated_by`.
- **Legacy Compatibility**: `role`, `college_id`, `college` remain present for existing accounts and single-institution compatibility.

### `UserSession` (`backend/api/src/models/UserSession.js`)
- `userId` (indexed lowercase email), `tokenHash` (SHA-256 of active JWT), `refreshTokenHash`, `refreshTokenFamily`, `usedRefreshTokenHashes[]`.
- **Session-Scoped Workspace Context**: `workspace_id`, `active_role`, `membership_id`, `college_id`, `workspace_pending`, `mfa_verified`, `mfa_verified_at`, `auth_assurance`, `remember_me`, `expiry`, `lastActive`, `device`, `ip`.

### `Invitation` (`backend/api/src/models/Invitation.js`)
- `token_hash` (SHA-256 of CSPRNG 32-byte hex token), `email`, `role` (`student | teacher | parent | admin | staff | hod | principal | management`), `college_id`, `college_name`, `department`, `status` (`pending | accepted`), `expires_at`, `accepted_at`.

### `GuardianRelationship` (`backend/api/src/models/GuardianRelationship.js`)
- `parent_email`, `student_email`, `college_id`, `relationship_type`, `status`, `verification_method`, `consent_granted`, `audit_trail[]`.

### `AttendanceAuditLog` (`backend/api/src/models/AttendanceAuditLog.js`)
- Extended `action` enum to persist `WORKSPACE_SELECTED`, `WORKSPACE_SWITCHED`, `WORKSPACE_ACCESS_DENIED`, `MFA_ENABLED`, `MFA_DISABLED`, `MFA_CHALLENGE_FAILED`, `MFA_VERIFIED`, `MFA_STEP_UP_VERIFIED`, `PROVIDER_LINKED`, `PROVIDER_UNLINKED`, `USER_ROLE_ASSIGNED`, `USER_ROLE_REVOKED`, `MEMBERSHIP_REVOKED`, `SESSION_REVOKED`.
