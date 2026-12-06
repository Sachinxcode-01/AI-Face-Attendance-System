# SMARTFACE USER MANAGEMENT CENTRE — MEMBERSHIP & ACCOUNT LIFECYCLE MATRIX

Implemented in `backend/api/src/modules/users/user.lifecycle.js` (`MEMBERSHIP_STATUSES`, `VALID_TRANSITIONS`, `applyMembershipTransition`) and enforced across `modules/auth/policies/login.policy.js` and `middleware/auth.js`.

## 1. Supported Institutional Membership States

| State | Meaning | Auth & Token Access in This Institution | Transitionable Targets |
| :--- | :--- | :---: | :--- |
| `invited` | Admin provisioned record & dispatched invite; onboarding pending | Blocked (`403`) | `pending_verification`, `pending_approval`, `active`, `suspended`, `archived`, `revoked` |
| `pending_verification` | Awaiting email/identity verification | Blocked (`403`) | `pending_approval`, `active`, `suspended`, `archived`, `revoked` |
| `pending_approval` | Email verified; awaiting admin approval | Blocked (`403`) | `active`, `suspended`, `archived`, `revoked` |
| `active` | Verified & authorised institutional member | Permitted (`200`) | `suspended`, `inactive`, `archived`, `revoked` |
| `suspended` | Access halted for policy/disciplinary/hold reasons; historical data retained | Blocked (`401`/`403`) | `active`, `archived`, `revoked` |
| `inactive` | Temporarily dormant assignment | Blocked (`403`) | `active`, `suspended`, `archived`, `revoked` |
| `archived` | Separated / graduated / alumni record preserved for audit/transcripts | Blocked (`401`/`403`) | `active`, `revoked` |
| `revoked` | Institutional membership permanently withdrawn | Blocked (`403`) | `active`, `archived` |

*Invalid transitions return HTTP `409 Conflict` with the current and requested states.*

---

## 2. Multi-Institution Identity Isolation

- Every `User` document maintains global `account_status` alongside per-college `institutions[]` membership entries (`college_id`, `status`, `suspended_reason`, `archived_at`, `archived_by`, `updated_by`, `updated_at`).
- When a user holds `active` memberships in **more than one institution** (`College A` and `College B`):
  1. Suspending or archiving the user from `College A` transitions ONLY `institutions[College A].status` (`suspended`/`archived`) and revokes ONLY `UserSession` documents with `{ userId, college_id: College A }`.
  2. Global `user.account_status` stays `'active'`, `institutions[College B].status` remains `'active'`, and `College B` sessions continue functioning uninterrupted (verified in `test_user_management_enterprise.js`).
  3. Primary `user.college_id` fails over cleanly if it previously pointed to `College A`.
- When a user belongs ONLY to `College A`, institutional suspension/archival synchronizes global `account_status` and clears sessions cleanly.
