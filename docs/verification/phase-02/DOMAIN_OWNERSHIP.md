# SmartFace Phase 02 — Domain Ownership

| Domain | Authoritative Module / Service | Authoritative Model(s) | Notes |
|---|---|---|---|
| **Attendance** | `modules/attendance/` (`attendance.{service,repository,calculator,policy,schema,events}.js`) | `Attendance` | Single deterministic basis-point calculator & repository; `services/attendanceCalculator.js` and `repositories/attendanceRepository.js` are compatibility adapters |
| **Auth & Identity** | `services/authService.js`, `services/totpService.js`, `routes/auth.js` | `User`, `UserSession`, `Otp`, `Invitation` | Exposed via `modules/auth/index.js` |
| **RBAC & Authorisation** | `shared/security/rbac.js` | `Role`, `Permission`, `RolePermission` | Single source of truth for `ROLES`, `ROLE_HIERARCHY`, `PERMISSIONS`, `hasPermission`, `requirePermission` |
| **Institutions & Tenant Lifecycle** | `modules/institutions/tenantLifecycle.service.js`, `routes/superAdmin.js` | `College`, `SystemAuditLog` | Idempotent provisioning, suspension, reactivation, offboarding, export |
| **Entitlements** | `modules/entitlements/entitlements.service.js` | `College` | Enforced on `routes/sis.js` (`sis_sync`) and `routes/whiteLabel.js` (`white_label`) |
| **Feature Flags** | `modules/feature-flags/featureFlags.service.js` | `FeatureFlag`, `SystemAuditLog` | Global + per-college rollout flags |
| **QR Tokens** | `utils/attendanceQr.js` (via `modules/qr/index.js`) | `Session` | HMAC-SHA256 rotating QR tokens with epoch & replay protection |
| **Guardian Relationships** | `services/guardianService.js` (via `modules/guardian-relationships/index.js`) | `GuardianRelationship`, `GuardianInvitation` | Ward access verification & revocation |
| **Notifications** | `services/notificationService.js`, `infrastructure/websocket/websocket.server.js` | `Notification`, `NotificationDelivery` | Single in-app, email, and WebSocket pipeline |
| **Nexa AI** | `modules/nexa/` | `NexaConversation`, `AIUsageRecord`, `AIModelMetrics`, `AssistantFeedback` | Orchestrator, provider-router, tool-authorisation |
| **Billing & Commercial** | `services/billingService.js`, `services/commercialAnalyticsService.js` | `College` | Fails closed (`503`) when `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` unconfigured |
