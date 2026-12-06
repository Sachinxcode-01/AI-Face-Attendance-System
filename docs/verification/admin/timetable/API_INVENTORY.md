# TIMETABLE ENGINE API INVENTORY

**Sub-Router:** [index.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/api/v1/admin/timetable/index.js) mounted at `/api/v1/admin/timetable`, `/management/timetable`, and `/api/management/timetable`.

| Method & Route | Purpose | Permission |
| :--- | :--- | :--- |
| `GET /dashboard` | 15 live scheduling & conflict KPI metrics | `timetable:read` |
| `GET /view` | Multi-mode unified timetable query (`daily`, `weekly`, `monthly`, `section`, `teacher`, `classroom`, `laboratory`, `institution`) | `timetable:read` |
| `GET /analytics` | Occurrence status & rule-type distribution + room availability analytics | `timetable:read` |
| `GET /resources/available` | Available classrooms & faculty for a day + `[start_time, end_time]` window | `timetable:read` |
| `GET /classrooms/:room/impact` | Future affected occurrences + compatible replacement rooms | `timetable:conflicts:review` |
| `GET /conflicts` | Full interval-overlap, availability, room, capacity & holiday conflict scan | `timetable:conflicts:review` |
| `GET/POST/PATCH/POST/:act/DELETE /slots...` | Institutional `TimeSlot` CRUD, duplication & draft-only deletion | `timetable:read` / `:constraints:manage` / `:archive` |
| `GET/POST /constraints` | Hard/soft constraint profile listing & persistence | `timetable:read` / `:constraints:manage` |
| `GET/POST /generation/jobs...` | Start bounded CSP solver, inspect diagnostics, cancel, or `select` candidate as draft | `timetable:read` / `:generation:execute` / `:create` |
| `GET/POST /import/{template,preview,confirm}` | CSV template, validation preview & draft-only batch import | `timetable:import` |
| `GET /export?format=csv\|excel\|ics` | Formula-sanitized CSV/Excel & iCalendar `.ics` export | `timetable:export` |
| `GET /exceptions`, `POST /makeup`, `POST /emergency-closure`, `POST /occurrences/bulk` | Exception trail, makeup creation, emergency/holiday suspension, bulk occurrence updates | `timetable:read` / `:lectures:*` / `:emergency:manage` |
| `POST /occurrences/:id/{reschedule,cancel,restore,substitute}` | Individual dated class lifecycle transitions & Faculty substitution reuse | `timetable:lectures:{reschedule,cancel}` / `:substitutions:manage` |
| `GET /rules/:id/preview`, `PATCH/DELETE /rules/:id`, `POST /rules/:id/duplicate` | Occurrence expansion preview, drag-drop optimistic move/edit, lock/unlock, duplicate, draft delete | `timetable:read` / `:lectures:{create,update}` |
| `GET/POST /versions`, `POST /versions/compare`, `GET/DELETE /versions/:id`, `POST /versions/:id/{rules,validate,submit,approve,publish,duplicate,archive}` | Draft/Published/Superseded version management, diff comparison & atomic publication | `timetable:{versions:read,create,validate,approve,publish,archive}` |
