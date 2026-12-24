# SmartFace Mobile — Phase 1 Architecture (Role & Feature-First)

Aligned verbatim with `backend/api/src/api/v1/`, `backend/api/src/shared/security/rbac.js`, and `portal/src/app/`.

## Folder Structure

```text
lib/
├── main.dart                         # 120Hz unlock, edge-to-edge chrome, root Provider
├── app/
│   ├── app.dart                      # MaterialApp.router + Forui FTheme + FToaster
│   ├── config/
│   │   └── app_env.dart              # Compile-time --dart-define config (no secrets)
│   ├── router/
│   │   ├── app_router.dart           # GoRouter StatefulShellRoute + FloatingBottomNav
│   │   └── app_routes.dart           # Typed route paths aligned with portal/src/app/
│   └── theme/
│       └── theme_controller.dart     # Dark (default) / Light mode controller
├── core/
│   ├── constants/
│   │   └── user_role.dart            # RBAC roles + hierarchy (rbac.js) & workspaces
│   ├── motion/
│   │   ├── app_motion.dart           # 120 FPS durations, curves, reduced-motion guard
│   │   └── app_page_transitions.dart # Open UI inspired slide+fade+scale route transition
│   ├── network/
│   │   └── api_endpoints.dart        # Versioned /api/v1 endpoints
│   └── state/
│       └── result.dart               # Sealed Result<T> error boundary
├── design_system/
│   ├── design_system.dart            # Barrel export
│   ├── tokens/
│   │   ├── app_colors.dart           # 3-layer palette synced with portal/globals.css
│   │   ├── app_spacing.dart          # 4/8dp rhythm, radii, minTap (48dp)
│   │   └── app_typography.dart       # Inter + JetBrains Mono tabular scale
│   ├── theme/
│   │   └── app_theme.dart            # Material 3 + Forui FThemeData bridge
│   └── components/
│       ├── modern_top_navbar.dart    # Blinkit-style collapsing animated top navbar
│       ├── floating_bottom_nav.dart  # Glassmorphic pill bottom nav (RepaintBoundary)
│       ├── animated_icon_badge.dart  # LivePulseDot + spring AnimatedIconAction
│       ├── app_skeleton.dart         # Shimmer skeleton primitives & dashboard loader
│       └── glass_surface.dart        # ByTune/Vercel hairline glass surface
├── features/                         # Domain vertical slices (Phase 2+: data/logic/ui)
│   ├── auth/                         # /api/v1/auth
│   ├── attendance/                   # /api/v1/attendance, /sessions, /accuracy
│   ├── leave/                        # /api/v1/leave
│   ├── academics/                    # /api/v1/academic
│   ├── timetable/                    # /api/v1/academic/timetable
│   ├── analytics/                    # /api/v1/analytics, /reports
│   ├── notifications/                # /api/v1/notifications
│   ├── ai_assistant/                 # Nexa AI / Generative UI (OpenUI Lang spec ref)
│   ├── profile/                      # User profile & Digital ID
│   └── settings/                     # Server, security, biometrics, theme
├── roles/                            # Role shells mirroring portal/src/app/
│   ├── student/                      # /student  -> /api/v1/student
│   ├── teacher/                      # /teacher  -> /api/v1/teacher
│   ├── admin/                        # /admin    -> /api/v1/admin, /super-admin
│   ├── parent/                       # /parent   -> /api/v1/parent
│   └── management/                   # HOD/Principal/Mgmt -> /api/v1/management
└── shared/
    └── widgets/
        ├── phase_home_shell.dart     # Phase 1 workspace showcase shell
        └── feature_placeholder_screen.dart
```

## Phase Plan
- **Phase 1 (Complete):** Fresh Flutter app, `getwidget` + `forui` + `go_router` + `lucide_icons_flutter` + `flutter_animate` + `shimmer` + `flutter_displaymode`, portal-synced design system, 120 FPS collapsing top navbar, floating bottom nav, live pulse & animated icon badges, skeleton loaders, role workspace switcher shell.
- **Phase 2:** Auth flow (`/auth/*`), secure token storage, API HTTP client + `Result<T>` repos, Student/Teacher/Parent core screens (face check-in, QR scanner/projector, timetable, leave).
- **Phase 3:** Admin & Management consoles, real-time WebSocket roster/telemetry, offline Hive queue, Nexa AI streaming cards (inspired by `thesysdev/openui`).
- **Phase 4:** Integration tests, accessibility & reduced-motion audit, release profiling on physical 120Hz device.
