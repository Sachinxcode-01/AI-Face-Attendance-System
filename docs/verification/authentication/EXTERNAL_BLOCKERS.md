# External & Environment Blockers

1. **Google Web OAuth Client Secret Unset Locally (`backend/api/.env`)**:
   - `GOOGLE_CLIENT_ID` is `SET`, while `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URI` are `UNSET`.
   - Impact: Interactive Google authorization-code exchange cannot run against live Google OAuth servers from this local workspace until configured in environment secrets (`needs_validation` on live staging/production).
2. **Explicit OAuth Redirect URIs Unset**:
   - `GOOGLE_REDIRECT_URI` and `GITHUB_REDIRECT_URI` are `UNSET` (`GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are `SET`).
   - Action required: Register exact web (`https://<portal-domain>/auth/oauth/callback`) and mobile deep-link/backend callback URLs in Google Cloud Console and GitHub OAuth App settings before production cutover.
3. **Interactive Email Delivery / Live Inbox Verification**:
   - Local tests use mocked email transport (`[Email Mock]`) or dry test addresses; live Resend DNS/DKIM inbox delivery is documented as an external deployment check.
4. **Mobile Device Deep-Link & Native Sign-In Validation**:
   - Android Play Services SHA-1 keystore fingerprint registration (`GoogleSignIn` `ApiException: 10`), iOS keychain entitlement signing, and `smartface://auth/callback` custom scheme routing require real emulator/device execution.
5. **Pre-Existing Unrelated Dirty Tree Items (Untouched)**:
   - `backend/api/.env.example`, `backend/api/src/modules/nexa/providers/*`, `backend/api/tests/unit/test_ai_gateway_providers.js` were modified outside this task and intentionally left untouched.
   - Pre-existing `test_demo_roles_e2e.js` step 5 fails on seeded attendance date streak assertion (`Expected active streak >=1, got 0`) unrelated to unified authentication.
