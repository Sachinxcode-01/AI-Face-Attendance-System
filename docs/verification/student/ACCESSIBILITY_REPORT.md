# Accessibility Report

## Implemented Controls & Semantic Structure
- **Keyboard Navigation & Shortcuts:**
  - `Ctrl+K` / `Cmd+K` opens the Global Search / Command Palette; Arrow keys, Enter, and `Escape` navigate and dismiss cleanly (`StudentCommandPalette.tsx`).
  - Dialogs (`Modal.tsx`, mobile drawer) support `Escape` closure, `role="dialog"`, `aria-modal="true"`, and scroll lock.
  - Floating Nexa copilot launcher provides keyboard `Enter` / `Space` activation alongside pointer dragging (`StudentFloatingNexa.tsx`).
- **Reduced Motion:** `useSafeReducedMotion()` combines OS `prefers-reduced-motion` and the student's `reduced_motion` preference toggle in `/student/preferences`, skipping page stagger, transform animations, and animated counter interpolation when enabled.
- **Non-Colour Status Indicators:** Heatmap (`StudentHeatmapView.tsx`), Dashboard KPIs, Subjects, Corrections, Leave, and Analytics pair color cues with icons and text badges (`Present`, `Late`, `Absent`, `Leave`, `Holiday`, `Off-Day`, `Shortage`, `Eligible`).
- **Form Labels & Error Announcements:** Inputs include explicit `<label>` associations or `aria-label` attributes and `role="alert"` / `role="status"` announcements on critical form feedback.

*Honesty Note:* No standalone automated `axe-core` CLI sweep was executed; claims are bounded strictly to implemented semantic patterns and Playwright keyboard/UI execution checks.
