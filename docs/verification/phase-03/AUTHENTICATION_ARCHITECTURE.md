# SmartFace Phase 03 — Authentication Architecture

## 1. Authoritative Identity Authority
- **Single Identity Authority**: `backend/api` (Node.js / Express) owns all user authentication, registration, OTP verification, password recovery, OAuth 2.0 / OIDC callbacks, TOTP MFA, session lifecycle, and institutional invitations.
- **Conflicting Dead Code Removed**: Removed orphaned `backend/api/src/controllers/authController.js` which referenced nonexistent `AuthService.loginWithPassword`, `AuthService.sendLoginOtp`, and `AuthService.verifyLoginOtp` methods.
- **Service-to-Service Boundary Preserved**: `backend/ai` retains its dedicated `verify_internal_token` (`X-Internal-Token` compared via `hmac.compare_digest` against `AI_INTERNAL_TOKEN`) for internal `/v1/face/*`, `/v1/admin/faces/train`, and `/internal/health` calls. No user authentication exists in `backend/ai`.

## 2. Modular Backend Structure (`backend/api/src/modules/auth/`)
- `modules/auth/index.js`: Unified export facade (`AuthService`, `totpService`, `sessionService`, `otpService`, `authPolicy`, `googleProvider`, `githubProvider`).
- `modules/auth/policies/authPolicy.js`: Password strength policy (`validatePasswordPolicy`), timing-safe string comparison (`timingSafeEqualStr`), open-redirect origin allowlist (`resolveSafePortalRedirect`), privileged role classification (`PRIVILEGED_ROLES`, `PUBLIC_SELF_REGISTER_ROLES`).
- `modules/auth/sessions/session.service.js`: `UserSession` creation (`registerSession`), refresh token rotation & reuse/theft detection (`rotateRefreshToken`), session revocation (`revokeAllUserSessions`), `HttpOnly` refresh cookie helpers (`refreshCookieOptions`, `clearRefreshCookie`), and response formatting (`formatAuthResponse`).
- `modules/auth/verification/otp.service.js`: Cryptographically random 6-digit OTPs (`crypto.randomInt`), purpose- and email-bound SHA-256 storage (`hashOtp`), resend cooldown (`checkResendCooldown`), and atomic single-use redemption (`verifyAndConsumeOtp` via `Otp.findOneAndDelete`).
- `modules/auth/oauth/google.provider.js`: HMAC-signed OAuth state/PKCE/nonce cookie (`signOAuthStateCookie`, `verifyOAuthStateCookie`), Google ID token verification (`verifyGoogleIdToken` validating issuer, audience, `email_verified`, and `nonce`).
- `modules/auth/oauth/github.provider.js`: GitHub authorization code exchange with PKCE `code_verifier` & `redirect_uri`, and verified email retrieval from `/user/emails` (`exchangeGithubCodeForUser`).
- `modules/auth/tests/auth_phase03.test.js`: Phase 03 authentication security & concurrency regression suite.

## 3. Data Models
- `models/User.js`: Stores bcrypt-12 password hashes, `role` enum (`student`, `teacher`, `parent`, `admin`, `super_admin`, `hod`, `principal`, `management`), `account_status`, `lockoutUntil` / `failedLoginAttempts`, `oauth_providers[]`, `mfa` (AES-256-GCM encrypted TOTP secret + SHA-256 recovery code hashes), `institutions[]`, and `password_changed_at`.
- `models/Otp.js`: Stores purpose-bound (`login`, `email_verification`, `password_reset`) SHA-256 OTP hashes with TTL auto-expiry, attempt counter, and `deliveryStatus`.
- `models/UserSession.js`: Stores SHA-256 hashes of active `accessToken` and `refreshToken`, `refreshTokenFamily`, `revokedRefreshTokenHashes[]`, `remember_me` flag, and TTL expiry.
- `models/Invitation.js`: Stores SHA-256 `token_hash`, target `email`, `role`, `college_id`, `status`, and `expires_at`.
