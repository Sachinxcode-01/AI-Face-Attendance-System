# FRONTEND CONTROL INVENTORY

**Primary Route:** [page.tsx](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/portal/src/app/admin/faculty/page.tsx)  
**Feature Module:** `portal/src/features/admin/faculty/`

---

## 1. Preserved Existing Controls & Added Enterprise Console Tabs

| Surface / Tab | UI Controls Implemented | API Binding (`facultyApi` / Existing) | Status |
| :--- | :--- | :--- | :---: |
| **Faculty Tab (`FacultyConsole` child)** | Search, status filter, Faculty directory table, Add/Edit/Lifecycle modals, CSV export. | Existing `api.admin.*` endpoints preserved | `VERIFIED_BUILD` |
| **Parents & Guardians Tab (`FacultyConsole` child)** | Guardian search, table, student linking/actions. | Existing parent admin APIs preserved | `VERIFIED_BUILD` |
| **Workload & Conflicts Tab (`FacultyDashboardPanel`)** | 11 interactive metric cards (navigating to target tabs), `Workload Report CSV`, `Assignments CSV`, `Refresh`, Deterministic Conflict Scanner feed. | `facultyApi.dashboard()`, `facultyApi.conflicts()`, `facultyApi.exportReport('workload' \| 'assignments')` | `VERIFIED_BUILD` |
| **Assignments & Offerings Tab (`AssignmentsPanel`)** | `DependentHierarchyBar` filters, `Status` & `Role` filters, `+ Subject Eligibility` modal, `Bulk CSV Import` (download template / validate preview / confirm), `+ New Assignment` modal with `Recommend Faculty`, row actions (`Eye` timeline/workload, `Replace`, `Revoke` with live `DependencyModal`, `Archive`, `Restore`), `Export Assignments`. | `facultyApi.assignments.{list, create, dependencies, action}`, `facultyApi.eligibility.{list, grant}`, `facultyApi.recommendations()`, `facultyApi.{importTemplate, importPreview, importConfirm}` | `VERIFIED_BUILD` |
| **Substitutes, Dept & Policies Tab (`SubstitutesTransfersPanel`)** | `Substitute Teacher Allocation` (`Preview Compatibility`, `Confirm Substitute`), `Department Assignments, HOD & Transfers` (`Assign Department / HOD`, `Execute Transfer`), `Faculty Availability Configuration` (`Save Availability`), `Configurable Workload Policies` (`Save & Publish Policy`), `Substitutions Ledger` (`Cancel`), `Department & Transfer Records` (`Revoke`). | `facultyApi.substitutions.{list, preview, confirm, action}`, `facultyApi.departments.{list, assign, revoke}`, `facultyApi.transfers.{list, confirm}`, `facultyApi.availability.save`, `facultyApi.policies.{list, create}` | `VERIFIED_BUILD` |
| **360 Profile & Timeline Modal (`FacultyHistoryModal`)** | Faculty profile header, live Theory/Practical/Substitute/Total Committed/Conducted hours summary, chronological `timeline` feed (`DEPARTMENT`, `TEACHING`, `SUBSTITUTION`, `TRANSFER`). | `facultyApi.history(facultyId)` | `VERIFIED_BUILD` |
