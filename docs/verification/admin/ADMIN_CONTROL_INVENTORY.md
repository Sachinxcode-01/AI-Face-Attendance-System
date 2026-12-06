# SMARTFACE ADMIN PORTAL — CONTROL & UI INVENTORY

Every Admin sidebar route (`portal/src/components/layout/Sidebar.tsx`), page-level interactive control, table, modal, and backing API binding is inventoried below.

## 1. Admin Navigation (`Sidebar.tsx`)

| Sidebar Label | Route | Primary Purpose |
| :--- | :--- | :--- |
| Command Centre | `/admin` | Institution KPIs, filtered summary, integration health, audit feed, deep-link cards |
| Students | `/admin/students` | Student directory, onboarding/invites, edits, transfers, semester promotion, bulk ops, CSV export |
| Faculty & Parents | `/admin/faculty` | Faculty roster & workload, subject/section assignments, Parent–Student guardian links & invites |
| Academics | `/admin/academics` | Departments, Courses, Subjects, Sections, Academic Years, Holidays, Timetable + conflict checks |
| Attendance & Policy | `/admin/attendance` | Institutional attendance ledger & audited corrections, live/finalised sessions, leaves, disputes, policy rules |
| Biometrics & AI | `/admin/biometrics` | Student enrolment status (no raw embeddings), lock/unlock/re-enroll/revoke/erase, calibration thresholds |
| Devices | `/admin/devices` | Classroom kiosk/camera hardware registration, credential rotation, approve/revoke/archive, connectivity |
| Security Sentinel | `/admin/security` | Security incidents list & acknowledgment/workflow status, custom institutional roles, user permissions |
| Analytics & Reports | `/admin/analytics` | Institutional attendance metrics, department comparisons, ReportJob generator, downloadable CSV/JSON jobs |
| Communications | `/admin/communications` | Announcement drafts/publish/archive/delete-guard, broadcast messages, delivery logs & retry |
| Governance & Audit | `/admin/governance` | Immutable SystemAuditLog viewer & CSV export, DataGovernanceRequests, Backups, Institutional Settings, SIS config |
| Nexa AI Copilot | `/admin/ai-chat` | Institutional AI copilot chat + `GET`/`PUT /management/nexa/admin-config` institutional guardrails |
| *(Super Admin only)* | `/admin/super-admin` | Preserved untouched per Strict Design Lock |

---

## 2. Shared Management Controls (`portal/src/features/admin/shared/`)

- **`AdminTable.tsx`**: Reusable server-backed table wrapper supporting server-side search, multi-filter slots, column sorting, pagination + configurable page sizes, row selection checkboxes + select-all, bulk action toolbar slot, row action menu, loading/empty/error states, and reset filters button.
- **`DependencyModal.tsx`**: Intercepts destructive lifecycle actions (`Delete`, `Archive`), queries `GET /management/dependencies/:type/:id`, renders exact blocking record counts (`attendance_records`, `teaching_sessions`, `active_sessions`, `leave_requests`, `disputes`, `guardian_links`, `timetable_slots`, `courses`, `subjects`, `students`, `faculty`), prevents blind cascading deletes when `safeToDelete === false`, and offers safe `Archive` fallback when permitted (`safeToArchive === true`).

---

## 3. Page-by-Page Control Mapping (`portal/src/app/admin/**/page.tsx`)

