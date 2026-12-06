# SMARTFACE ADMIN PORTAL — DATABASE SCHEMA & INTEGRITY REPORT

Verified across 47 Mongoose models in `backend/api/src/models/` and exercised live against MongoDB Atlas (`database: smartface`) during `test_admin_portal.js`, `test_admin_enterprise_full.js`, and `test_database_isolation_and_integrity.js`.

## 1. New & Upgraded Models

| Model File | Role in System | Key Integrity & Concurrency Enhancements |
| :--- | :--- | :--- |
| `Subject.js` *(new)* | Institutional course subjects (`code`, `name`, `department_id`, `course_id`, `semester`, `delivery_mode`, `status`) | Tenant-scoped (`college_id`), dependency-checked via `Subject` before archival/deletion |
| `AcademicYear.js` *(new)* | Institutional academic terms (`name`, `start_date`, `end_date`, `status: draft|active|closed|archived`) | Enforces single active year transitions and `close`/`archive` workflow |
| `ReportJob.js` *(new)* | Persisted analytics/compliance report generation jobs (`category`, `format`, `status`, `college_id`, `filters`, `row_count`) | Institutional scoping + safe downloadable export history |
| `DataGovernanceRequest.js` *(new)* | DSAR / deletion / anonymisation / retention review queue (`request_type`, `status`, `target_email`, `college_id`) | Audited approval/rejection workflow replacing uncontrolled hard deletion |
| `User.js` | Identities, academic placement, invitations, locks, optimistic concurrency | Added `version`, `account_status`, `archived_at`, `archived_by`, `invite_status`, guardian/transfer metadata |
| `Department.js`, `Course.js`, `Section.js` | Academic hierarchy | Added `college_id`, `status` (`active|archived`), `archived_at` for soft-lifecycle transitions |
| `Timetable.js` | Class schedules | Added `college_id`, `status` (`draft|published|archived|cancelled`), cancellation & substitution metadata |
| `CampusDevice.js` | Hardware kiosks & edge cameras | Stored only SHA-256 `credential_hash` (excluded in reads); `last_heartbeat: null` default on registration |
| `Announcement.js` | Institutional communications | Added `college_id`, `target_role`, `category`, `status` (`draft|published|archived`), `published_at`, `is_pinned` |
| `College.js` | Institution configuration & policies | Added `attendance_policy`, `policy_history[]`, `nexa_config`, `governance_config`, `notification_policy` |
| `BiometricProfile.js` | Face enrolment metadata | Keeps raw embeddings isolated from Admin GET queries; tracks `consent_status`, `locked`, `quality_score` |
| `SystemAuditLog.js`, `BackupMetadata.js` | Compliance & DR ledger | Strict `college_id` filtering on reads & exports; immutable (no delete/edit routes exposed) |

---

## 2. Database Integrity Safeguards Verified

1. **Optimistic Concurrency Control (`if_version`)**: `PUT /management/users/:id` validates client `if_version` against persisted `User.version` and rejects stale writes with `409 Conflict` (tested in `test_admin_enterprise_full.js`).
2. **Transaction & Lock Hygiene**: Attendance QR admissions (`routes/attendance.js`) execute inside `mongoose.startSession().withTransaction(...)` with `qr_epoch` verification; historical semester records are stamped at creation time so subsequent student transfers never mutate historical transcripts.
3. **CSV / Spreadsheet Formula Neutralization**: Admin and Attendance exports sanitize leading `=`, `+`, `-`, `@`, `\t`, `\r` cells (`test_database_isolation_and_integrity.js`).
4. **Known Non-Blocking Warning**: Mongoose logs a deprecation warning in Node console for legacy `new: true` option in existing `findOneAndUpdate` call sites elsewhere in `backend/api/src/` (`test_database_isolation_and_integrity.js`, `test_admin_portal.js`). All new updates use `returnDocument: 'after'`.
