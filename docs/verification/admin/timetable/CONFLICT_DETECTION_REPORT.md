# CONFLICT DETECTION & CONCURRENCY REPORT

**Engine:** `validateProposedRule` & `detectVersionConflicts` in [timetable.constraints.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/timetable/timetable.constraints.js); per-tenant serializer `withTenantScheduleLock` in [timetable.helpers.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/timetable/timetable.helpers.js).

---

## 1. Interval Overlap Semantics

Uses strict closed-open interval intersection:

`overlap(A, B) = (A.start < B.end + buffer) && (B.start < A.end + buffer)`

- Adjacent slots (`09:00–10:00` and `10:00–11:00` with `buffer = 0`) are permitted.
- Overlapping slots (`09:00–10:30` and `10:00–11:00`) are rejected (`409 Conflict`).

---

## 2. Concurrent Double-Booking Protection & Drag-Drop Safeguards

- **Creation & Move Synchronization:** `createRule` and (on commit) `ScheduledOccurrence` partial unique indexes protect against concurrent double-booking:
  - Per-tenant async FIFO lock (`withTenantScheduleLock`) serializes rule validation + persistence within the API process so two simultaneous HTTP requests targeting the same room/time resolve sequentially as `[201, 409]` (verified in `test_timetable_scheduling_enterprise.js`). *(Note: Multi-node horizontal scaling should replace `tenantLocks` with distributed Redis locking alongside MongoDB transactions.)*
  - `ScheduledOccurrence` enforces database-level partial unique indexes on `(college_id, room, date, start_time)` and `(college_id, teacher_email, date, start_time)` for active states.
- **Optimistic Concurrency & Drag-and-Drop Revert:** `PATCH /rules/:id` validates `expected_version` against `rule.version` (`409` on stale writes), refuses locked rules (`rule.locked`), and returns `{ revert: true, conflicts }` on conflict so the UI immediately snaps the dragged card back.
