# TIMETABLE & OCCURRENCE LIFECYCLE MATRIX

## 1. `TimetableVersion` States & Transitions

| State | Permitted Inbound Actions | Permitted Outbound Actions | Portal Visibility |
| :--- | :--- | :--- | :--- |
| `draft` | `create`, `selectCandidate`, `duplicate`, edit rules | `validate`, `submit`, `publish` (if 0 conflicts), `archive`, `DELETE` | Admin only — never exposed to Student, Teacher, or Parent endpoints. |
| `validated` | `validate` (`hard_violations === 0`) | `submit`, `approve`, `publish`, `duplicate`, `DELETE` | Admin only — reverted to `draft` automatically if modified. |
| `pending_approval` | `submit` | `approve`, `publish`, `duplicate`, `archive` | Admin/approvers only. |
| `approved` | `approve` | `publish`, `duplicate`, `archive` | Admin/approvers only. |
| `published` | `publish` | `duplicate`, amend (`confirm_published_amendment`), or auto-`superseded` when replacement publishes | Authoritative live schedule across Admin, Student, Teacher, Parent, Forecasting & Nexa. |
| `superseded` | Automatic on replacement version `publish` | `duplicate`, `archive`, `compare` | Read-only historical snapshot; future active occurrences retired. |
| `archived` | `archive` (non-published versions only) | `duplicate`, `compare` | Historical archive. |

## 2. `ScheduledOccurrence` States

- `published` / `scheduled` -> eligible for attendance session start (`POST /api/sessions/start`).
- `rescheduled` -> moved to new date/time/room via `ScheduleException`; previous reference recorded in `rescheduled_from`.
- `cancelled` / `holiday_skipped` -> **blocked** from attendance session start (`409`), never creates student absences, eligible for `restore` or linked `is_makeup` session.
- `completed` -> immutable; cannot be deleted or rescheduled through timetable tools.
