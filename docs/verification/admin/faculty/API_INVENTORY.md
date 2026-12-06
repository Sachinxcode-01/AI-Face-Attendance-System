# FACULTY ENGINE API INVENTORY

**Sub-Router Source:** [index.js](../../../../backend/api/src/api/v1/admin/faculty/index.js)  
**Mount Prefixes:** `/api/v1/admin/faculty/*`, `/management/faculty/*`, `/api/management/faculty/*`.

| Method & Path | Purpose | Required Permission |
| :--- | :--- | :--- |
| `GET /dashboard` | Aggregate active faculty, hours, unassigned offerings, pending subs, conflicts | `faculty:workload:read` |
| `GET /conflicts` | Scan timetable double bookings, availability breaches, policy overloads, date/offering issues, substitute overlaps | `faculty:workload:read` |
| `POST /recommendations` | Advisory ranked candidate scoring for offering/subject/slot | `faculty:workload:read` |
| `GET /reports/export?type=assignments\|workload` | Formula-sanitized CSV download | `faculty:export` |
| `GET /policies` | List institution workload policies | `faculty:workload:read` |
| `POST /policies` | Create draft or published workload policy | `faculty:workload:configure` |
| `POST /policies/:id/publish` | Publish existing workload policy | `faculty:workload:configure` |
| `GET /departments` | List faculty department & HOD appointments | `faculty:read` |
| `POST /:id/departments` | Assign department member, `hod`, or `acting_hod` without role escalation | `faculty:department-heads:assign` (`hod`/`acting_hod`) or `faculty:departments:assign` |
| `POST /departments/:id/revoke` | Revoke department/HOD appointment & clear `Department.hod_email` | `faculty:departments:assign` |
| `GET /eligibility` | List faculty subject eligibility records | `faculty:read` |
| `POST /:id/eligibility` | Grant subject eligibility with category & qualification note | `faculty:subjects:manage-eligibility` |
| `POST /eligibility/:id/remove` | End subject eligibility record | `faculty:subjects:manage-eligibility` |
| `GET /assignments` | Paginated & filtered teaching/coordinator assignments | `faculty:read` |
| `POST /:id/assignments` | Create teaching, lab, coordinator, temporary, or replacement assignment | `faculty:coordinators:assign` (coordinators) or `faculty:assignments:create` |
| `POST /assignments/bulk` | Partial-failure tolerant bulk assignment allocation (max 100/call) | `faculty:assignments:create` (plus `faculty:coordinators:assign` when coordinator rows are included) |
| `GET /assignments/:id/dependencies` | Inspect timetable slots, live/conducted sessions, enrolled students, disputes, `safe_to_delete` | `faculty:read` |
| `POST /assignments/:id/:action` | `activate`, `suspend`, `revoke`, `complete`, `replace`, `archive`, `restore` | Action-specific (`revoke`, `archive`, `approve`, `update`) |
| `DELETE /assignments/:id` | Delete only unused `draft` assignments with zero sessions | `faculty:assignments:archive` |
| `GET /substitutions` | List substitute allocations | `faculty:read` |
| `POST /substitutions/preview` | Preview substitute timetable, booking, availability & capacity fit | `faculty:substitutions:create` |
| `POST /substitutions/confirm` | Approve/schedule substitution without modifying original assignment | `faculty:substitutions:approve` |
| `POST /substitutions/:id/:action` | `approve`, `complete`, `cancel`, `reject` | `faculty:substitutions:cancel` or `:approve` |
| `GET /transfers` | List faculty department/campus transfers | `faculty:read` |
| `POST /transfers/preview` | Preview active duties & timetable impact before transfer | `faculty:read` |
| `POST /transfers/confirm` | Execute or schedule department/campus transfer preserving history | `faculty:transfers:execute` |
| `GET /import/template` | Download bulk assignment CSV template | `faculty:import` |
| `POST /import/preview` | Validate & preview CSV rows (max 150) | `faculty:import` |
| `POST /import/confirm` | Commit valid bulk assignment rows | `faculty:import` |
| `GET /:id/workload` | Deterministic live workload & policy breakdown | `faculty:workload:read` |
| `GET /:id/availability` | Fetch working days, available/unavailable slots & exceptions | `faculty:read` |
| `PUT /:id/availability` | Upsert availability schedule with audit history push | `faculty:availability:manage` |
| `GET /:id/history` | 360 faculty profile, workload, availability & unified chronological timeline | `faculty:read` |
