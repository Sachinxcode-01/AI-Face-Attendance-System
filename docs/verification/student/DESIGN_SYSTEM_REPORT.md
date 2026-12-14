# Design System Report

## 1. Visual Identity & Palette Preservation
All Student Portal views preserve the existing SmartFace dark obsidian design tokens declared in `portal/src/app/globals.css`:
- Canvas / Base: `#050507`
- Elevated Card Surface: `#101016` / `#16161D` (`card-surface`, `card-bytune`)
- Primary Accent: `#8F8BFF` (`--accent`) and Secondary Ice Blue `#6FD8FF` (`--accent-2`)
- Hairline Borders: `rgba(255, 255, 255, 0.08)` (`border-edge`)

## 2. Shared UI Infrastructure Reused
- `PageHeader`: consistent kicker, `font-display` H1 title, muted subtitle, optional `backTo` link, and right-aligned action slots.
- `Card` & `CardHeader`: unified `22px` card radius, subtitle truncation, icon slots, and `right` badge/action slots.
- `Badge`: consistent `tone` semantics (`success`, `danger`, `warning`, `info`, `neutral`, `purple`) with uppercase mono pills; always paired with text/icons for status clarity.
- `Modal`: `Escape`-key dismissal, scroll lock on `document.body`, responsive `max-h-[calc(100dvh-1.5rem)]`, accessible `role="dialog"` and `aria-modal="true"`.
- `SkeletonCard`, `SkeletonTable`, `SkeletonChart`: loading placeholders preventing cumulative layout shifts (`CLS`).
- `EmptyState`: distinguishes empty datasets from failed network errors (`Card` + Retry button).

## 3. UI Verification Evidence
Verified via Playwright headful-mode equivalent DOM rendering and screenshots (`docs/verification/student/screenshots/desktop_dashboard.png`, `mobile_dashboard.png`, `desktop_calculator.png`, `desktop_digital_id.png`, `mobile_timetable.png`).
