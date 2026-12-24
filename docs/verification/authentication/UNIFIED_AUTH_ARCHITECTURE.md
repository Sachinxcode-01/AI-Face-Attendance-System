# SmartFace Unified Authentication Architecture

## Core Design Principles

1. **One Identity**: Every user owns a single canonical `User` document keyed by normalized email in MongoDB (`backend/api/src/models/User.js`), sharing credentials, OAuth links (`oauth_providers[]`), MFA secrets (`mfa`), and account status across Next.js (`portal/`) and Flutter (`mobile/`).
2. **One Unified Login**: Both `portal/src/app/auth/login/page.tsx` and `mobile/lib/features/auth/screens/login_screen.dart` authenticate identity without pre-login role selection.
3. **Separation of Authentication & Authorisation**:
   - Authentication establishes verified identity and session assurance (`mfa_verified`, `auth_assurance`, `UserSession`).
   - Authorisation resolves active institutional/platform memberships (`resolveUserWorkspaces`), effective permissions (`evaluateEffectivePermissions`), and active workspace context per session (`UserSession.workspace_id`).
4. **Shared Backend**: Both web (`portal`) and mobile (`mobile`) use `/api/v1/auth/*` (and `/auth/*` compatibility aliases) backed by `backend/api/src/routes/auth.js`, `modules/auth/*`, and `modules/access-control/*`.

## Authentication & Resolution Pipeline

```text
User Identity Submission (Password / OTP / Google / GitHub / Invite)
        │
        ▼
Identity & Account Status Validation (`login.policy.js`)
        │
        ▼
MFA Challenge when MFA enabled (`completeAuthenticatedSignIn` -> `mfa_token`)
        │
        ▼
Authoritative Workspace Resolution (`resolveUserWorkspaces`)
   ├── 0 workspaces  ──► Pre-workspace Session (`workspace_pending: true`, `/auth/pending-access`)
   ├── 1 workspace   ──► Auto-bound Active Session (Dashboard for role)
   └── >1 workspaces ──► Pre-workspace Session (`requires_workspace_selection: true`, `/auth/select-workspace`)
                           └── Select Workspace + Step-up MFA if required ──► Active Session
```

## Module Layout

- `backend/api/src/modules/access-control/`:
  - `permission-evaluation.service.js`: effective permissions + mandatory MFA policy rules
  - `workspace-resolution.service.js`: authoritative workspace listing & pending-state classification
  - `workspace-switching.service.js`: workspace selection/switching, MFA step-up validation, atomic token rotation
- `backend/api/src/modules/auth/sessions/`:
  - `auth-completion.service.js`: unified post-identity workspace binding across password, OTP, OAuth, MFA, and invite flows
  - `session.service.js`: session creation, formatting, cookie delivery, and refresh token rotation
- `backend/api/src/middleware/auth.js`: `authenticate`, `authenticateAllowPreWorkspace`, `requireRole`, `requirePermission`, plus `X-Workspace-Id` cross-tab protection
