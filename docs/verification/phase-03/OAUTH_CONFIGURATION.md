# SmartFace Phase 03 — OAuth Configuration & Security Controls

## 1. Google OAuth / OpenID Connect
- **Initiation**: `GET /api/v1/auth/google` (and `/auth/google`)
  - Uses Authorization Code flow with **PKCE (`S256`)**, cryptographic `state` (24 bytes), and OIDC `nonce` (24 bytes).
  - State, `codeVerifier`, `nonce`, `redirectUri`, and validated `portalOrigin` are stored in an HMAC-SHA256-signed `HttpOnly`, `SameSite=Lax` cookie (`smartface_oauth_state`, 10-minute TTL).
  - Scopes requested: `openid email profile`.
- **Callback & Token Verification**: `GET /api/v1/auth/google/callback` and `POST /api/v1/auth/google`
  - Validates `state` via `crypto.timingSafeEqual`, exchanges `code` + `codeVerifier` for `id_token`, and verifies `id_token` via `google-auth-library` (`verifyIdToken`) for signature, expiration, `audience === GOOGLE_CLIENT_ID`, `iss` in `['accounts.google.com', 'https://accounts.google.com']`, `email_verified === true`, and `nonce === stateCookie.nonce`.
- **Local Environment Status**: `GOOGLE_CLIENT_ID` is set in `backend/api/.env`, while `GOOGLE_CLIENT_SECRET` is unset (see `EXTERNAL_BLOCKERS.md`).

## 2. GitHub OAuth 2.0
- **Initiation**: `GET /api/v1/auth/github` (and `/auth/github`)
  - Uses Authorization Code flow with **PKCE (`S256`)** and cryptographic `state` (24 bytes) in the signed `smartface_oauth_state` cookie.
  - Scopes requested: `read:user user:email` (minimal; no `repo` permissions requested).
- **Callback & Email Retrieval**: `GET /api/v1/auth/github/callback` and `POST /api/v1/auth/github`
  - Validates `state` via `crypto.timingSafeEqual`, exchanges `code` (+ `redirect_uri` & `code_verifier` for web flow) at `https://github.com/login/oauth/access_token`, fetches `/user`, and always queries `/user/emails` to select a `verified` (preferring `primary && verified`) email address—handling private GitHub emails safely.
- **Local Environment Status**: `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are set in `backend/api/.env`, but live interactive browser OAuth against GitHub cannot be executed in headless automated tests (see `EXTERNAL_BLOCKERS.md`).

## 3. Account Linking & Redirect Allowlist
- **No Auto-Merge on Email Match**: Neither Google nor GitHub login automatically links to an existing account solely by email address. Unlinked email collisions return `409 ACCOUNT_LINK_REQUIRED` (API) or redirect to `/auth/auth-error?error=account_link_required` (web).
- **Authenticated Linking**: `POST /api/v1/auth/providers/:provider/link` requires `authenticate` + reauthentication (`current_password` or `mfa_code`) and verifies the provider identity is not already linked to another user.
- **Open-Redirect Protection**: `resolveSafePortalRedirect` restricts post-auth redirects to origins explicitly listed in `PORTAL_URL`, `CLIENT_URL`, `CORS_ORIGIN`, `CORS_ORIGINS`, `http://localhost:3001`, `http://localhost:3000`, and `https://ai-face-attendance-system-portal.vercel.app`.
