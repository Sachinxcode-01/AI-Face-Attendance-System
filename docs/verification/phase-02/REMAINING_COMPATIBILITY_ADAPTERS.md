# SmartFace Phase 02 — Remaining Compatibility Adapters

| Adapter File | Authoritative Target | Reason Retained | Removal Condition |
|---|---|---|---|
| `src/services/attendanceCalculator.js` | `src/modules/attendance/attendance.calculator.js` | Preserves imports in `services/studentAttendanceService.js`, `routes/attendance.js`, `routes/analytics.js`, and unit tests | Update all remaining `require('../services/attendanceCalculator')` callers to `require('../modules/attendance').calculator` |
| `src/repositories/attendanceRepository.js` | `src/modules/attendance/attendance.repository.js` | Preserves imports in `controllers/attendanceController.js` and `controllers/parentController.js` | Remove once legacy `controllers/` are retired or migrated |
| `src/config/rbac.js` | `src/shared/security/rbac.js` | Preserves imports in `middleware/auth.js` | Update `middleware/auth.js` to import `../shared/security/rbac` |
| `src/security/rbac.js`, `src/security/roleMiddleware.js`, `src/security/roles.js` | `src/shared/security/rbac.js` | Preserves imports in `tests/unit/test_security_controls.js` and legacy routes | Update test and route imports to `shared/security/rbac` |
| `src/infrastructure/{cache,database,queues,monitoring}/index.js` | `src/utils/{cache,queueManager}.js`, `src/config/database.js`, `src/monitoring/*` | Provides clean infrastructure import boundary without breaking legacy `utils/*` callers | Move underlying implementations into `src/infrastructure/*` in a later cleanup |
| Legacy root & `/api/*` mounts in `src/app.js` | `src/api/v1/index.js` | Required for existing web portal (`portal/src/lib/api.ts`) and Flutter mobile app (`mobile/lib/`) backward compatibility | Deprecate after migrating web and Flutter clients to `/api/v1/*` |
