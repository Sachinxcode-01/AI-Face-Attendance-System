# Student End-to-End Workflows

All Student Portal features interconnect via query parameters (`?subject=`, `?date=`, `?id=`, `?edit=`, `?filter=shortage`) and the `sf:open-nexa` contextual prompt helper (`nexaContext.ts`).

## 1. Unified Attendance Check-In Flow
`Dashboard Active Class Banner` -> `/student/checkin` -> Multi-session selector (if multiple classes active) + Server-authoritative countdown -> Camera QR BarcodeDetector OR Manual HMAC-SHA256 QR token / Biometric capture -> `POST /attendance/mark-qr` -> Authoritative confirmation card with receipt ID (`SF-QR-*`) -> Invalidate dashboard/attendance/heatmap/streaks caches -> `/student/attendance`.

## 2. Shortage Discovery & Recovery Flow
`Dashboard Overall Attendance KPI (Shortage badge)` -> `/student/subjects?filter=shortage` -> `Subject Card` -> Subject Detail Modal -> `Calculate Recovery` (`/student/calculator?subject=...`) -> Interactive target slider & hypothetical `Attend Next` / `Miss Next` controls (`POST /attendance/forecast/simulate`) -> `Ask Nexa` button (`openNexaWithPrompt`).

## 3. Leave Management Lifecycle
`Dashboard Quick Action` -> `/student/leave/apply` -> Select category & dates -> Auto-fetch affected published sessions (`GET /leave/preview-sessions`) -> `Save Draft` (`POST /leave/apply` with `save_as_draft: true`) OR `Submit Application` -> `/student/leave` -> Drafts show `Edit & Submit` (`/student/leave/apply?edit=<id>`) -> Click `Timeline` to view `Draft -> Pending -> Under Review -> Approved/Rejected/Withdrawn`.

## 4. Attendance Correction & Dispute Lifecycle
`Attendance History Record` (`/student/attendance`) OR `/student/corrections` -> Open Correction Modal -> Select Session & Category -> Optional PDF/Image Evidence (`POST /attendance/disputes/upload-evidence` with magic-byte check) -> Save Draft or Submit -> `PATCH /attendance/disputes/:id` or `Withdraw` -> Approved resolutions recalculate authoritative summaries via `studentAttendanceService`.

## 5. Notification & Timetable Deep Links
- Notification items inspect `extra_data` (`leave_id` -> `/student/leave?id=`, `dispute_id` -> `/student/corrections?id=`, `subject` -> `/student/subjects?subject=`, `session_id` -> `/student/checkin`, `security` -> `/student/security`).
- Timetable slots open a Lecture Detail Modal with direct `Open Check-In`, `Subject Overview`, and `Ask Nexa` actions.
