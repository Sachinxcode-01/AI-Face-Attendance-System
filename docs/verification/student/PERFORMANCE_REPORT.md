# Performance Report

## 1. Next.js Production Bundle Sizing (`next build` — `74/74` Routes)
- **Shared First Load JS across routes:** `106 kB` (`chunks/1517` `50.9 kB`, `chunks/4bd1b696` `53 kB`, shared `2.03 kB`)
- **Middleware:** `32.6 kB`
- **Student Portal Page Weights:**
  - `/student` (Dashboard): `9.9 kB` page JS (`240 kB` First Load JS)
  - `/student/checkin`: `11 kB` (`241 kB` First Load)
  - `/student/attendance`: `9.38 kB` (`243 kB` First Load)
  - `/student/calculator`: `3.94 kB` (`238 kB` First Load)
  - `/student/digital-id`: `5.78 kB` (`245 kB` First Load)
  - `/student/ai-chat`: `8.16 kB` (`238 kB` First Load)
  - `/student/preferences` / `/student/settings`: `164 B` / `166 B` (`234 kB` First Load)

## 2. Observed Headless Chromium Route Navigation Timings (`e2e_results.json`)
Measured from `page.goto()` to settled DOM render + data hydration (`domcontentloaded` + UI stabilize) on localhost production build:
- Fastest routes: `/student/reports` (`533 ms`), `/student/calendar` (`537 ms`), `/student/leave` (`537 ms`), `/student/support` (`537 ms`), `/student/checkin` (`544 ms`), `/student/announcements` (`546 ms`)
- Core Dashboard (`/student`): `618 ms`
- Heaviest views: `/student/analytics` (`700 ms`), `/student/security` (`687 ms`), `/student/academic-history` (`668 ms`)

## 3. Observed Local API Latencies (from Playwright E2E Backend Logs)
- `/api/v1/student/support/articles`: `71 ms`
- `/api/v1/student/announcements`: `202 ms – 474 ms`
- `/leave/student/:email`: `211 ms`
- `/auth/profile`: `132 ms – 445 ms` (`304` cached responses `132 ms – 400 ms`)
- `/attendance/dashboard`: `342 ms – 1193 ms` (cold aggregation vs warm cache)

## 4. Resource Cleanup Controls
- `StudentCheckinView.tsx`: stops all `MediaStream` tracks and clears `BarcodeDetector` timeouts and countdown intervals on unmount/mode switch.
- `StudentNexaChatView.tsx` & `StudentFloatingNexa.tsx`: abort active SSE streams on unmount or `Stop Generation`.
- `useAttendanceLive.ts`: manages a single shared WebSocket connection per shell mount.

*Note on Core Web Vitals:* Full Lighthouse lab audits (LCP/INP/CLS) were not executed externally; route load timings above and zero layout-shift skeleton loading states were observed directly in Chromium.
