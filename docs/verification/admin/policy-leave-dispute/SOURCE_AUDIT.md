# Enterprise Attendance Policy, Leave & Dispute Engine — Source Audit & Fixes

## Audited Implementations & Remediated Bugs
1. **Leave Routing Bug Fixed ([leave.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/routes/leave.js))**:
   - `POST /leave/apply` previously dispatched notifications to literal string `"admin"`; remediated to resolve active `admin`/`principal` user emails within the student's `college_id`.
   - Added server-side enforcement of `College.leave_rules.max_days_per_request` and `require_document_above_days`.
   - Added approval chain enforcement (`admin_only`, `teacher_then_hod` multi-stage flow moving teacher approvals to `Under Review` / `approval_stage: 'hod'`, while preserving default `teacher_or_admin`), and fixed `PATCH /leave/action` response & notifications to emit actual persisted `leave.status` rather than requested status.
2. **Dispute Finalisation & Timestamp Preservation Fixed ([attendance.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/routes/attendance.js))**:
   - `POST /attendance/disputes` now populates SLA `deadline_at` based on institutional `disputeDeadlineDays`.
   - `POST /attendance/disputes/:id/resolve` now blocks unconfirmed modification of `is_finalised: true` attendance records (`HTTP 409`) and preserves the original session `timestamp` via `$setOnInsert` instead of overwriting `timestamp: now`.
3. **Policy Cache & Event Sync Fixed ([adminOperations.js](file:///c:/Users/kalin/OneDrive/Documents/Projects/SmartFace-attendance/backend/api/src/routes/adminOperations.js))**:
   - Extended `PUT /policy` with `warning_percentage`, `half_day_weight`, `auto_escalate_dispute_days`, and `max_pending_disputes_per_student`, plus cache invalidation (`cache.invalidate('t:')`) and `ATTENDANCE_POLICY_UPDATED` emission.
