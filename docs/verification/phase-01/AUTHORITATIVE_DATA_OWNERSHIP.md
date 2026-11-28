# SmartFace Phase 01 — Authoritative Data Ownership

| Domain | Authoritative Store | Authoritative Model / Service | Secondary / Legacy Artifacts | Ownership Status |
|---|---|---|---|---|
| **Users & Auth Credentials** | MongoDB (`smartface.users`) | `models/User.js`, `services/authService.js`, `routes/auth.js` | Legacy `data/student_credentials.csv` (static seed/archive) | **VERIFIED** |
| **User Sessions & Refresh Tokens** | MongoDB (`smartface.usersessions`) | `models/UserSession.js`, `middleware/auth.js` | In-memory `global._revokedTestTokens` (test mode only) | **VERIFIED** |
| **Institutions & Subscriptions** | MongoDB (`smartface.colleges`) | `models/College.js`, `modules/institutions/tenantLifecycle.service.js`, `routes/superAdmin.js` | `services/collegeDbService.js` (external read-only CollegeDB lookup via `routes/colleges.js`) | **VERIFIED** |
| **Feature Flags** | MongoDB (`smartface.featureflags`) | `models/FeatureFlag.js`, `modules/feature-flags/featureFlags.service.js` | None | **VERIFIED** |
| **Attendance Records** | MongoDB (`smartface.attendances`) | `models/Attendance.js`, `services/studentAttendanceService.js`, `services/attendanceCalculator.js` | `services/supabaseAttendanceService.js` (**UNUSED** in `src/`); `core/attendance_system.py` + `data/Attendance_Logs/*.csv` (Python legacy/AI) | **VERIFIED** (MongoDB authoritative; Supabase service is dead code) |
| **Attendance Sessions & QR** | MongoDB (`smartface.sessions`) | `models/Session.js`, `utils/attendanceQr.js`, `routes/sessions.js` | None | **VERIFIED** |
| **Leave & Attendance Disputes** | MongoDB (`smartface.leaves`, `smartface.attendancedisputes`) | `models/Leave.js`, `models/AttendanceDispute.js`, `routes/leave.js`, `routes/attendance.js` | None | **VERIFIED** |
| **Guardian Relationships** | MongoDB (`smartface.guardianrelationships`, `guardianinvitations`) | `models/GuardianRelationship.js`, `services/guardianService.js` | Legacy `User.children` / `User.linked_children` synced via `syncLegacyUserLinks` | **VERIFIED** |
| **Biometric Embeddings** | MongoDB (`smartface.biometricprofiles`) + Python `data/face_encodings_arcface.pkl` | `models/BiometricProfile.js` (Node metadata), `backend/ai/` (ArcFace inference) | `data/avatars/`, `data/dataset/` | **PARTIAL** (Node/Python split by design; face engine postponed) |
| **Notifications & Announcements** | MongoDB (`smartface.notifications`, `announcements`) | `models/Notification.js`, `services/notificationService.js`, `infrastructure/websocket/websocket.server.js` | None | **VERIFIED** |
| **Audit & Security Logs** | MongoDB (`smartface.attendanceauditlogs`, `securitylogs`, `systemauditlogs`) | `models/AttendanceAuditLog.js`, `models/SecurityLog.js`, `models/SystemAuditLog.js`, `services/auditService.js` | None | **VERIFIED** |
| **Academic Assignments / Exams / Results** | None (stubs in `routes/academic.js`) | `routes/academic.js` lines 542–567 return `[]` / `{ cgpa: null, results: [] }` | None | **MISSING** (causes `run_academic_validation.js` failure) |
| **Commercial Billing / CRM** | External Stripe / CRM (unconfigured) | `services/billingService.js`, `services/commercialAnalyticsService.js` | None | **BLOCKED** (requires `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, CRM) |
