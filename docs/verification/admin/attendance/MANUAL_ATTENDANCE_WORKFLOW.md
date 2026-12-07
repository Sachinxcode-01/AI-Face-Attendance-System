# Manual Attendance & Audited Correction Workflow

## End-to-End Lifecycle
1. **Roster Load & Draft Resume**: Admin selects a session (`GET /sessions/:id/eligible-roster` + `GET /drafts/:sessionId`). Ineligible/hold students are flagged explicitly.
2. **Draft Persistence**: Admin saves partial work (`POST /drafts`) into `AttendanceDraft` (`status: 'draft'`).
3. **Impact Preview**: Admin runs `POST /preview-impact` to inspect per-student row state (`create`, `update`, `unchanged`, `blocked_finalised`, `blocked_ineligible`) and deterministic percentage delta (`before_percentage` -> `after_percentage`).
4. **Atomic Commit**: Submitting `POST /manual` or `POST /bulk` enforces:
   - Session not `cancelled` or `archived`.
   - Finalised session/records blocked with `HTTP 409` unless `confirm_finalised_override: true` and min 5-character audit reason.
   - Optimistic `version` increment + `is_finalised` write filter guard.
   - Audit logging (`AttendanceAuditLog` + `SystemAuditLog`), cache invalidation, real-time WS/SSE broadcast, and student/guardian notifications.
5. **Single-Record Correct / Void**: `POST /records/:id/correct` and `POST /records/:id/void` validate `expected_version` (`409` on conflict) and preserve immutable history via `is_voided: true` + `edit_history`.
