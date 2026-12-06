# TIMETABLE PUBLICATION WORKFLOW

**Implementation:** `transitionVersion` (`action === 'publish' | 'validate' | 'submit' | 'approve'`) in [timetable.engine.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/timetable/timetable.engine.js).

---

## 1. Atomic Publication Gateways

1. **Draft Isolation:** Creating/editing a draft (`status: 'draft'`) or generating candidate schedules modifies only `TimetableVersion` and `RecurringScheduleRule`. Student, Teacher, and Parent endpoints filter strictly for `published` (and legacy statusless) schedules.
2. **Pre-Publish Integrity Gate (`validate` / `publish`):**
   - Rejects empty draft versions (`409 Conflict`).
   - Re-executes `detectVersionConflicts(tenant, versionId)` and blocks publication with `409 Conflict` whenever `hard_violations > 0` (faculty overlaps, room overlaps, unavailable rooms, faculty unavailability blocks, holiday single-date collisions).
3. **Atomic Cutover & Portal Sync:**
   - Transitions prior `published` versions matching the same scope `(college_id, section_id, term_id)` to `'superseded'`, marks their legacy `Timetable` rows `'superseded'`, and retires future unstarted occurrences to `'archived'` while preserving conducted sessions.
   - Marks the target version `'published'`, computes `quality_summary`, materializes `ScheduledOccurrence` documents (marking institutional `Holiday` dates `'holiday_skipped'`), upserts weekly canonical entries into `Timetable` for legacy Student/Teacher/Parent/Flutter endpoints, invalidates cache key prefix `'t:'`, and emits `DOMAIN_EVENTS.TIMETABLE_PUBLISHED` with affected faculty target emails.
