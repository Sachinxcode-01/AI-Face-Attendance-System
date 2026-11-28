# SmartFace Phase 03 — Session Security Report

## 1. Backend Session & Token Architecture
- **Access Tokens**: Short-lived HS256 JWTs (`ACCESS_TOKEN_EXPIRE_MINUTES`, default 15 minutes) with unique `jti` (`crypto.randomUUID()`).
- **Refresh Tokens**: 32-byte cryptographically random opaque tokens stored hashed (SHA-256) in `UserSession.refreshTokenHash`.
  - **Rotation & Reuse Detection**: `POST /auth/token/refresh` rotates both access and refresh tokens, appending the previous `refreshTokenHash` to `revokedRefreshTokenHashes`. Presenting a previously rotated refresh token triggers immediate deletion of the entire `UserSession` family and logs a `ROLE_VIOLATION` security event.
  - **Remember Me**: Standard sessions expire in 7 days; `remember_me: true` sets a 30-day session and cookie expiry.
- **Cookie Security (Browser Clients)**:
  - Refresh tokens are delivered to browser clients (`req.headers.origin` present) exclusively via the `smartface_refresh` `HttpOnly` cookie (`Secure` in production, `SameSite=None` in production / `Lax` in dev, `path: '/'`), and omitted from the JSON body.
  - Fixed duplicate `maxAge` and `path` object keys in `refreshCookieOptions` and `clearRefreshCookie`.
- **Middleware Enforcement (`middleware/auth.js`)**:
  - Rejects `mfa_pending` and `isDemo` tokens.
  - Verifies active `UserSession` by SHA-256 `tokenHash` on every request.
  - Queries `User` from MongoDB to enforce real-time `account_status === 'active'`, `password_changed_at` invalidation, and authoritative `role` / `college_id` (reflecting immediate role or institution revocation).
- **Revocation Endpoints**:
  - `POST /auth/logout`: Revokes current session and clears `smartface_refresh` cookie.
  - `POST /auth/logout-all` / `POST /auth/sessions/logout-all`: Revokes all other active sessions for the user.
  - `DELETE /auth/sessions/:id`: Revokes a specific device session owned by `req.userEmail`.
  - `POST /auth/reset-password`: Revokes all active sessions for the user.
  - `POST /auth/change-password`: Revokes all other active sessions for the user.

## 2. Client Storage Findings
- **Mobile (`mobile/`)**:
  - `SecureTokenStorage` (`mobile/lib/core/network/secure_token_storage.dart`) and `SessionManager` (`mobile/lib/features/auth/controllers/session_manager.dart`) store `sf_auth_token` and `sf_refresh_token` in `FlutterSecureStorage` (Android Keystore / iOS Keychain `KeychainAccessibility.first_unlock`).
  - `SharedPreferences` stores only non-secret UI/config flags (`sf_onboarding_completed`, `saved_api_url`, etc.).
- **Web Portal (`portal/`)**:
  - Refresh token is stored in the backend-issued `HttpOnly` cookie (`smartface_refresh`) and sent via `credentials: 'include'`.
  - Short-lived access token (`sf_token`) is stored in `document.cookie` and `localStorage` so Next.js Edge `middleware.ts` and client `apiFetch` can read it. This is a documented architectural trade-off of the current Next.js + separate Express API origin design; migrating `sf_token` to a BFF `HttpOnly` session cookie is recommended before full production hardening.
