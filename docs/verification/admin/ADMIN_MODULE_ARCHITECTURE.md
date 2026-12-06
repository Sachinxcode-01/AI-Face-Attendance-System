# SMARTFACE ADMIN PORTAL — MODULE & LAYER ARCHITECTURE

Verified cleanly via `npm run arch:check` (`253` backend source files, `0` forbidden imports, `0` circular dependencies).

## 1. Backend Modular Topology (`backend/api/src/`)

```text
routes/management.js ──(mounts)──▶ routes/adminOperations.js
api/v1/admin/management.routes.js ──(re-exports)──▶ routes/management.js
                                              │
        ┌─────────────────────────────────────┼─────────────────────────────────────┐
        ▼                                     ▼                                     ▼
api/v1/admin/users.admin.routes.js   api/v1/admin/academics.admin.routes.js   api/v1/admin/attendance.admin.routes.js
                                              │
                                              ▼
                                 api/v1/admin/operations.admin.routes.js
                                              │
          ┌───────────────────────────────────┼───────────────────────────────────┐
          ▼                                   ▼                                   ▼
modules/admin/dependency.service.js   modules/admin/interconnection.service.js   services/auditService.js
          │                                   │
          ▼                                   ▼
utils/tenantScope.js               events/eventBus.js ──▶ utils/cache.js + services/notificationService.js + models/UserSession.js
```

### Boundary Rules Enforced (`scripts/check-architecture.js`)
- `modules/*` and `services/*` **never** import `routes/*` or `api/*`.
- Canonical role & permission definitions live solely in `shared/security/rbac.js` (no duplicate `ROLE_HIERARCHY`).
- Both legacy `/management/*` routes and versioned `/api/v1/admin/*` routes delegate to the same router instance so policy, tenant checks, concurrency validation, and domain events cannot drift.

---

## 2. Frontend Admin Architecture (`portal/src/`)

- **Layout & Navigation**: Uses shared AppShell & `components/layout/Sidebar.tsx` (12 operational Admin views + preserved Super Admin console).
- **Typed API Layer**: `portal/src/lib/api.ts` exposes namespaced `api.admin.*` helpers mapped to `/management/*`, `/academic/*`, `/security/*`, and `/sis/*`.
- **Shared Feature Primitives (`portal/src/features/admin/shared/`)**:
  - `AdminTable.tsx`: unified paginated, sortable, selectable, filterable data grid built with existing UI tokens and `DataTable`/`Modal` patterns.
  - `DependencyModal.tsx`: dependency-preflight confirmation dialog backed by `/management/dependencies/:type/:id`.
- **Pages (`portal/src/app/admin/`)**: 12 upgraded operational pages preserving SmartFace theme tokens, colors, glass cards, and typography; `admin/super-admin/page.tsx` untouched.
