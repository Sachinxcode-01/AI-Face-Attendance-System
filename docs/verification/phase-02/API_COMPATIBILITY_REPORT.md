# SmartFace Phase 02 — API Compatibility Report

- **Web Portal (`portal/src/lib/api.ts`)**: All legacy/root and `/api/*` endpoints (`/auth/*`, `/attendance/*`, `/teacher/*`, `/parent/*`, `/leave/*`, `/sessions/*`, `/academic/*`, `/management/*`, `/super-admin/*`, `/analytics/*`, `/notifications/*`, `/reports/*`, `/ai/*`) remain mounted in `backend/api/src/app.js` with unchanged request/response contracts.
- **Flutter Mobile Client (`mobile/lib/`)**: All `/api/v1/*` and root endpoints remain preserved.
- **Versioned Role Surfaces (`/api/v1/{student,teacher,admin,parent,super-admin}/*`)**: Implemented with strict server-side role & tenant guards and verified via `run_enterprise_v1_validation.js`.
- **Error Envelope Compatibility**: `shared/errors/errorHandler.js` returns both `detail` (for legacy portal/test compatibility) and `{ success: false, error: { code, message }, meta: { requestId } }`.
