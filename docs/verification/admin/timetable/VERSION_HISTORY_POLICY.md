# TIMETABLE VERSION HISTORY & COMPARISON POLICY

**Implementation:** `createVersion`, `transitionVersion(..., 'duplicate')`, `deleteDraftVersion`, and `compareVersions` in [timetable.engine.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/timetable/timetable.engine.js).

---

## 1. Immutable Version Trail Rules

1. **Sequential Numbering & Lineage:** Every new `TimetableVersion` increments `version_number` per `(college_id, section_id, term_id)` and stores optional `parent_version_id`.
2. **Replacement Over Destructive Rollback:** Publishing a replacement version transitions prior live schedules to `'superseded'` rather than deleting them; restoring an earlier timetable clones it into a new editable `'draft'` (`POST /versions/:id/duplicate`) so constraints/availability can be revalidated before republication.
3. **Draft-Only Hard Delete:** `DELETE /versions/:id` rejects published, approved, superseded, or archived versions (`409`), permitting removal only of un-published `'draft'` or `'validated'` containers.
4. **Structured Diff Comparison (`POST /versions/compare`):** Compares rules across two versions by composite signature `(user_id, subject, days_of_week, start_time-end_time)` and returns exact `added[]`, `removed[]`, and `modified[]` (`room`, `teacher_email`, `duration_minutes`).
