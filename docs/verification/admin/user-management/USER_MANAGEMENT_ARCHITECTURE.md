# SMARTFACE USER MANAGEMENT CENTRE — MODULE ARCHITECTURE

## 1. Backend Domain Module (`backend/api/src/modules/users/`)

```text
routes/management.js & api/v1/admin/users.admin.routes.js
                          │
                          ▼
            modules/users/index.js
    ┌──────────┬──────────┼──────────┬──────────┐
    ▼          ▼          ▼          ▼          ▼
user.service  user.policy  user.lifecycle  user.dependencies  user.import/export.service
    │          │          │          │          │
    │          │          │          └─► modules/admin/dependency.service.js
    │          │          └─► models/User.js + models/UserSession.js
    │          └─► shared/security/rbac.js (single authority)
    ├──► modules/auth/recovery/forgot-password.service.js (password recovery)
    └──► user.events.js ──► modules/admin/interconnection.service.js (cache + socket sync)
```

### Design Invariants Preserved
- **Zero Duplicate Auth Systems**: Password hashing, recovery challenge generation (`requestPasswordReset`), and session creation reuse `services/authService.js`, `modules/auth/recovery/forgot-password.service.js`, and `modules/auth/sessions/session.service.js`.
- **Single API Surface**: Both `/management/users*` and `/api/v1/admin/users*` expose the identical `management.js` -> `adminOperations.js` -> `users.admin.routes.js` chain.
- **Architecture Rule Compliance**: `npm run arch:check` confirmed `0` forbidden imports (`modules/users/*` never imports `routes/*` or `api/*`) and `0` cycles across `261` source files.

---

## 2. Frontend Feature Organization (`portal/src/features/admin/users/`)

- `api/users.api.ts` — thin client delegating to shared `api.admin.*` in `portal/src/lib/api.ts`.
- `types/user.types.ts` — canonical TypeScript types for directory records and filters.
- `components/` — `user-filters.tsx`, `user-form.tsx`, `user-details.tsx`, `user-lifecycle-dialog.tsx`, `user-import-dialog.tsx`, `bulk-actions.tsx`, `user-status-badge.tsx`.
- Shared reuse: `portal/src/features/admin/shared/AdminTable.tsx`, `DependencyModal.tsx`, and `components/ui/{PageHeader,Button,Badge,Modal,Card}.tsx`.
