# Enterprise Attendance Policy, Leave & Dispute Engine — Architecture & Signoff

## Scope Delivered
- **Scoped & Versioned Policy Engine (`AttendancePolicyRule.js`, `College.js`, `adminOperations.js`, `policyLeaveDispute.service.js`)**:
  - Extended `College.attendance_policy` additively with `warning_percentage`, `half_day_weight`, `auto_escalate_dispute_days`, and `max_pending_disputes_per_student`.
  - Added `AttendancePolicyRule` for active/archived scoped overrides (`department`, `programme`, `subject`, `semester`).
  - Implemented audited policy rollback (`POST /api/v1/admin/attendance-governance/policy/rollback/:version`), cache invalidation (`cache.invalidate('t:')`), and `ATTENDANCE_POLICY_UPDATED` / `ATTENDANCE_POLICY_RULE_CHANGED` domain event broadcasts.
- **Leave Governance & Session Sync (`Leave.js`, `routes/leave.js`, `policyLeaveDispute.service.js`)**:
  - Fixed dummy `"admin"` notification target bug in `routes/leave.js` to notify actual active institutional `admin`/`principal` emails.
  - Enforced `leave_rules.max_days_per_request`, `require_document_above_days`, and multi-stage `approval_chain` (`teacher_or_admin`, `teacher_then_hod`, `admin_only`), ensuring `PATCH /leave/action` returns the actual persisted `leave.status` & `approval_stage`.
  - Added search/category/status/overlap leave explorer (`GET /leaves`), bulk approval/rejection (`POST /leaves/bulk`), and `Approved` -> `Approved leave` session sync (`GET /leaves/:id/sync-preview`, `POST /leaves/:id/sync-attendance`) guarding `is_finalised` records.
- **Correction & Dispute SLA Governance (`AttendanceDispute.js`, `routes/attendance.js`, `policyLeaveDispute.service.js`)**:
  - Populated `deadline_at` SLA timestamps on dispute submission (`POST /attendance/disputes`).
  - Added `is_finalised` lock guard on dispute resolution (`POST /attendance/disputes/:id/resolve`) requiring admin role + `confirm_finalised_override: true`, and fixed timestamp preservation (`$setOnInsert: { timestamp }`).
  - Added overdue SLA scan & auto-escalation (`POST /disputes/sla-scan`), bulk resolution (`POST /disputes/bulk`), and Nexa AI read-only `get_policy_and_governance_summary`.
- **Admin UI Integration (`portal/src/app/admin/attendance/page.tsx`)**:
  - Added modular `PolicyEnginePanel.tsx`, `LeaveGovernancePanel.tsx`, and `DisputeResolutionPanel.tsx` backed by `api.admin.governanceV1` in `portal/src/lib/api.ts`.

## Verification Results
- `node backend/api/tests/unit/test_admin_portal.js` — **PASSED** (`17/17`).
- `node backend/api/tests/unit/test_policy_leave_dispute_enterprise.js` — **PASSED** (`4/4` test groups + Nexa RBAC check).
- `node backend/api/tests/unit/test_attendance_command_centre_enterprise.js` — **PASSED** (`8/8` blocks).
- `node backend/api/scripts/syntax-check.js` & `check-architecture.js` — **PASSED** (`339` files, `0` cycles, `0` boundary violations).
- **Known Regression Note**: `test_review_fixes.js` (unmodified file from prior codebase) fails at line 240 on standalone unit test #4 because its local `UserSession.findOne` mock omits `.lean()` required by `middleware/auth.js`.
