# Unified Authentication & Workspace API Inventory

All endpoints are mounted under `/api/v1/auth`, `/auth`, and `/api/auth`.

| Method | Endpoint | Auth Middleware | Purpose |
|---|---|---|---|
| `POST` | `/auth/login`, `/auth/login-password` | `limitLoginPassword`, `verifyTurnstile` | Credential login with automatic workspace/MFA resolution |
| `POST` | `/auth/register` | `limitRegister`, `verifyTurnstile` | Unified registration with optional `invitation_code` (blocks self-assigned admin/super_admin) |
| `POST` | `/auth/login-otp/send`, `/auth/login-otp/verify` | `limitOtpSend` / `limitOtpVerify` | Email OTP authentication routed through `completeAuthenticatedSignIn` |
| `POST` | `/auth/google`, `/auth/github`, `/auth/linkedin` | Provider validation | Server-verified OAuth login routed through `completeAuthenticatedSignIn` |
| `GET` | `/auth/oauth/google`, `/auth/oauth/github` (+ callbacks) | PKCE / State + Nonce | Browser OAuth flow and code exchange |
| `POST` | `/auth/mfa/challenge` | `limitOtpVerify` | Complete 2FA login or session-bound step-up (`mfa_token` + TOTP/recovery) |
| `POST` | `/auth/mfa/step-up` | `authenticateAllowPreWorkspace`, `limitOtpVerify` | Session-bound step-up TOTP verification and optional workspace switch |
| `POST` | `/auth/mfa/setup`, `/auth/mfa/verify`, `/auth/mfa/disable` | `authenticateAllowPreWorkspace` | TOTP enrollment, recovery codes generation, and TOTP-guarded disablement |
| `GET` | `/auth/workspaces` | `authenticateAllowPreWorkspace` | Return currently authorised workspaces, `account_state`, `active_workspace` |
| `GET` | `/auth/workspace/current` | `authenticateAllowPreWorkspace` | Return active workspace metadata, effective `permissions[]`, and assurance |
| `POST` | `/auth/workspaces/select` | `authenticateAllowPreWorkspace` | Bind pre-workspace session to an authorised workspace |
| `POST` | `/auth/workspaces/switch` | `authenticateAllowPreWorkspace` | Switch active workspace on the current session (enforces step-up MFA) |
| `POST` | `/auth/switch-institution` | `authenticateAllowPreWorkspace` | Multi-institution switcher backed by `selectOrSwitchWorkspace` & College check |
| `GET` | `/auth/profile`, `/auth/me`, `/auth/session` | `authenticateAllowPreWorkspace` | Authoritative user profile + live workspaces payload |
| `POST` | `/auth/token/refresh`, `/auth/refresh` | Refresh token/cookie | Rotate refresh & access tokens while revalidating live workspace status |
| `GET` / `DELETE` | `/auth/sessions`, `/auth/sessions/:id` | `authenticateAllowPreWorkspace` | List active sessions with `workspace_id` / `active_role`, revoke individual session |
| `GET` / `POST` / `DELETE` | `/auth/providers*` | `authenticateAllowPreWorkspace` / `authenticate` | Inspect linked providers, reauthenticated account linking & safe unlink |
| `POST` | `/auth/invitations`, `/auth/invitations/accept` | Admin role / `limitRegister` | Issue cryptographic invites & accept into `institutions[]` |
