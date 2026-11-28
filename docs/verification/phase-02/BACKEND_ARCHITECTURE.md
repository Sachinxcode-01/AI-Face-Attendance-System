# SmartFace Phase 02 — Backend Modular Architecture

## 1. Entry Points & Runtime Flow
- **Server Entry Point**: `backend/api/src/server.js` (`package.json` `"start": "node src/server.js"`, `Dockerfile` `CMD ["node", "src/server.js"]`). Initialises MongoDB (`infrastructure/database`), scheduled jobs (`jobs/`), HTTP server, WebSocket gateway (`infrastructure/websocket`), and graceful shutdown (`SIGINT`/`SIGTERM`).
- **Express Application**: `backend/api/src/app.js` exports the configured Express `app` cleanly with zero circular dependency back to `server.js`.
- **Middleware Stack**:
  1. `shared/middleware/requestId.js` (`X-Request-ID` correlation)
  2. `shared/middleware/securityHeaders.js`
  3. `cors` (origin whitelist in production via `config/app.config.js`)
  4. `express.json({ limit: '2mb' })` + `shared/middleware/sanitizer.js` (NoSQL key stripping)
  5. `middleware/logger.js` + `middleware/rateLimiter.js` (`limitGeneralApi`)
  6. `/api/v1` (`api/v1/index.js`) + legacy/root `/api` compatibility mounts
  7. `shared/errors/errorHandler.js` (`notFoundHandler`, `globalErrorHandler`)

## 2. Role-Based `/api/v1` Surfaces
- `/api/v1/auth` -> `api/v1/auth/index.js`
- `/api/v1/student` -> `api/v1/student/` (`dashboard.routes.js`, `profile.routes.js`, `attendance.routes.js`, `disputes.routes.js`, `leave.routes.js`, `index.js`)
- `/api/v1/teacher` -> `api/v1/teacher/` (`sessions.routes.js`, `leave.routes.js`, `index.js`)
- `/api/v1/admin` -> `api/v1/admin/` (`management.routes.js`, `index.js`)
- `/api/v1/parent` -> `api/v1/parent/` (`wards.routes.js`, `index.js`)
- `/api/v1/super-admin` -> `api/v1/super-admin/` (`saas.routes.js`, `index.js`)
- `/api/v1` shared -> `api/v1/shared/index.js` (`/ai/status`)
