# Enterprise Policy, Leave & Dispute Engine — Architecture & Data Model

## Additive Schema Extensions & New Models
- **`College.js` (`attendance_policy`)**: Added `warning_percentage` (default `80`), `half_day_weight` (default `0.5`), `auto_escalate_dispute_days` (default `7`), `max_pending_disputes_per_student` (default `5`).
- **`AttendancePolicyRule.js` (`attendance_policy_rules`)**: Stores scoped policy overrides (`scope: 'department' | 'programme' | 'subject' | 'semester'`, `scope_value`, `min_percentage`, `warning_percentage`, `late_counts_as_present`, `excused_counts_as_present`, `approved_leave_counts_as_present`, `half_day_weight`, `status: 'active' | 'archived'`, `version`).
- **`Leave.js`**: Added `duration_days`, `approval_stage` (`teacher` | `hod` | `admin` | `completed`), `teacher_approved_by`, `teacher_approved_at`, `department`, `section`, `semester`, `synced_attendance_count`.
- **`AttendanceDispute.js`**: Added `sla_breached`, `escalated_at`, `is_finalised_override`.
- **`AttendanceAuditLog.js`**: Extended enum with `POLICY_UPDATED`, `POLICY_RULE_UPDATED`, `POLICY_ROLLBACK`, `LEAVE_BULK_ACTION`, `LEAVE_SYNCED_ATTENDANCE`, `DISPUTE_ESCALATED`, `DISPUTE_BULK_RESOLVED`.

## Core Service & Remediated Bugs
- **Service Module**: `backend/api/src/modules/attendance/policyLeaveDispute.service.js`
- **Remediations in Legacy Routes**:
  1. `backend/api/src/routes/leave.js`: Fixed dummy `"admin"` notification target (resolves active institutional `admin`/`principal` emails), enforced `leave_rules.max_days_per_request` and `require_document_above_days` on `POST /leave/apply`, enforced `approval_chain` (`admin_only` and two-stage `teacher_then_hod`), and fixed `PATCH /leave/action` returning requested status instead of persisted `leave.status`.
  2. `backend/api/src/routes/attendance.js`: Populated `deadline_at` SLA on `POST /attendance/disputes`, enforced `is_finalised` guard on `POST /attendance/disputes/:id/resolve` (blocking teacher overrides and unconfirmed admin overrides with `HTTP 409`), and replaced `timestamp: now` in `$set` with `$setOnInsert` to preserve original session timestamps.
  3. `backend/api/src/routes/adminOperations.js`: Extended `PUT /policy` with new policy thresholds, cache invalidation, and `DOMAIN_EVENTS.ATTENDANCE_POLICY_UPDATED`.
