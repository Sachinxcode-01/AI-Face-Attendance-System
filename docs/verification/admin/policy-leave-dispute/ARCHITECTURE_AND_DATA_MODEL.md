# Enterprise Policy, Leave & Dispute Architecture

## Backend Components
- **Models**:
  - `AttendancePolicyRule.js` — Scoped overrides (`department`, `programme`, `subject`, `semester`) with `min_percentage`, `warning_percentage`, credit flags, `half_day_weight`, and `version`.
  - `College.js` — Extended `attendance_policy` (`warning_percentage`, `half_day_weight`, `auto_escalate_dispute_days`, `max_pending_disputes_per_student`).
  - `Leave.js` — Added `duration_days`, `approval_stage`, `teacher_approved_by`, `teacher_approved_at`, `department`, `section`, `semester`, `synced_attendance_count`.
  - `AttendanceDispute.js` — Added `sla_breached`, `escalated_at`, `is_finalised_override`.
- **Service & API Surface**:
  - Service: `backend/api/src/modules/attendance/policyLeaveDispute.service.js`
  - Router: `backend/api/src/api/v1/admin/attendance/governance.routes.js` mounted at `/management/attendance-governance` and `/api/v1/admin/attendance-governance`.
- **Frontend Modules**:
  - `portal/src/features/admin/attendance/components/PolicyEnginePanel.tsx`
  - `portal/src/features/admin/attendance/components/LeaveGovernancePanel.tsx`
  - `portal/src/features/admin/attendance/components/DisputeResolutionPanel.tsx`
  - Integrated directly into `portal/src/app/admin/attendance/page.tsx` and `portal/src/lib/api.ts` (`api.admin.governanceV1`).
