# OAuth Configuration & Verification Status

## Implemented Provider Flows (`backend/api/src/modules/auth/oauth/`)

1. **Google (`google.service.js`, `google.controller.js`)**:
   - Web authorization-code exchange with OAuth `state` validation and server-side profile resolution routed through `completeAuthenticatedSignIn`.
   - Mobile Google ID token verification via `google-auth-library` (`verifyIdToken`) with audience validation against configured Google Client IDs.
   - Server-side `role` selection removed from pre-login requirements; OAuth accounts never bypass institutional provisioning or MFA.
2. **GitHub (`github.service.js`, `github.controller.js`)**:
   - Web authorization-code exchange (`read:user`, `user:email` minimal scopes) with server-side `state` binding, primary verified email lookup, and routing through `completeAuthenticatedSignIn`.
3. **LinkedIn (`linkedin.service.js`)**: Preserved compatible provider completion via `completeAuthenticatedSignIn`.
4. **Secure Account Linking (`oauth-link.service.js` & `auth.js`)**:
   - Unrecognized email matching never silently auto-merges accounts across providers; instead issues a short-lived signed `link_token` requiring re-authentication (`current_password`, OTP, or MFA) on `/auth/providers/complete-link`.
   - `/auth/providers/:provider/link/init` and `DELETE /auth/providers/:provider` enforce re-authentication and block removing the final usable authentication method.

## Local Environment Configuration Check (`backend/api/.env`)

- `GOOGLE_CLIENT_ID`: **SET**
- `GOOGLE_CLIENT_SECRET`: **UNSET** (blocks live interactive Google web OAuth callback exchange until configured in hosting environment)
- `GOOGLE_REDIRECT_URI`: **UNSET**
- `GITHUB_CLIENT_ID`: **SET**
- `GITHUB_CLIENT_SECRET`: **SET**
- `GITHUB_REDIRECT_URI`: **UNSET** (uses default derived callback URL; explicit redirect URI recommended per environment)

## Automated OAuth Test Coverage
- Unit/integration harnesses (`test_google_oauth_enterprise.js`, `test_github_oauth_enterprise.js`) verify OAuth code/token handling, account suspension (`403`), revoked membership blocking (`403`), MFA enforcement, account-linking protection, and workspace payload generation using controlled provider stubs. Live external Google/GitHub browser handshakes were not executed (see `EXTERNAL_BLOCKERS.md`).