| Page | Tables / Views | Modals & Forms | Key Actions & APIs |
| :--- | :--- | :--- | :--- |
| `admin/page.tsx` | KPI cards, dept attendance snapshot, recent activity, integration health | Dashboard Filter Bar (`academic_year`, `semester`, `department`, `course`, `section`, `from`, `to`) | `GET /management/stats`, `POST /management/reports/generate`, filtered navigation to `/admin/attendance`, `/admin/devices`, `/admin/security` |
| `admin/students/page.tsx` | `AdminTable` paginated student directory | Create/Edit User Modal (with `if_version` optimistic lock), Transfer Modal, Promote Preview Modal, Bulk Import Modal, `DependencyModal`, Activity Drawer | `GET/POST/PUT/DELETE /management/users*`, `POST /management/users/:id/invite`, `/resend-invite`, `/archive`, `/restore`, `/transfer`, `/bulk-status`, `/bulk-assign`, `/students/promote/preview`, `/students/promote`, `/students/export` |
| `admin/faculty/page.tsx` | Faculty `AdminTable`, Guardian Relationships table | Faculty Assign Modal, Workload Modal, Link Parent / Send Parent Invite Modal, `DependencyModal` | `GET /management/users?role=teacher`, `POST /management/teachers/:id/assign`, `GET /management/teachers/:id/workload`, `GET /management/parents/relationships`, `POST /management/parents/link`, `/parents/invite`, `PATCH /management/parents/relationships/:id`, `DELETE /management/parents/unlink` |
| `admin/academics/page.tsx` | Tabs: Departments, Courses, Subjects, Sections, Academic Years, Holidays, Timetable | Create/Edit forms for each entity, Timetable slot editor with conflict error banner, Cancel/Substitute Modal, `DependencyModal` | `/management/departments*`, `/courses*`, `/subjects*`, `/sections*`, `/academic-years*`, `/holidays*`, `/academic/timetable*`, `/management/timetable/publish-drafts`, `/management/timetable/:id/cancel` |
| `admin/attendance/page.tsx` | Tabs: Attendance Ledger, Live Sessions, Leaves, Disputes, Policy | Audited Correction Modal (`status` + `reason`), Session Roster/Cancel/Finalise controls, Policy Preview & Save Modal, Leave Rule/Clarify/Reverse Modal, Dispute Assign Modal | `/management/attendance*`, `/management/sessions*`, `/management/policy*`, `/management/leave/*`, `/management/disputes/:id/assign` |
| `admin/biometrics/page.tsx` | Student Enrolment Status Table (consent flags, quality, lock state — no raw vectors) | Calibration Threshold Form, Action Confirmation (`lock`, `unlock`, `re-enroll`, `revoke-consent`, `erase`) | `GET /management/biometrics`, `POST /management/biometrics/:userId/:action`, `DELETE /management/users/:id/biometrics`, `GET/PATCH /management/calibration` |
| `admin/devices/page.tsx` | Device Fleet Table with status/heartbeat telemetry | Register Device Modal (displays one-time secret once), Edit Device Modal, Connectivity Drawer | `GET/POST/PATCH /management/devices`, `POST /management/devices/:id/rotate-credential`, `/approve`, `/revoke`, `/archive`, `GET /management/devices/:id/connectivity` |
| `admin/security/page.tsx` | Security Incidents Table, Threats Summary, Institutional Roles & Permissions Matrix | Incident Status/Note Modal, Create Role Modal (blocks platform permissions), Grant User Permission Modal | `GET /security/logs`, `POST /security/acknowledge`, `PATCH /security/incidents/:id`, `GET /management/threats`, `GET/POST /management/roles`, `POST /management/users/:id/permissions` |
| `admin/analytics/page.tsx` | Department Metrics Cards, Report Jobs Table | Generate Report Form (`category`, `format`, filters) | `GET /management/stats`, `GET/POST /management/reports/jobs`, `/reports/generate`, `/reports/jobs/:id/download`, `DELETE /management/reports/jobs/:id` |
| `admin/communications/page.tsx` | Announcements Table (`draft`/`published`/`archived`), Notification Deliveries Table | Announcement Composer Modal, Broadcast Modal, Notification Policy Modal | `GET/POST /management/announcements`, `PATCH/POST /management/announcements/:id*`, `DELETE /management/announcements/:id`, `POST /management/notifications/broadcast`, `GET /management/notifications/deliveries`, `/retry`, `PUT /notifications/policy` |
| `admin/governance/page.tsx` | SystemAuditLog Table, Governance Requests Queue, Backups Table, Settings Form, SIS Connectors | Create Governance Request Modal, Review Request Modal, SIS Configure Modal | `GET /management/audit-logs`, `/audit-logs/export`, `GET/POST /management/governance/requests`, `/review`, `GET /management/backups`, `POST /management/backups/verify`, `GET/PUT /management/settings`, `/sis/connectors`, `/sis/configure` |
| `admin/ai-chat/page.tsx` | Nexa AI Conversation Panel + Admin Policy Panel | Nexa Institutional Config Form (`enabled`, `max_daily_queries`, `allowed_roles`) | `POST /api/assistant/chat`, `GET/PUT /management/nexa/admin-config` |
