import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/analytics/ui/insights_nexa_screen.dart';
import 'package:smartface_attendance/features/attendance/ui/attendance_scan_screen.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/ui/accept_invitation_screen.dart';
import 'package:smartface_attendance/features/auth/ui/forgot_reset_password_screen.dart';
import 'package:smartface_attendance/features/auth/ui/login_screen.dart';
import 'package:smartface_attendance/features/auth/ui/mfa_challenge_screen.dart';
import 'package:smartface_attendance/features/auth/ui/oauth_callback_screen.dart';
import 'package:smartface_attendance/features/auth/ui/pending_access_screen.dart';
import 'package:smartface_attendance/features/auth/ui/register_screen.dart';
import 'package:smartface_attendance/features/auth/ui/verify_screen.dart';
import 'package:smartface_attendance/features/auth/ui/workspace_select_screen.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';
import 'package:smartface_attendance/features/onboarding/ui/onboarding_screen.dart';
import 'package:smartface_attendance/features/onboarding/ui/role_setup_wizard_screen.dart';
import 'package:smartface_attendance/features/onboarding/ui/splash_screen.dart';
import 'package:smartface_attendance/features/profile/ui/profile_screen.dart';
import 'package:smartface_attendance/features/timetable/ui/timetable_screen.dart';
import 'package:smartface_attendance/shared/widgets/role_home_router.dart';

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>(
  debugLabel: 'root',
);

/// Auth-guarded declarative GoRouter covering every portal auth & role flow.
GoRouter createAppRouter(
  SessionController session, {
  OnboardingController? onboarding,
}) {
  final listenable = onboarding != null
      ? Listenable.merge([session, onboarding])
      : session;
  final startAtSplash = onboarding != null && !onboarding.hasCompletedOnboarding;

  return GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: startAtSplash ? AppRoutes.splash : AppRoutes.login,
    refreshListenable: listenable,
    redirect: (context, state) {
      final loc = state.matchedLocation;
      if (loc == AppRoutes.splash || loc == AppRoutes.onboarding) {
        return null;
      }

      final isPublicAuthRoute =
          loc == AppRoutes.login ||
          loc == AppRoutes.register ||
          loc == AppRoutes.verify ||
          loc == AppRoutes.forgotPassword ||
          loc == AppRoutes.resetPassword ||
          loc == AppRoutes.acceptInvitation ||
          loc == AppRoutes.oauthCallback;

      if (session.status == SessionStatus.initializing) return null;

      if (session.status == SessionStatus.unauthenticated) {
        return isPublicAuthRoute ? null : AppRoutes.login;
      }

      if (session.status == SessionStatus.mfaRequired) {
        return loc == AppRoutes.mfa ? null : AppRoutes.mfa;
      }

      if (session.status == SessionStatus.pendingAccess) {
        final allowed =
            loc == AppRoutes.pendingAccess ||
            loc == AppRoutes.verify ||
            loc == AppRoutes.acceptInvitation;
        return allowed ? null : AppRoutes.pendingAccess;
      }

      if (session.status == SessionStatus.workspaceSelection) {
        return loc == AppRoutes.selectWorkspace
            ? null
            : AppRoutes.selectWorkspace;
      }

      // Guide newly authenticated users through their role setup wizard once.
      if (loc == AppRoutes.setup) return null;
      final needsSetup =
          onboarding != null &&
          !onboarding.hasCompletedSetup(session.activeRoleWorkspace);

      // Authenticated users trying to view login/register go to setup or home.
      if (loc == AppRoutes.login ||
          loc == AppRoutes.register ||
          loc == AppRoutes.mfa ||
          loc == AppRoutes.pendingAccess) {
        return needsSetup ? AppRoutes.setup : AppRoutes.home;
      }
      return null;
    },
    routes: [
      GoRoute(
        path: AppRoutes.splash,
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: AppRoutes.onboarding,
        builder: (context, state) => const OnboardingScreen(),
      ),
      GoRoute(
        path: AppRoutes.setup,
        builder: (context, state) => const RoleSetupWizardScreen(),
      ),
      GoRoute(
        path: AppRoutes.login,
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: AppRoutes.register,
        builder: (context, state) => const RegisterScreen(),
      ),
      GoRoute(
        path: AppRoutes.verify,
        builder: (context, state) => VerifyScreen(
          initialEmail: state.uri.queryParameters['email'] ?? '',
          mode: state.uri.queryParameters['mode'] ?? 'login',
        ),
      ),
      GoRoute(
        path: AppRoutes.forgotPassword,
        builder: (context, state) => ForgotResetPasswordScreen(
          initialEmail: state.uri.queryParameters['email'] ?? '',
        ),
      ),
      GoRoute(
        path: AppRoutes.resetPassword,
        builder: (context, state) => ForgotResetPasswordScreen(
          startAtReset: true,
          initialEmail: state.uri.queryParameters['email'] ?? '',
        ),
      ),
      GoRoute(
        path: AppRoutes.mfa,
        builder: (context, state) => const MfaChallengeScreen(),
      ),
      GoRoute(
        path: AppRoutes.acceptInvitation,
        builder: (context, state) => AcceptInvitationScreen(
          initialToken: state.uri.queryParameters['token'] ?? '',
        ),
      ),
      GoRoute(
        path: AppRoutes.oauthCallback,
        builder: (context, state) {
          final frag = state.uri.fragment;
          final fragParams = frag.isNotEmpty
              ? Uri.splitQueryString(frag)
              : const <String, String>{};
          return OAuthCallbackScreen(
            provider: state.uri.queryParameters['provider'] ?? '',
            handoffToken:
                fragParams['handoff'] ??
                state.uri.queryParameters['handoff'] ??
                '',
            errorCode: state.uri.queryParameters['error'] ?? '',
          );
        },
      ),
      GoRoute(
        path: AppRoutes.pendingAccess,
        builder: (context, state) => const PendingAccessScreen(),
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
