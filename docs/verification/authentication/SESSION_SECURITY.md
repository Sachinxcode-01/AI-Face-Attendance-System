# Session Security Architecture

## Web Sessions (`portal/`)
- **Access Tokens**: Signed HS256 JWT (`5-minute` MFA/step-up token, standard session JWT), persisted alongside workspace metadata (`sf_workspace_id`, `sf_workspace_pending`, `sf_workspaces`, `sf_active_workspace`, `sf_account_state`).
- **Refresh Rotation**: HttpOnly cookie (`sf_refresh_token`, `SameSite=Lax`, `Secure` in production HTTPS) with SHA-256 hash persistence in `UserSession.refreshTokenHash`, family tracking (`refreshTokenFamily`), and reuse revocation (`usedRefreshTokenHashes[]`).
- **Session Rotation on Switch**: Selecting or switching workspaces rotates both the access token and refresh token in `UserSession` (`workspace-switching.service.js`), invalidating the prior workspace token immediately.
- **Cross-Tab Integrity**: `X-Workspace-Id` request header validated in `backend/api/src/middleware/auth.js` (`409 WORKSPACE_CONTEXT_MISMATCH`); `BroadcastChannel('sf_auth_sync')` and `storage` listeners in `AuthContext.tsx` synchronize state across tabs.
- **Revocation**: `DELETE /api/v1/auth/sessions/:id`, `POST /api/v1/auth/logout`, `POST /api/v1/auth/sessions/logout-all`, password resets, and `assignOrRevokeRole` delete `UserSession` rows (and record `tokenHash` in `_revokedTestTokens` under `NODE_ENV=test`) for immediate enforcement.

## Mobile Sessions (`mobile/`)
- Stored strictly in `FlutterSecureStorage` (`SecureTokenStorage` & `SessionManager`) using OS keystore/keychain (`IOSOptions(accessibility: KeychainAccessibility.first_unlock)`).
- Never exposes OAuth client secrets inside client bundles; blocks release-mode HTTP API URL overrides (`EnvConfig.updateApiUrl`).
- Uses `Completer<bool>` locking in both `network/api_service.dart` (`InterceptingClient`) and `services/api_service.dart` so concurrent `401` responses serialize around one refresh call cleanly.
