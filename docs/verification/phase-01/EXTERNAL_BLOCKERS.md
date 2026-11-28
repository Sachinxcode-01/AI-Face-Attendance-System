# SmartFace Phase 01 — External Blockers

| Blocker | Affected Capability | Evidence / Missing Requirement | Safe Current Behaviour |
|---|---|---|---|
| **Stripe Credentials** | Paid subscription checkout & webhook reconciliation | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` not configured in `.env` | `POST /billing/checkout` and `POST /billing/webhook` fail closed with HTTP `503`. |
| **Google & GitHub OAuth Live Provider Credentials** | Live end-to-end OAuth token exchange against Google/GitHub | Live OAuth callback/token exchange cannot be exercised in headless automated tests without interactive browser + real OAuth client secrets | `auth.js` routes exist (`/auth/google`, `/auth/github`, callbacks); token validation paths tested with mocked/invalid tokens only. |
| **External CRM Integration** | Sales pipeline & forward ARR forecasting | No CRM provider configured | `commercialAnalyticsService.getSalesPipeline()` returns `crmConfigured: false`, `stages: []`. |
| **Distributed Staging Cluster** | Multi-node load testing, live chaos failover, and DR restoration timing | Local single-machine environment only | Earlier `LOAD_TEST_BENCHMARK_REPORT.json` and `CHAOS_ENGINEERING_REPORT.json` are synthetic local/spec checks only, not distributed staging evidence. |
| **Independent Third-Party Pen-Test** | External security certification | No independent external pen-test conducted | Earlier `MULTI_TENANT_PENETRATION_TEST_REPORT.json` is an internal `SIMULATED_TENANT_SECURITY_SPECIFICATION_AUDIT`. |
| **Facial Recognition Engine Phase** | ArcFace model / threshold / inference upgrades | Explicitly postponed per Phase 01 directive | Existing `backend/ai/` and `core/` inference code left untouched. |
