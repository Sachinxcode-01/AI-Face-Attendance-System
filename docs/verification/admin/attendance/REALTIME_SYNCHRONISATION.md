# Real-Time Synchronisation Specification

## Dual Transport + Resilient Fallback
1. **WebSocket Gateway (`backend/api/src/infrastructure/websocket/`)**:
   - `/ws/live-logs` authenticates JWT + active `UserSession` for `admin`, `super_admin`, `hod`, `principal`, `management` (`LIVE_LOGS_ROLES`), scoping live events strictly by canonical `college_id`.
   - `modules/admin/interconnection.service.js` subscribes to `attendance.*` and `session.*` `DOMAIN_EVENTS` on `DomainEventBus`, invalidates analytics/timetable caches, pushes targeted user notifications, and broadcasts live log frames.
2. **Server-Sent Events (`GET /api/v1/admin/attendance-center/live-stream`)**:
   - Tenant-filtered SSE channel emitting real-time `attendance.events.js` (`liveStreamHub`) events with 25s heartbeats for environments blocking raw WebSocket upgrades.
3. **Frontend Hook (`portal/src/hooks/useAttendanceLive.ts`)**:
   - Subscribes to `/ws/live-logs` with exponential reconnect backoff (`3s` to `30s`) and falls back to 15s adaptive polling when offline/disconnected.
