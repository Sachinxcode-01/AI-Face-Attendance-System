# SmartFace Phase 01 — Module Dependency Map

```text
Entry Points:
  backend/api/src/app.js ──┬──► src/server.js (HTTP + WS lifecycle)
                           ├──► src/config/{env,app.config,database,rbac,supabase}.js
                           ├──► src/shared/{errors,middleware,security}/*
                           ├──► src/api/v1/index.js
                           └──► src/routes/*.js (28 route files)

Role-Based API v1 Surfaces (src/api/v1/):
  ├── auth/index.js        ──► routes/auth.js
  ├── student/index.js     ──► models/*, services/{studentAttendanceService,attendanceCalculator}, routes/{attendance,academic,leave,notifications,reports,ai}
  ├── teacher/index.js     ──► routes/{teacher,sessions,leave,notifications,ai}
  ├── admin/index.js       ──► routes/{management,adminOperations,academic,leave,security,analytics,reports,notifications,ai}
  ├── parent/index.js      ──► routes/{parent,notifications,ai}
  ├── super-admin/index.js ──► routes/{superAdmin,billing,commercialAnalytics,customerSuccess,tenderCompliance,whiteLabel,sis,ai} + saas.routes.js
  └── shared/index.js      ──► /ai/status

Domain Modules (src/modules/):
  ├── nexa/                   [GENUINE MODULE] orchestrator, intent-router, provider-router, tools, security, memory, monitoring
  ├── institutions/           [GENUINE MODULE] tenantLifecycle.service.js ──► models/{College,User,Session,Attendance,SystemAuditLog}
  ├── entitlements/           [GENUINE MODULE] entitlements.service.js    ──► models/College
  ├── feature-flags/          [GENUINE MODULE] featureFlags.service.js    ──► models/{FeatureFlag,SystemAuditLog}
  ├── attendance/index.js     [THIN FACADE]    re-exports services/studentAttendanceService, attendanceCalculator, repositories/attendanceRepository
  ├── auth/index.js           [THIN FACADE]    re-exports services/{authService,totpService}
  ├── audit/index.js          [THIN FACADE]    re-exports services/auditService
  ├── forecasting/index.js    [THIN FACADE]    re-exports services/attendanceCalculator
  ├── guardian-relationships/ [THIN FACADE]    re-exports services/guardianService
  ├── notifications/index.js  [THIN FACADE]    re-exports services/notificationService
  └── qr/index.js             [THIN FACADE]    re-exports utils/attendanceQr

Infrastructure (src/infrastructure/):
  ├── database/index.js       ──► config/database.js
  ├── cache/index.js          ──► utils/cache.js (Redis + in-memory fallback)
  ├── queues/index.js         ──► utils/queueManager.js (BullMQ + in-memory fallback)
  ├── websocket/              ──► websocket.server.js + websocket.auth.js ──► services/{authService,notificationService,teacherService}, models/{User,UserSession}
  └── monitoring/index.js     ──► monitoring/{metrics,tracer}.js

Confirmed Architectural Violations:
  1. src/routes/{auth,attendance,adminOperations,analytics,management,parent,teacher,academic}.js bypass src/controllers/ and src/repositories/, querying Mongoose models directly.
  2. 7 of 11 src/modules/* directories are thin re-export facades rather than self-contained domain boundaries.
  3. routes/management.js duplicates ROLE_HIERARCHY locally instead of importing shared/security/rbac.js.
  4. services/supabaseAttendanceService.js is orphaned (zero callers in src/).
```
