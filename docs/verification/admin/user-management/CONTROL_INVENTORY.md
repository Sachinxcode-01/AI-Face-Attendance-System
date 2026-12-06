# SMARTFACE USER MANAGEMENT CENTRE — UI CONTROL & FEATURE INVENTORY

All components preserve the existing SmartFace dark glass visual design, typography, modal layout, badge tokens, and responsive grid system.

## 1. Navigation Entry (`portal/src/components/layout/Sidebar.tsx`)

- **Admin Sidebar**: Added `{ label: 'User Management', href: '/admin/users', icon: UsersRound }` immediately after `Command Centre`.
- **Super Admin Sidebar**: Added `{ label: 'User Management', href: '/admin/users', icon: UsersRound }` while leaving `/admin/super-admin` untouched.
- Existing role-focused pages (`/admin/students`, `/admin/faculty`) remain operational and intact.

---

## 2. Modular Frontend Components (`portal/src/features/admin/users/`)

| File | Control / Component | Connected Backend Endpoint & Behavior |
| :--- | :--- | :--- |
| `types/user.types.ts` | TypeScript contracts (`DirectoryUser`, `UserFilterState`) | Typed directory row, membership vs global status, invitation state, version lock |
| `api/users.api.ts` | Thin feature client delegating to `api.admin.*` (`portal/src/lib/api.ts`) | Single shared authenticated HTTP + download layer (`apiFetch`, `apiDownload`) |
| `components/user-status-badge.tsx` | `UserStatusBadge` (wraps `Badge` + `statusTone`) | Renders `active`, `invited`, `pending_verification`, `pending_approval`, `suspended`, `inactive`, `archived`, `revoked` |
| `components/user-filters.tsx` | `UserFilters` filter panel | Debounced `q` search (name, email, USN, roll no, employee ID), `role` (8 institutional categories incl. `staff`), `account_status`, `department`, `course`, `section`, `semester`, `email_verified`, `invitation_status`, date range (`from`/`to`), `sort_by`/`sort_order`, and `Reset Filters` |
| `components/user-form.tsx` | `CreateUserModal` & `EditUserProfileModal` | Provisioning + invite toggle (`POST /management/users`); strict profile edit (`PATCH /management/users/:id`) with `if_version` optimistic lock and dirty unsaved-change prompt |
| `components/user-details.tsx` | `UserDetailsModal` (`overview`, `security`, `activity` tabs) | `GET /management/users/:id` — General identity + photo, Academic/Scope, Attendance standing, Auth methods & Effective permissions, Active Institutional Sessions list + `Revoke` / `Revoke All`, Audit events |
| `components/user-lifecycle-dialog.tsx` | `UserLifecycleDialog` | Dedicated protected workflows: `Suspend` (`POST /suspend`), `Reactivate` (`POST /reactivate` with assignment verify), `Assign/Revoke Role` (`POST /assign-role`, `/revoke-role` with `department_scope`/`campus_scope`), `Transfer` (`POST /transfer`) |
| `components/user-import-dialog.tsx` | `UserImportDialog` | Template download (`student`, `teacher`, `guardian`, `staff`), `.csv`/`.tsv` file upload or paste, validation preview, downloadable `failed_rows_csv`, optional automatic invite issuance, per-record outcome banner |
| `components/bulk-actions.tsx` | `UserBulkActions` | `Apply Placement` (`POST /bulk-update`), `Activate`/`Suspend` (`POST /bulk-status`), `Bulk Archive` (`POST /bulk-archive`), `Bulk Restore` (`POST /bulk-restore`) |
| `portal/src/app/admin/users/page.tsx` | Unified Centralised User Management Centre | Composes `AdminTable` (server pagination + configurable page sizes + selection + CSV export), Excel export, row actions (`View`, `Edit`, `Invite`, `Recovery`, `Suspend/Reactivate`, `Archive/Restore`, dependency-checked `Delete` via `DependencyModal`) |
