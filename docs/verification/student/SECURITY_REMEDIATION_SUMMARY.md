# Security Remediation Summary

Audited all modified and created Student Portal frontend and backend surfaces following OWASP & Cloudflare security methodology.

## 1. Confirmed Risks Addressed & Verified

1. **Tenant Isolation on Academic Calendar & Announcements**
   - `GET /academic/calendar` (`backend/api/src/routes/academic.js`) previously queried `Holiday.find({})` globally across institutions. Fixed to scope strictly to `req.userCollegeId` (or explicit unscoped platform holidays). Verified in `run_student_workspace_validation.js` Check 2.
   - `GET /api/v1/student/announcements` scopes `Announcement.find` to `college_id`, `status: 'published'`, active expiration window, and exact department/course/semester/section audience.
2. **Broken Object-Level Authorisation (BOLA / IDOR)**
   - Enforced `student_email` / `user_id` ownership on `PATCH /leave/:id`, `PATCH /leave/:id/withdraw`, `PATCH /attendance/disputes/:id`, `PATCH /attendance/disputes/:id/withdraw`, `GET/DELETE /api/v1/student/reports/jobs/:id*`, `POST/PATCH /api/v1/student/support/tickets/:id*`, `PATCH/DELETE /notifications/:id*`, and `/api/v1/student/guardians/:id*`.
   - Verified cross-student rejection (`403`/`404`) in `run_student_portal_validation.js` & `run_student_workspace_validation.js`.
3. **Digital Student ID Token Integrity & Data Minimization**
   - Digital ID QR codes (`GET /api/v1/student/digital-id`) encode ONLY a short-lived HMAC-SHA256 signed opaque token (`base64url(payload).sig`), without embedding emails, phones, or biometric data. Tampered tokens fail `crypto.timingSafeEqual` verification with HTTP `400` (`run_student_workspace_validation.js` Check 6).
4. **Guardian Access Revocation Propagation**
   - Student-initiated revocation (`POST /api/v1/student/guardians/:id/revoke`) immediately blocks Parent Portal endpoints (`GET /parent/child/dashboard/:email` -> `403`, Check 7).
5. **Mass Assignment & Academic Field Lock**
   - `POST /auth/update-profile` whitelists `workspace_preferences` & `setup_completed` while dropping `role`, `department`, `college_id`, and academic progression mutations (`run_student_workspace_validation.js` Check 9).
6. **File Upload & XSS Hardening**
   - Dispute evidence (`attendance.js`) and Support attachments (`workspace.routes.js`) validate magic bytes (`%PDF`, JPEG, PNG, WebP), use UUID filenames, cap size at `5MB`, and verify ownership on download.
   - Static scan across `portal/src/features/student/**` and `portal/src/components/layout/student/**` found `0` uses of `dangerouslySetInnerHTML`, `eval(`, or `new Function`. Nexa markdown (`StudentNexaChatView.tsx`) renders strictly via React elements.
   - `csvEscapeCell` in `workspace.routes.js` neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

## 2. Residual & Out-of-Scope Caveats
- No automated security claims are made for out-of-scope Admin/Teacher/Parent/Super-Admin UI modules or external infrastructure outside this repository.
- Local fallback HMAC secret (`smartface_id_fallback` in `workspace.routes.js`) assumes production deployments set `SECRET_KEY` or `JWT_SECRET` environment variables cleanly.
