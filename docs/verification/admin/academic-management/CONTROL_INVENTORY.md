# SMARTFACE ACADEMIC STRUCTURE MANAGEMENT — UI CONTROL INVENTORY

Primary Entry Route: `portal/src/app/admin/academics/page.tsx` backed by `portal/src/features/admin/academics/`.

## 1. Navigation & Global Hierarchy Controls

- **Top Tab Switcher**: `Overview & Validation`, `Campuses & Facilities`, `Depts & Programmes`, `Curricula & Subjects`, `Years, Terms & Cohorts`, `Sections & Offerings`, `Calendar & Holidays`, `Timetable`.
- **`DependentHierarchyBar` (`components/dependent-selectors.tsx`)**: Real cascading dropdowns (`Campus -> Department -> Programme -> Academic Year -> Term -> Section`) calling `GET /management/academics/hierarchy-options`, clearing child selections on parent change and discarding stale in-flight responses via sequence guard.

---

## 2. Tab Panels & Interactive Controls

| Tab / Component | Entities Managed | Action Controls Implemented |
| :--- | :--- | :--- |
| `AcademicDashboardPanel` | Institutional KPIs + Validation Centre | 12 live KPI tiles (click navigates directly to target tab), `Revalidate Structure` refresh button, severity-badged Validation Issues list with `Inspect & Fix` deep navigation |
| `AcademicResourcePanel` (`resource-crud-panel.tsx`) | All 12 academic entities (`campuses`, `classrooms`, `departments`, `programmes`, `curricula`, `subjects`, `academic-years`, `terms`, `cohorts`, `sections`, `offerings`, `calendar`) | Server search, status filter, sortable paginated `AdminTable`, multi-row checkbox selection, `Activate` / `Archive` bulk buttons, `+ Add` & `Edit` (`if_version`), row `Publish` (curricula/calendar), `Duplicate` (curricula), `Close` (years/terms/cohorts/offerings), `Maintenance` / `Restore` (classrooms), `Import CSV` modal (with template download & validation preview), `CSV` / `Excel` export, `DependencyModal` (`Archive`/`Delete`) |
| Holidays Card (`academics/page.tsx`) | `Holiday` records | `Add Holiday`, list published holidays, `Delete` (`DELETE /management/holidays/:id`) |
| Timetable Card (`academics/page.tsx`) | `Timetable` slots | Schedule slot (with server conflict & room-maintenance `409` rejection), `Publish Drafts`, `Cancel/Restore`, `Delete` |
