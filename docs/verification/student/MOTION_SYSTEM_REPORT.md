# Motion System Report

## 1. Unified Motion Module (`portal/src/lib/motion/index.tsx`)
Built on `framer-motion` (`^12.43.0`) already installed in `portal/package.json` — zero duplicate animation libraries added.

### Duration & Easing Configuration
- `MOTION_EASE`: `[0.22, 1, 0.36, 1]`
- `button`: `150ms` (`0.15s`)
- `card`: `180ms` (`0.18s`)
- `dropdown`: `180ms` (`0.18s`)
- `dialog`: `240ms` (`0.24s`)
- `sidebar`: `250ms` (`0.25s`)
- `page`: `260ms` (`0.26s`)
- `chart`: `550ms` (`0.55s`)

## 2. Primitives & Reduced Motion Accessibility
- `useSafeReducedMotion()`: combines browser OS `useReducedMotion()` (`prefers-reduced-motion`) AND the persisted user setting `localStorage.getItem('sf_reduced_motion') === 'true'`, reacting immediately to the `'sf:preferences-updated'` window event triggered by `/student/preferences`.
- `MotionPage`, `MotionStagger`, `MotionItem`: animate ONLY GPU-composited `opacity` and `transform` (`translateY`), degrading cleanly to static `<div>` elements when reduced motion is enabled.
- `AnimatedNumber`: `requestAnimationFrame` eased counter (`380ms`) for attendance metrics and streaks, snapping synchronously when reduced motion is enabled.
