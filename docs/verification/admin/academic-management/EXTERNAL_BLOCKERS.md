# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — EXTERNAL BLOCKERS & ENVIRONMENT NOTES

**Audit Date:** 2026-12-06  
**Scope:** Environment constraints, external service limitations, and unexecuted verification boundaries for `/admin/academics`.

---

## 1. Unexecuted Scope / Verification Boundaries

| Area | Status | Reason & Mitigation |
| :--- | :---: | :--- |
| **Interactive Live-Browser E2E (Playwright/Chrome against running Next.js + API)** | `UNEXECUTED` | Automated backend E2E/unit tests (`test_academic_management_enterprise.js`, `test_admin_portal.js`, `test_admin_enterprise_full.js`) and full frontend static typecheck + production Next.js build (`tsc --noEmit` + `next build`, 59/59 routes) passed, but automated browser UI click-through against a live running frontend server was not executed in this environment. |
| **Facial Recognition Engine (`backend/ai/`)** | `POSTPONED (BY DESIGN)` | Excluded per Strict Design Lock requirements; untouched during Academic Structure Management implementation. |

---

## 2. External Service & Environment Constraints Observed

1. **Remote MongoDB Atlas WAN Latency (`MONGODB_URL`):**
   - Integration tests and API probes connect to a remote MongoDB Atlas cluster over WAN rather than an in-memory/localhost `mongod`, adding network RTT per database round-trip.
2. **Nexa LLM External Provider Model Deprecations (`test_nexa_phase2.js`):**
   - During `test_nexa_phase2.js`, external calls to Groq (`llama-3.1-8b-instant` -> `404 model_not_found`) and Gemini (`models/gemini-2.0-flash` -> `404`) failed externally before falling back cleanly so all 10 Nexa unit tests still passed. Updating default external provider model IDs is tracked outside Academic Structure Management scope.
3. **Test-Mode Email Mock (`NODE_ENV=test`):**
   - `test_database_isolation_and_integrity.js` runs with `[Email Mock]` output instead of live SMTP delivery.
4. **Windows Host Git TLS (`schannel: SEC_E_UNTRUSTED_ROOT`):**
   - On this Windows host, standard `git push` hits SChannel root trust issues and requires `git -c http.sslBackend=openssl push origin main`.

---

## 3. Release Impact

- **Zero code-level or architectural blockers** remain for Academic Structure Management (`0` syntax errors, `0` architecture boundary violations, `0` TypeScript errors, `0` failing backend test suites).
- Before production cutover, update external Nexa LLM model names if live AI assistance uses Groq/Gemini and run a smoke walkthrough on `/admin/academics` in a deployed staging browser.
