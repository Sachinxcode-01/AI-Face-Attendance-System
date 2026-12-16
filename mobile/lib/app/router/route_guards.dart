/*
|--------------------------------------------------------------------------
| File: route_guards.dart
|--------------------------------------------------------------------------
| Project: Nexa AI
|
| Purpose:
| Implements authentication and authorization route guards for GoRouter.
| Replaces manual routing redirects with declarative security filters.
|--------------------------------------------------------------------------
*/

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:smartface_attendance/core/di/service_locator.dart';
import 'package:smartface_attendance/features/auth/controllers/session_manager.dart';
import 'package:smartface_attendance/app/router/route_names.dart';
import 'package:smartface_attendance/app/constants/app_constants.dart';

class RouteGuards {
  static String? handleRedirect(BuildContext context, GoRouterState state) {
    final session = sl<SessionManager>();
    final isLoggedIn = session.isLoggedIn;
    final role = session.userRole;
    final path = state.uri.path;

    final isGuestOnlyRoute =
        path == AppRoutes.onboardingPath ||
        path == AppRoutes.loginPath ||
        path == AppRoutes.registerPath ||
        path == AppRoutes.forgotPasswordPath ||
        path == AppRoutes.otpPath ||
        path == AppRoutes.mfaChallengePath ||
        path == AppRoutes.splashPath ||
        path == AppRoutes.introImagesPath ||
        path == '/auth/callback' ||
        path == '/callback' ||
        path == '/reset-password';

    // 1. Unauthenticated users must only access guest routes; otherwise redirect to Login.
    if (!isLoggedIn) {
      if (isGuestOnlyRoute) {
        return null;
      }

      debugPrint(
        '[RouteGuard] Guest trying to access "$path". Redirecting to Login.',
      );
      return AppRoutes.loginPath;
    }

    // 1b. Account pending / pre-workspace selection MUST resolve before dashboards
    if (session.accountState != null &&
        session.accountState != 'active' &&
        session.workspaces.isEmpty) {
      if (path != AppRoutes.pendingAccessPath) {
        return AppRoutes.pendingAccessPath;
      }
      return null;
    }

    if (session.workspacePending ||
        session.requiresWorkspaceSelection ||
        role == UserRole.unknown) {
      final target = session.workspaces.isNotEmpty
          ? AppRoutes.selectWorkspacePath
          : AppRoutes.pendingAccessPath;
      if (path != target) {
        return target;
      }
      return null;
    }

    // 2. Authenticated users with active workspace: evaluate flow completion
    final roleLower = session.role?.toLowerCase() ?? 'student';

    if (!session.introCompleted) {
      if (path != AppRoutes.introPath) {
        debugPrint('[RouteGuard] Intro not completed. Redirecting to Intro.');
        return AppRoutes.introPath;
      }
      return null;
    }

    if (!session.wizardCompleted &&
        role != UserRole.admin &&
        role != UserRole.superAdmin) {
      final isOnSetupRoute =
          path == AppRoutes.setupWizardPath || path.startsWith('/setup/');
      if (!isOnSetupRoute) {
        debugPrint(
          '[RouteGuard] Wizard not completed. Redirecting to setup for role: $roleLower',
        );
        return '/setup/$roleLower';
      }
      return null;
    }

    // 3. User has completed all steps. Prevent accessing auth/setup/pending pages
    //    (allow explicit workspace selection screen only when user has multiple workspaces).
    final isFlowSetupRoute =
        isGuestOnlyRoute ||
        path == AppRoutes.pendingAccessPath ||
        path == AppRoutes.introPath ||
        path == AppRoutes.setupWizardPath ||
        path.startsWith('/setup/') ||
        (path == AppRoutes.selectWorkspacePath && session.workspaces.length <= 1);

    if (isFlowSetupRoute) {
      final dashboard = _getDashboardPathForRole(role);
      debugPrint(
        '[RouteGuard] User completed onboarding, guest route accessed. Redirecting to: $dashboard',
      );
      return dashboard;
    }

    // 4. Role-based path access control
    if (path.startsWith('/student') && role != UserRole.student) {
      debugPrint('[RouteGuard] Blocked non-student user ($role) from "$path"');
      return AppRoutes.unauthorizedPath;
    }

    if (path.startsWith('/teacher') && role != UserRole.teacher) {
      debugPrint('[RouteGuard] Blocked non-teacher user ($role) from "$path"');
      return AppRoutes.unauthorizedPath;
    }

    if (path.startsWith('/parent') && role != UserRole.parent) {
      debugPrint('[RouteGuard] Blocked non-parent user ($role) from "$path"');
      return AppRoutes.unauthorizedPath;
    }

    if (path.startsWith('/admin') &&
        role != UserRole.admin &&
        role != UserRole.superAdmin) {
      debugPrint('[RouteGuard] Blocked non-admin user ($role) from "$path"');
      return AppRoutes.unauthorizedPath;
    }

    if (path.startsWith('/management') &&
        role != UserRole.hod &&
        role != UserRole.principal &&
        role != UserRole.management &&
        role != UserRole.admin &&
        role != UserRole.superAdmin) {
      debugPrint('[RouteGuard] Blocked user ($role) from "$path"');
      return AppRoutes.unauthorizedPath;
    }

    if (path == AppRoutes.analyticsDashboardPath &&
        ![
          UserRole.superAdmin,
          UserRole.admin,
          UserRole.teacher,
          UserRole.hod,
          UserRole.principal,
          UserRole.management,
        ].contains(role)) {
      debugPrint('[RouteGuard] Blocked user ($role) from "$path"');
      return AppRoutes.unauthorizedPath;
    }

    return null;
  }

  /// Maps a concrete user role to their landing dashboard page.
  static String _getDashboardPathForRole(UserRole role) {
    switch (role) {
      case UserRole.superAdmin:
      case UserRole.admin:
        return AppRoutes.adminHomePath;
      case UserRole.teacher:
        return AppRoutes.teacherHomePath;
      case UserRole.student:
        return AppRoutes.studentHomePath;
      case UserRole.parent:
        return AppRoutes.parentHomePath;
      case UserRole.hod:
      case UserRole.principal:
      case UserRole.management:
        return AppRoutes.managementDashboardPath;
      default:
        return AppRoutes.loginPath;
    }
  }
}
