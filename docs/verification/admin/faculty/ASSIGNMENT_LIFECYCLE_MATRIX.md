# FACULTY ASSIGNMENT LIFECYCLE MATRIX

**Primary Models:** `FacultyTeachingAssignment`, `FacultyDepartmentAssignment`, `FacultyWorkloadPolicy`, `FacultySubstitution`, `FacultyTransfer`.

---

## 1. Teaching & Coordinator Assignment Lifecycle (`FacultyTeachingAssignment`)

| Status | Allowed Inbound Transitions | Allowed Outbound Transitions | Side Effects & Safeguards |
| :--- | :--- | :--- | :--- |
| `draft` | `createAssignment(..., { draft: true })` | `activate`, `archive`, `DELETE` (`safe_to_delete === true`) | Drafts do not grant session creation authority and are excluded from active workload calculations. Only `draft` assignments with zero conducted/live sessions can be hard-deleted. |
| `pending_approval` | Initial state when approval queued | `activate`, `revoke`, `complete` | Excluded from session creation authority until activated. |
| `scheduled` | `createAssignment` with future `effective_start_date` (> now + 60s) | `activate`, `revoke`, `complete`, `replace` | Included in future conflict scanning (`detectFacultyConflicts`) and duplicate prevention (`$in: ['active', 'scheduled']`); session creation requires effective window (`effective_start_date <= now`). |
| `active` | `createAssignment` (immediate), `activate`, `restore` (if `effective_end_date` is null) | `suspend`, `revoke`, `complete`, `replace` | Synchronizes `User.assigned_subjects`, `User.assigned_sections`, `SubjectOffering.teacher_email` (for `primary_lecturer`), and `Section.coordinator_email` (for `class_coordinator`). Cannot be directly archived or deleted while active (`409`). |
| `temporarily_suspended` | `suspend` (from `active`) | `activate`, `revoke`, `complete`, `archive` | Re-syncs `User` snapshot immediately; blocked from starting attendance sessions (`403`). |
| `revoked` | `revoke` | `archive` | Stamps `effective_end_date`, `revocation_reason`, clears matching `Section.coordinator_email`, re-syncs `User` snapshot, and blocks session creation (`403`). Preserves conducted session & attendance history. |
| `replaced` | `replace` (linked to new replacement assignment via `previous_assignment_id` and committed together inside a MongoDB transaction when supported, or with resumable `previous_assignment_id` link state on standalone MongoDB) | `archive` | Creates replacement assignment (preserving subject/section/hours constraints), marks prior assignment `replaced` with `effective_end_date`, updates offering/section projections, and re-syncs faculty snapshots before publishing events. |
| `completed` | `complete` or `restore` (with `effective_end_date`) | `archive` | Preserves immutable historical term assignment record; excluded from current active load. |
| `archived` | `archive` (only from non-active/non-scheduled states) | `restore` | Soft-archived with `archived_at` and `archived_by`; never erases historical attendance or sessions. |

---

## 2. Responsibilities & Teaching Permission Separation

| Responsibility Enum | `assignment_type` Default | Session Creation Authority |
| :--- | :--- | :--- |
| `primary_lecturer`, `co_teacher`, `lab_instructor`, `teaching_assistant`, `visiting_faculty`, `substitute` | `regular` or `temporary` or `replacement` | Allowed when `status === 'active'` and within `[effective_start_date, effective_end_date]`. |
| `class_coordinator`, `assistant_coordinator`, `academic_coordinator` | `coordinator` | Counted under administrative hours (`policy.admin_responsibility_hours`), **NOT** teaching authority (`evaluateFacultySessionAuthority` returns `403`). |
