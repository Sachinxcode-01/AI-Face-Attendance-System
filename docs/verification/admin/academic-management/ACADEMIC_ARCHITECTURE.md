# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — ARCHITECTURE

Verified via `node scripts/check-architecture.js` (`275` backend files, `0` forbidden imports, `0` cycles) and `next build` (`59/59` routes).

## 1. Backend Modular Topology (`backend/api/src/`)

```text
routes/management.js -> routes/adminOperations.js -> api/v1/admin/academics.admin.routes.js
                                                            │
                                                            ▼
                                           api/v1/admin/academics/index.js
                                                            │
                                                            ▼
                                               modules/academics/index.js
         ┌──────────────────────┬───────────────────────────┼──────────────────────────┐
         ▼                      ▼                           ▼                          ▼
academics.service.js   academics.relationships.js   academics.dependencies.js   academics.validation.js
         │                      │                           │
         │                      ▼                           ▼
         │             14 Academic Models          modules/admin/dependency.service.js
         ▼
academics.import-export.service.js ──► modules/admin/interconnection.service.js ──► eventBus / cache
```

### Architecture Principles Enforced
- **One Authoritative Parameterized Engine**: Instead of 12 copy-pasted route/service stacks, `academics.service.js` and `api/v1/admin/academics/index.js` manage all 12 hierarchy entities uniformly while respecting entity-specific invariants (immutable published curricula, term closure dependency gates, facility availability checks).
- **Strict Boundary Isolation**: `modules/academics/*` never imports `routes/*` or `api/*`, and uses shared `modules/users` parsing/CSV escaping (`parseDelimitedText`, `csvCell`) plus `shared/security/rbac.js`.

---

## 2. Frontend Feature Organization (`portal/src/features/admin/academics/`)

- `api/academics.api.ts` — delegates to `api.admin.academicsV1` in `portal/src/lib/api.ts`.
- `types/academic.types.ts` & `resource-configs.ts` — shared field & action metadata for all 12 entity panels.
- `components/academic-dashboard.tsx` — real KPI tiles & Configuration Validation Centre.
- `components/dependent-selectors.tsx` — cascading `Campus -> Department -> Programme -> Academic Year -> Term -> Section` selector bar with sequence cancellation guard.
- `components/resource-crud-panel.tsx` — shared table, search/filter, create/edit (`if_version`), lifecycle triggers, CSV import/export, and `DependencyModal`.
- `portal/src/app/admin/academics/page.tsx` — thin container page preserving SmartFace UI tokens and combining tabs + Holidays + Timetable.
