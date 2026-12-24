# Multi-Factor Authentication Policy

## Role & Workspace Policy (`permission-evaluation.service.js` & `workspace-switching.service.js`)

| Role / Operation | Policy Behavior |
|---|---|
| `admin`, `super_admin` | Flagged `requires_mfa: true`. Switching into or selecting among multiple workspaces requires `user.mfa.enabled === true` (`403 MFA_ENROLLMENT_REQUIRED`) and fresh TOTP verification (`<= 30 min`, otherwise `403 MFA_STEP_UP_REQUIRED`). Single-role pre-seeded accounts without MFA remain backwards-compatible for login while `WorkspaceSwitcher` surfaces enrollment warnings (`mfa_enrollment_required`) and links directly to `/admin/security` `AccountSecurityCard`. |
| `teacher`, `student`, `parent`, `hod`, `principal`, `management`, `staff` | Optional unless configured via college security policy (`governance_config.require_mfa_roles`) or user opts into TOTP MFA (`user.mfa.enabled === true`). |

## Cryptographic & Lifecycle Guarantees

- **TOTP (`backend/api/src/services/totpService.js`)**: RFC 6238 6-digit HMAC-SHA1 (`30s` step, +/-1 step skew window) compared with `crypto.timingSafeEqual`. Shared secrets stored AES-256-GCM encrypted (`mfa.totp_secret_encrypted`).
- **Recovery Codes**: 8 codes generated on `/auth/mfa/verify`, stored as SHA-256 digests (`mfa.recovery_code_hashes[]`), atomically consumed via `$pull` (`findOneAndUpdate`) on login challenges; disallowed on high-assurance workspace step-up transitions (`allowRecovery: false` when `purpose === 'workspace_step_up'`).
- **Session-Bound Step-Up Tokens**: `POST /auth/mfa/step-up` verifies `payload.purpose === 'workspace_step_up'`, `payload.sub === req.userEmail`, `payload.session_id === req.userSession._id`, and exact `target_workspace_id` consistency.
- **MFA Disablement & Password Reset**:
  - `POST /auth/mfa/disable` requires a valid TOTP code and resets `mfa_verified: false, mfa_verified_at: null, auth_assurance: 'password'` across active `UserSession` rows.
  - `executePasswordReset` (`reset-password.service.js`) revokes all `UserSession` records without disabling MFA or mutating roles.
