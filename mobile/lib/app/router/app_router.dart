import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/shared/widgets/feature_placeholder_screen.dart';
import 'package:smartface_attendance/shared/widgets/phase_home_shell.dart';

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>(
  debugLabel: 'root',
);

/// Declarative GoRouter with StatefulShellRoute preserving tab state at 120 FPS.
final GoRouter appRouter = GoRouter(
  navigatorKey: rootNavigatorKey,
  initialLocation: AppRoutes.home,
  routes: [
    StatefulShellRoute.indexedStack(
      builder: (context, state, navigationShell) =>
          _AppShellScaffold(navigationShell: navigationShell),
      branches: [
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.home,
              builder: (context, state) => const PhaseHomeScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.attendance,
              builder: (context, state) => const FeaturePlaceholderScreen(
                icon: LucideIcons.scanFace,
                title: 'Face & QR Check-In',
                subtitle:
                    'Live liveness camera check-in and rotating anti-proxy QR scanner.',
                folderPath: 'lib/features/attendance/',
                phaseLabel: 'PHASE 2',
              ),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.insights,
              builder: (context, state) => const FeaturePlaceholderScreen(
                icon: LucideIcons.barChart3,
                title: 'Analytics & Nexa AI',
                subtitle:
                    'Attendance trends, bunk calculator, and streaming AI insights.',
                folderPath: 'lib/features/analytics/',
                phaseLabel: 'PHASE 3',
              ),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.profile,
              builder: (context, state) => const FeaturePlaceholderScreen(
                icon: LucideIcons.userRound,
                title: 'Profile & Settings',
                subtitle:
                    'Digital student/faculty ID, biometric setup, MFA, and workspace preferences.',
                folderPath: 'lib/features/profile/',
                phaseLabel: 'PHASE 2',
              ),
            ),
          ],
        ),
      ],
    ),
  ],
);

class _AppShellScaffold extends StatelessWidget {
  const _AppShellScaffold({required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  static const _items = [
    FloatingNavItem(icon: LucideIcons.layoutGrid, label: 'Home'),
    FloatingNavItem(icon: LucideIcons.scanFace, label: 'Scan'),
    FloatingNavItem(icon: LucideIcons.barChart3, label: 'Insights'),
    FloatingNavItem(icon: LucideIcons.userRound, label: 'Profile'),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      extendBody: true,
      body: navigationShell,
      bottomNavigationBar: FloatingBottomNav(
        items: _items,
        currentIndex: navigationShell.currentIndex,
        onTap: (index) => navigationShell.goBranch(
          index,
          initialLocation: index == navigationShell.currentIndex,
        ),
      ),
    );
  }
}
