# SmartFace Phase 01 — Independent Source Code Audit

- **Audit Date**: 2026-11-28
- **Git Revision**: `913bea050b51ec59d8976aadb6f3364c3d6954a8`
- **Branch**: `main`
- **Uncommitted Changes Preserved**: `mobile/lib/features/chatbot/services/voice_assistant_service.dart`
- **Operating Mode**: Read-only source audit and test execution (no Phase 02 refactoring or feature additions performed).

---

## 1. Repository & Deployment Entry Points (Task 01)

| Component | Entry Point | Runtime / Build Config | Reachability |
|---|---|---|---|
| **Node.js API Gateway** | `backend/api/src/app.js` (exports `app`, starts server when `require.main === module`), `backend/api/src/server.js` | `backend/api/package.json` (`"start": "node src/app.js"`), `backend/api/Dockerfile` (`CMD ["node", "src/app.js"]`), `backend/api/railway.json` | **VERIFIED** |
| **Python AI Service** | `backend/ai/app/main.py` (`FastAPI(lifespan=lifespan)`) | `backend/ai/Dockerfile`, `backend/ai/railway.json`, `backend/ai/requirements.txt` | **IMPLEMENTED_UNVERIFIED** (12/13 pytest passed; `test_immutable_core_files_hashes` failed) |
| **Next.js Portal** | `portal/src/app/layout.tsx`, `portal/src/app/page.tsx` | `portal/package.json` (`next 15.1.12`, `react 19.0.0`), `portal/src/middleware.ts` | **VERIFIED** (`tsc --noEmit` exit `0`) |
| **Next.js Landing** | `landing/app/layout.tsx`, `landing/app/page.tsx` | `landing/package.json` | **VERIFIED** (`tsc --noEmit` exit `0`) |
| **Flutter Mobile Client** | `mobile/lib/main.dart` | `mobile/pubspec.yaml` | **IMPLEMENTED_UNVERIFIED** (`flutter analyze` running/slow in environment) |
| **Monorepo Workspace** | `package.json` (`workspaces: ["portal", "landing", "backend/api", "packages/*"]`), `turbo.json` | `.github/workflows/ci.yml`, `cd.yml`, `verify.yml` | **PARTIAL** (`ci.yml` executes `npm run lint` + 3 unit tests, not full `npm test` or Playwright) |

---

## 2. Backend Architecture Assessment (Tasks 02–06)

### 2.1 Mounted Route Topology
- `backend/api/src/app.js` mounts:
  - `/api/v1` -> `src/api/v1/index.js` (role-specific surfaces `/student`, `/teacher`, `/admin`, `/parent`, `/super-admin`, `/auth`, `/` + legacy-compatible v1 mounts).
  - Legacy/root & `/api/*` mounts for `/auth`, `/demo`, `/colleges`, `/sessions`, `/attendance`, `/attendance/accuracy`, `/super-admin`, `/leave`, `/security`, `/notifications`, `/telemetry`, `/management`, `/teacher`, `/academic`, `/parent`, `/reports`, `/api` (`apiCompat.js`), `/analytics` (with 30s `cacheJson`), `/`, `/sis`, `/white-label`, `/billing`, `/customer-success`, `/demo-env`, `/commercial`, `/tender-compliance`.
- **Observation**: Because `app.js` mounts both `/api/v1/*` and root/`/api/*` aliases, every route is reachable at 3 prefixes, increasing surface area and requiring consistent rate-limiting (`limitGeneralApi` is applied globally).

### 2.2 Domain Modules & Legacy Layering
- **Genuine Business Modules**:
  - `modules/nexa/` (orchestrator, intent-router, provider-router, groq/gemini providers, tool-authorisation, input/output validation, conversation memory, ai-metrics) — actively used by `routes/ai.js`.
  - `modules/entitlements/entitlements.service.js`, `modules/feature-flags/featureFlags.service.js`, `modules/institutions/tenantLifecycle.service.js` — actively mounted via `api/v1/super-admin/saas.routes.js` and tested in `run_enterprise_v1_validation.js`.
- **Thin Re-Export Facades (Architectural Gap)**:
  - `modules/attendance/index.js`, `modules/auth/index.js`, `modules/audit/index.js`, `modules/forecasting/index.js`, `modules/guardian-relationships/index.js`, `modules/notifications/index.js`, `modules/qr/index.js` merely re-export `services/*`, `repositories/*`, and `utils/*`.
- **Partially Adopted Controllers/Repositories**:
  - `src/controllers/` (7 files) and `src/repositories/` (4 files) are mostly unused by `src/routes/*.js`, which continue to query Mongoose models directly (`auth.js` 2,527 lines, `attendance.js` 1,765 lines, `adminOperations.js` 1,318 lines, `analytics.js` 1,016 lines, `management.js` 997 lines, `parent.js` 989 lines).
- **Incomplete Entitlement Enforcement**:
  - `requireEntitlement()` middleware exists in `modules/entitlements/entitlements.service.js`, but is not yet attached to operational routes (`sis.js`, `whiteLabel.js`, `ai.js`, `teacher.js`).

### 2.3 Authorisation Architecture
- `shared/security/rbac.js` is now the single authoritative permission matrix, with `config/rbac.js`, `security/rbac.js`, and `security/roleMiddleware.js` delegating to it.
- **Residual Duplication**: `routes/management.js` still defines a local `ROLE_HIERARCHY` constant (lines 18–27), and some routes rely on `requireRole([...])` without granular `requirePermission(...)`.

### 2.4 Database Migration Framework
- `migrations/migrate.js` + `migrations/001_enterprise_indexes_and_lifecycle.js` exist and pass `--dry-run`.
- **Gap**: No distributed lock for concurrent migration runs; `001` relies on `createIndex(..., { unique: true })` which would fail if pre-existing duplicate `(student_email, session_id)` or `(parent_email, student_email)` documents exist in a dirty DB without prior deduplication.
