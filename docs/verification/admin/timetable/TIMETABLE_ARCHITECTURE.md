# INTELLIGENT TIMETABLE & SCHEDULING ENGINE ARCHITECTURE

**Backend Module Root:** `backend/api/src/modules/timetable/`  
**API Sub-Router:** [index.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/api/v1/admin/timetable/index.js) (mounted at `/api/v1/admin/timetable`, `/management/timetable`, `/api/management/timetable`).  
**Frontend Feature Root:** `portal/src/features/admin/timetable/` rendered inside [page.tsx](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/portal/src/app/admin/academics/page.tsx).

---

## 1. Single Authoritative Engine Design

```text
Admin Portal (/admin/academics -> Timetable Tab -> TimetableConsole)
   │
   ▼  /api/v1/admin/timetable/*
backend/api/src/modules/timetable/
 ├── timetable.helpers.js      (Tenant context, interval math, recurrence expansion, ICS export, per-tenant mutex)
 ├── timetable.slots.js        (TimeSlot period configuration & incompatibility guards)
 ├── timetable.constraints.js  (Hard/soft constraint profiles, single-rule validation, quality evaluator, resource finder)
 ├── timetable.engine.js       (TimetableVersion lifecycle, drag-drop optimistic moves, atomic publish -> Timetable sync)
 ├── timetable.exceptions.js   (Reschedule, cancel, restore, makeup, substitute delegation, bulk & emergency closure)
 ├── timetable.solver.js       (Bounded MRV + backtracking CSP solver across 3 optimization strategies)
 ├── timetable.views.js        (15-metric dashboard, 10 viewing modes, analytics, CSV import/export)
 └── index.js                  (Barrel export)
   │
   ├─── Consumes ──▶ modules/faculty/ (FacultyAvailability, FacultyWorkload, FacultySubstitution)
   ├─── Synchronizes ──▶ Timetable (legacy weekly projection for Student/Teacher/Parent/Flutter)
   └─── Enforces ──▶ routes/sessions.js (occurrence_id validation, cancellation block, duplicate lock)
```

---

## 2. Distinction Between Core Scheduling Concepts

1. **`TimetableVersion`:** Immutable version envelope (`draft -> validated -> pending_approval -> approved -> published -> superseded -> archived`). Draft edits never alter live published portal views.
2. **`RecurringScheduleRule`:** Reusable template patterns (`daily`, `weekly`, `alternate_weeks`, `custom_weekdays`, `single_date`) linked to `SubjectOffering`, `Section`, `Classroom`, `TimeSlot`, and optional `batch_group`.
3. **`ScheduledOccurrence`:** Materialized dated class instance (`YYYY-MM-DD`) skipping institutional `Holiday` dates, uniquely constrained against concurrent room/teacher double-booking.
4. **`ScheduleException`:** Audit-preserved ledger of individual reschedules, cancellations, restorations, substitutions, holidays, emergency closures, and makeup classes.
5. **`Session`:** Actual attendance conduct record bound to `occurrence_id` and `timetable_version_id` — scheduled occurrences are never counted as conducted sessions without an authorized `Session`.
