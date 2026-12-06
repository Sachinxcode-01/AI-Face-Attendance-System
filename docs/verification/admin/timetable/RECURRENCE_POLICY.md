# RECURRENCE & OCCURRENCE EXPANSION POLICY

**Implementation:** `expandPatternDates` in [timetable.helpers.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/timetable/timetable.helpers.js) and `previewRuleOccurrences` in [timetable.engine.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/modules/timetable/timetable.engine.js).

---

## 1. Supported Recurrence Patterns

- `weekly`: Generates occurrences for specified `days_of_week[]` each week within `[effective_start_date, effective_end_date]`.
- `daily`: Generates Monday–Saturday occurrences within the effective date window.
- `alternate_weeks`: Emits matching `days_of_week[]` on even week offsets (`Math.floor(dayOffset / 7) % 2 === 0`).
- `custom_weekdays`: Filters explicitly configured weekday subset.
- `single_date`: Emits a single dated instance (`i === 0`) for special/makeup lectures.

## 2. Safety & Idempotency Guarantees

- **Stable Occurrence Keys:** Each materialized document receives unique key `${versionId}_${ruleId}_${YYYY-MM-DD}_${start_time}` indexed uniquely per `college_id`, preventing duplicate occurrences on repeated publish operations.
- **Holiday Awareness:** Queries institution/global `Holiday` documents prior to materialization; dates falling on holidays are generated cleanly as `'holiday_skipped'` rather than active classes.
- **Completed Occurrence Protection:** Rescheduling, cancelling, or deleting rules inspects `ScheduledOccurrence.status === 'completed'` and blocks silent rewriting (`409 Conflict`).
