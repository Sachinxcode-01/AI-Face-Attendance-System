# EXTERNAL BLOCKERS & UNEXECUTED VERIFICATION BOUNDARIES

**Audit Date:** 2026-12-06

| Boundary / Constraint | Status | Explanation |
| :--- | :---: | :--- |
| **Interactive Live-Browser E2E & WebSocket Walkthrough** | `UNEXECUTED` | Static TypeScript (`tsc --noEmit`), Next.js production build (`59/59` routes), and full backend HTTP E2E tests passed, while interactive Chrome UI drag-and-drop gestures and real-time browser rendering on `/admin/academics` were not driven interactively in this turn. |
| **Distributed Horizontal Multi-Node Lock** | `ARCHITECTURE_NOTE` | `withTenantScheduleLock` uses a single-process FIFO async queue (`shortcut` documented in source); multi-instance deployment should pair this with Redis Redlock alongside MongoDB unique partial indexes. |
| **MongoDB Atlas WAN Network Latency** | `ENVIRONMENT` | Integration/benchmark runs traverse WAN to remote Atlas (`~350 ms` RTT per query), elevating `GET /dashboard` cold queries (`~6.5s` avg across 3 samples) while cached/single queries average `345–577 ms`. |
| **Nexa External Model Deprecations (`test_nexa_phase2.js`)** | `UPSTREAM` | Upstream Groq (`llama-3.1-8b-instant`) and Gemini (`models/gemini-2.0-flash`) return HTTP `404` before Nexa local fallback passes all 10 unit checks cleanly. |
| **Facial Recognition Engine (`backend/ai/`)** | `POSTPONED (BY DESIGN)` | Untouched per Strict Design Preservation lock. |
