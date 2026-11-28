# SmartFace Phase 02 — Migration Map

## Files Created
- `backend/api/src/modules/attendance/attendance.calculator.js` (authoritative calculator moved from `services/attendanceCalculator.js`)
- `backend/api/src/modules/attendance/attendance.repository.js` (authoritative repository moved from `repositories/attendanceRepository.js`)
- `backend/api/src/modules/attendance/attendance.policy.js`
- `backend/api/src/modules/attendance/attendance.schema.js`
- `backend/api/src/modules/attendance/attendance.events.js`
- `backend/api/src/modules/attendance/attendance.service.js`
- `backend/api/src/api/v1/student/{dashboard,profile,attendance,disputes,leave}.routes.js`
- `backend/api/src/api/v1/teacher/{sessions,leave}.routes.js`
- `backend/api/src/api/v1/admin/management.routes.js`
- `backend/api/src/api/v1/parent/wards.routes.js`
- `backend/api/scripts/check-architecture.js`

## Files Modified
- `backend/api/src/modules/attendance/index.js` (deliberate public interface)
- `backend/api/src/services/attendanceCalculator.js` (converted to compatibility adapter)
- `backend/api/src/repositories/attendanceRepository.js` (converted to compatibility adapter)
- `backend/api/src/security/roles.js` (converted to compatibility adapter delegating `ROLES` & `ROLE_HIERARCHY` to `shared/security/rbac.js`)
- `backend/api/src/routes/management.js` (removed local `ROLE_HIERARCHY` duplicate; imports `shared/security/rbac.js`)
- `backend/api/src/routes/sis.js` (enforced `requireEntitlement('sis_sync')`)
- `backend/api/src/routes/whiteLabel.js` (enforced `requireEntitlement('white_label')` on mutations)
- `backend/api/src/app.js`, `backend/api/src/server.js`, `backend/api/package.json`, `backend/api/Dockerfile` (eliminated `app.js <-> server.js` circular dependency; standardized entry point to `src/server.js` and added `arch:check` script)

## Files Removed & Justification
- `backend/api/src/services/supabaseAttendanceService.js` — **Removed**. Phase 01 audit confirmed 0 callers anywhere in `backend/api/src/` or `tests/`, and MongoDB (`Attendance` model) is the authoritative attendance store.

## Rollback Instructions
- Revert the Phase 02 commit (`git revert <commit-hash>`) to restore `src/app.js` as the direct entry point, `services/attendanceCalculator.js` / `repositories/attendanceRepository.js` as direct implementations, and `services/supabaseAttendanceService.js`. No destructive database schema changes were made in Phase 02.
