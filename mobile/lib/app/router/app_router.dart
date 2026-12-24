import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/analytics/ui/insights_nexa_screen.dart';
import 'package:smartface_attendance/features/attendance/ui/attendance_scan_screen.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/ui/login_screen.dart';
import 'package:smartface_attendance/features/auth/ui/register_screen.dart';
import 'package:smartface_attendance/features/auth/ui/workspace_select_screen.dart';
import 'package:smartface_attendance/features/profile/ui/profile_screen.dart';
import 'package:smartface_attendance/features/timetable/ui/timetable_screen.dart';
import 'package:smartface_attendance/shared/widgets/role_home_router.dart';

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>(
  debugLabel: 'root',
);

/// Builds the auth-guarded declarative GoRouter bound to [SessionController].
GoRouter createAppRouter(SessionController session) {
  return GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: AppRoutes.login,
    refreshListenable: session,
    redirect: (context, state) {
      final loc = state.matchedLocation;
      final isAuthRoute =
          loc == AppRoutes.login || loc == AppRoutes.register;
      final isWorkspaceRoute = loc == AppRoutes.selectWorkspace;

      if (session.status == SessionStatus.initializing) return null;

      if (session.status == SessionStatus.unauthenticated) {
        return isAuthRoute ? null : AppRoutes.login;
      }

      if (session.status == SessionStatus.workspaceSelection) {
        return isWorkspaceRoute ? null : AppRoutes.selectWorkspace;
      }

      if (isAuthRoute) return AppRoutes.home;
      return null;
    },
    routes: [
      GoRoute(
        path: AppRoutes.login,
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: AppRoutes.register,
        builder: (context, state) => const RegisterScreen(),
      ),
      GoRoute(
        path: AppRoutes.selectWorkspace,
        builder: (context, state) => const WorkspaceSelectScreen(),
      ),
      GoRoute(
        path: AppRoutes.timetable,
        builder: (context, state) => const TimetableScreen(),
      ),
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) =>
            _AppShellScaffold(navigationShell: navigationShell),
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.home,
                builder: (context, state) => const RoleHomeScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.attendance,
                builder: (context, state) => const AttendanceScanScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.insights,
                builder: (context, state) => const InsightsNexaScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: AppRoutes.profile,
                builder: (context, state) => const ProfileScreen(),
              ),
            ],
          ),
        ],
      ),
    ],
  );
}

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
