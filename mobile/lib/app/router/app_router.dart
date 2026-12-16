/*
|--------------------------------------------------------------------------
| File: app_router.dart
|--------------------------------------------------------------------------
| Project: Nexa AI
|
| Purpose:
| Declares the root GoRouter setup with role-based StatefulShellRoute
| configurations and unauthenticated/authorized route guards.
|--------------------------------------------------------------------------
*/

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:animated_icon/animated_icon.dart';
import 'package:smartface_attendance/shared/widgets/smart_salomon_bottom_bar.dart';
import 'package:smartface_attendance/app/constants/app_constants.dart';
import 'package:smartface_attendance/design_system/ui/ui.dart'
    show TabTransitionWrapper;
import 'package:smartface_attendance/app/router/route_guards.dart';
import 'package:smartface_attendance/app/router/route_names.dart';
import 'package:smartface_attendance/core/di/service_locator.dart';
import 'package:smartface_attendance/features/student/screens/student_timetable_screen.dart';
import 'package:smartface_attendance/features/admin/screens/admin_users_screen.dart';
import 'package:smartface_attendance/features/management/screens/management_dashboard_screen.dart';

// Guest / Unauthenticated Screens
import 'package:smartface_attendance/features/auth/screens/splash_screen.dart';
import 'package:smartface_attendance/features/auth/screens/onboarding_screen.dart';
import 'package:smartface_attendance/features/auth/screens/intro_image_screen.dart';
import 'package:smartface_attendance/features/auth/screens/intro_screen.dart';
import 'package:smartface_attendance/features/auth/screens/login_screen.dart';
import 'package:smartface_attendance/features/auth/screens/register_screen.dart';
import 'package:smartface_attendance/features/auth/screens/forgot_password_screen.dart';
import 'package:smartface_attendance/features/auth/screens/otp_screen.dart';
import 'package:smartface_attendance/features/auth/screens/setup_wizard_screen.dart';
import 'package:smartface_attendance/features/auth/screens/mfa_challenge_screen.dart';
import 'package:smartface_attendance/features/auth/screens/workspace_selection_screen.dart';
import 'package:smartface_attendance/features/auth/screens/pending_access_screen.dart';

// Student Screens
import 'package:smartface_attendance/features/student/screens/student_home_screen.dart';
import 'package:smartface_attendance/features/student/screens/attendance_hub_screen.dart';
import 'package:smartface_attendance/features/student/screens/student_bunk_calculator_screen.dart';
import 'package:smartface_attendance/features/student/screens/student_id_card_screen.dart';
import 'package:smartface_attendance/features/student/screens/student_face_checkin_screen.dart';
import 'package:smartface_attendance/features/teacher/screens/attendance_command_center.dart';
import 'package:smartface_attendance/features/teacher/screens/teacher_at_risk_screen.dart';
import 'package:smartface_attendance/features/teacher/screens/teacher_roster_override_screen.dart';
import 'package:smartface_attendance/features/parent/screens/parent_link_ward_screen.dart';
import 'package:smartface_attendance/features/admin/screens/admin_intruder_sentinel_screen.dart';
import 'package:smartface_attendance/features/attendance/screens/qr_scanner_screen.dart';
import 'package:smartface_attendance/features/leave/screens/leave_history_screen.dart';
import 'package:smartface_attendance/features/leave/screens/leave_apply_screen.dart';
import 'package:smartface_attendance/features/leave/screens/student_leave_dashboard_screen.dart';
import 'package:smartface_attendance/features/leave/screens/leave_details_screen.dart';
import 'package:smartface_attendance/features/leave/screens/teacher_leave_dashboard_screen.dart';
import 'package:smartface_attendance/features/leave/screens/admin_leave_analytics_screen.dart';
import 'package:smartface_attendance/features/notifications/screens/notification_nexus_screen.dart';
import 'package:smartface_attendance/features/profile/screens/student_profile_screen.dart';
import 'package:smartface_attendance/features/sync/screens/sync_dashboard_screen.dart';

// Teacher Screens
import 'package:smartface_attendance/features/teacher/screens/teacher_dashboard_screen.dart';
import 'package:smartface_attendance/features/teacher/screens/qr_projector_screen.dart';
import 'package:smartface_attendance/features/teacher/screens/teacher_dispute_correction_screen.dart';
import 'package:smartface_attendance/features/teacher/screens/teacher_ai_copilot_screen.dart';
import 'package:smartface_attendance/features/attendance/screens/live_monitor_screen.dart';
import 'package:smartface_attendance/features/attendance/screens/qr_generator_screen.dart';
import 'package:smartface_attendance/features/analytics/screens/teacher_stats_screen.dart';
import 'package:smartface_attendance/features/profile/screens/profile_screen.dart';
import 'package:smartface_attendance/features/teacher/screens/train_faces_screen.dart';
import 'package:smartface_attendance/features/teacher/screens/system_health_screen.dart';

// Parent Screens
import 'package:smartface_attendance/features/parent/screens/parent_dashboard_screen.dart';
// ignore: duplicate_import
import 'package:smartface_attendance/features/parent/screens/parent_attendance_logs_screen.dart';
// ignore: duplicate_import
import 'package:smartface_attendance/features/parent/screens/parent_leave_status_screen.dart';

// Admin Screens
import 'package:smartface_attendance/features/admin/screens/admin_home_screen.dart';
import 'package:smartface_attendance/features/admin/screens/security_logs_screen.dart';
import 'package:smartface_attendance/features/analytics/screens/ai_analytics_screen.dart';
import 'package:smartface_attendance/features/analytics/screens/ai_analyst_screen.dart';
import 'package:smartface_attendance/features/analytics/screens/analytics_dashboard_screen.dart';
import 'package:smartface_attendance/features/settings/screens/server_settings_screen.dart';
import 'package:smartface_attendance/features/settings/screens/component_showcase_screen.dart';
import 'package:smartface_attendance/features/chatbot/widgets/floating_chatbot_overlay.dart';

// Session Manager for listening to login state changes
import 'package:smartface_attendance/features/auth/controllers/session_manager.dart';

// Global Key for root navigator
final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>(
  debugLabel: 'root',
);

// Shell Navigators
final GlobalKey<NavigatorState> studentShellKey = GlobalKey<NavigatorState>(
  debugLabel: 'studentShell',
);
final GlobalKey<NavigatorState> teacherShellKey = GlobalKey<NavigatorState>(
  debugLabel: 'teacherShell',
);
final GlobalKey<NavigatorState> parentShellKey = GlobalKey<NavigatorState>(
  debugLabel: 'parentShell',
);
final GlobalKey<NavigatorState> adminShellKey = GlobalKey<NavigatorState>(
  debugLabel: 'adminShell',
);

/// Custom horizontal slide + fade transition matching our premium motion specifications (300-350ms, easeOutCubic)
Page<dynamic> buildPageWithTransition<T>({
  required BuildContext context,
  required GoRouterState state,
  required Widget child,
}) {
  final reduceMotion = MediaQuery.maybeOf(context)?.disableAnimations ?? false;

  if (reduceMotion) {
    return NoTransitionPage<T>(key: state.pageKey, child: child);
  }

  return CustomTransitionPage<T>(
    key: state.pageKey,
    child: child,
    transitionsBuilder: (context, animation, secondaryAnimation, child) {
      final inCurve = CurvedAnimation(
        parent: animation,
        curve: Curves.easeOutCubic,
        reverseCurve: Curves.easeInCubic,
      );
      final secCurve = CurvedAnimation(
        parent: secondaryAnimation,
        curve: Curves.easeOutCubic,
      );

      return SlideTransition(
        position: Tween<Offset>(
          begin: const Offset(0.05, 0.0),
          end: Offset.zero,
        ).animate(inCurve),
        child: FadeTransition(
          opacity: inCurve,
          child: ScaleTransition(
            scale: Tween<double>(begin: 1.0, end: 0.96).animate(secCurve),
            child: child,
          ),
        ),
      );
    },
    transitionDuration: const Duration(milliseconds: 320),
    reverseTransitionDuration: const Duration(milliseconds: 260),
  );
}

/// Spring-slide-up modal transition for bottom-sheets, detail popups, and dialogs.
Page<dynamic> buildModalPageWithTransition<T>({
  required BuildContext context,
  required GoRouterState state,
  required Widget child,
}) {
  final reduceMotion = MediaQuery.maybeOf(context)?.disableAnimations ?? false;

  if (reduceMotion) {
    return NoTransitionPage<T>(key: state.pageKey, child: child);
  }

  return CustomTransitionPage<T>(
    key: state.pageKey,
    child: child,
    transitionsBuilder: (context, animation, secondaryAnimation, child) {
      final curve = CurvedAnimation(
        parent: animation,
        curve: Curves.easeOutCubic,
        reverseCurve: Curves.easeInCubic,
      );

      return SlideTransition(
        position: Tween<Offset>(
          begin: const Offset(0.0, 0.08),
          end: Offset.zero,
        ).animate(curve),
        child: FadeTransition(opacity: curve, child: child),
      );
    },
    transitionDuration: const Duration(milliseconds: 280),
    reverseTransitionDuration: const Duration(milliseconds: 220),
  );
}

/// Configures root declarative GoRouter structure
final GoRouter appRouter = GoRouter(
  navigatorKey: rootNavigatorKey,
  initialLocation: AppRoutes.splashPath,
  refreshListenable: sl<SessionManager>(),
  redirect: RouteGuards.handleRedirect,
  errorBuilder: (context, state) => Scaffold(
    backgroundColor: AppColors.bgDeep,
    body: Center(
      child: Text(
        'Page Not Found: ${state.uri.path}',
        style: AppText.heading(color: AppColors.errorLight),
      ),
    ),
  ),
  routes: [
    // ── ROUTE ALIAS REDIRECTS ──────────────────────────────────────────────
    GoRoute(
      path: '/splash',
      redirect: (context, state) => AppRoutes.splashPath,
    ),
    GoRoute(
      path: '/welcome',
      redirect: (context, state) => AppRoutes.onboardingPath,
    ),
    GoRoute(path: '/login', redirect: (context, state) => AppRoutes.loginPath),
    GoRoute(
      path: '/register',
      redirect: (context, state) => AppRoutes.registerPath,
    ),
    GoRoute(path: '/otp', redirect: (context, state) => AppRoutes.otpPath),
    GoRoute(
      path: '/forgot-password',
      redirect: (context, state) => AppRoutes.forgotPasswordPath,
    ),
    GoRoute(
      path: '/reset-password',
      redirect: (context, state) => AppRoutes.forgotPasswordPath,
    ),
    GoRoute(
      path: '/setup/student',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/setup/parent',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/setup/teacher',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/setup/admin',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/setup/super_admin',
      redirect: (context, state) => AppRoutes.adminHomePath,
    ),
    GoRoute(
      path: '/setup/hod',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/setup/principal',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/setup/management',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/setup/staff',
      redirect: (context, state) => AppRoutes.setupWizardPath,
    ),
    GoRoute(
      path: '/student/home',
      redirect: (context, state) => AppRoutes.studentHomePath,
    ),
    GoRoute(
      path: '/teacher/home',
      redirect: (context, state) => AppRoutes.teacherHomePath,
    ),
    GoRoute(
      path: '/admin/home',
      redirect: (context, state) => AppRoutes.adminHomePath,
    ),
    GoRoute(
      path: '/parent/home',
      redirect: (context, state) => AppRoutes.parentHomePath,
    ),
    GoRoute(
      path: '/profile',
      redirect: (context, state) {
        final role = Provider.of<SessionManager>(
          context,
          listen: false,
        ).userRole;
        switch (role) {
          case UserRole.student:
            return AppRoutes.studentProfilePath;
          case UserRole.teacher:
            return AppRoutes.teacherProfilePath;
          case UserRole.parent:
            return '/parent/profile';
          case UserRole.admin:
            return AppRoutes.adminProfilePath;
          case UserRole.hod:
          case UserRole.principal:
          case UserRole.management:
            return AppRoutes.managementDashboardPath;
          default:
            return AppRoutes.loginPath;
        }
      },
    ),

    // ── GUEST / UNAUTHENTICATED ROUTES ──────────────────────────────────────
    GoRoute(
      path: AppRoutes.splashPath,
      name: AppRoutes.splashName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const SplashScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.onboardingPath,
      name: AppRoutes.onboardingName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const OnboardingScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.introImagesPath,
      name: AppRoutes.introImagesName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const IntroImageScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.introPath,
      name: AppRoutes.introName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const IntroScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.loginPath,
      name: AppRoutes.loginName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const LoginScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.registerPath,
      name: AppRoutes.registerName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const RegisterScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.forgotPasswordPath,
      name: AppRoutes.forgotPasswordName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const ForgotPasswordScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.otpPath,
      name: AppRoutes.otpName,
      pageBuilder: (context, state) {
        final email = state.extra as String?;
        return buildPageWithTransition(
          context: context,
          state: state,
          child: OTPScreen(email: email),
        );
      },
    ),
    GoRoute(
      path: AppRoutes.setupWizardPath,
      name: AppRoutes.setupWizardName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const SetupWizardScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.mfaChallengePath,
      name: AppRoutes.mfaChallengeName,
      pageBuilder: (context, state) {
        final token = state.extra as String? ??
            state.uri.queryParameters['mfa_token'];
        return buildPageWithTransition(
          context: context,
          state: state,
          child: MfaChallengeScreen(mfaToken: token),
        );
      },
    ),
    GoRoute(
      path: AppRoutes.selectWorkspacePath,
      name: AppRoutes.selectWorkspaceName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const WorkspaceSelectionScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.pendingAccessPath,
      name: AppRoutes.pendingAccessName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const PendingAccessScreen(),
      ),
    ),
    GoRoute(
      path: '/auth/callback',
      redirect: (context, state) {
        final mfa = state.uri.queryParameters['mfa_token'];
        if (mfa != null && mfa.isNotEmpty) {
          return '${AppRoutes.mfaChallengePath}?mfa_token=${Uri.encodeComponent(mfa)}';
        }
        return AppRoutes.loginPath;
      },
    ),
    GoRoute(
      path: '/callback',
      redirect: (context, state) {
        final mfa = state.uri.queryParameters['mfa_token'];
        if (mfa != null && mfa.isNotEmpty) {
          return '${AppRoutes.mfaChallengePath}?mfa_token=${Uri.encodeComponent(mfa)}';
        }
        return AppRoutes.loginPath;
      },
    ),

    // â”€â”€ UNAUTHORIZED ROLE RESOLVER â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    GoRoute(
      path: AppRoutes.unauthorizedPath,
      name: AppRoutes.unauthorizedName,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const UnauthorizedScreen(),
      ),
    ),

    // ── TEMPORARY COMPONENT SHOWCASE ROUTE ──────────────────────────────────
    GoRoute(
      path: '/showcase',
      name: 'showcase',
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const ComponentShowcaseScreen(),
      ),
    ),

    // ── STUDENT ROLE ROOT STATEFUL SHELL ──────────────────────────────────────
    StatefulShellRoute.indexedStack(
      parentNavigatorKey: rootNavigatorKey,
      builder: (context, state, navigationShell) {
        return StudentShell(navigationShell: navigationShell);
      },
      branches: [
        StatefulShellBranch(
          navigatorKey: studentShellKey,
          routes: [
            GoRoute(
              path: AppRoutes.studentHomePath,
              name: AppRoutes.studentHomeName,
              builder: (context, state) => const StudentDashboard(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.studentTimetablePath,
              name: AppRoutes.studentTimetableName,
              builder: (context, state) => StudentTimetableScreen(
                initialDay: state.uri.queryParameters['day'],
              ),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.studentScanPath,
              name: AppRoutes.studentScanName,
              builder: (context, state) => const QRScannerScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.studentAttendanceHubPath,
              name: AppRoutes.studentAttendanceHubName,
              builder: (context, state) => const AttendanceHubScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.studentProfilePath,
              name: AppRoutes.studentProfileName,
              builder: (context, state) => const StudentProfileScreen(),
            ),
          ],
        ),
      ],
    ),

    // Sibling fullscreen routes for Student (Leave, Alerts)
    GoRoute(
      path: AppRoutes.studentLeavePath,
      name: AppRoutes.studentLeaveName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const StudentLeaveDashboardScreen(),
      ),
      routes: [
        GoRoute(
          path: 'history',
          name: AppRoutes.studentLeaveHistoryName,
          builder: (context, state) => const LeaveHistoryScreen(),
        ),
      ],
    ),
    GoRoute(
      path: AppRoutes.studentAlertsPath,
      name: AppRoutes.studentAlertsName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const NotificationNexusScreen(),
      ),
    ),

    // Sibling fullscreen route for Student (Leave Application)
    GoRoute(
      path: AppRoutes.studentLeaveApplyPath,
      name: AppRoutes.studentLeaveApplyName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const LeaveApplyScreen(),
      ),
    ),

    // Student Smart Bunk Calculator
    GoRoute(
      path: AppRoutes.studentBunkCalculatorPath,
      name: AppRoutes.studentBunkCalculatorName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const StudentBunkCalculatorScreen(),
      ),
    ),

    // Student Digital Holographic ID Card
    GoRoute(
      path: AppRoutes.studentIdCardPath,
      name: AppRoutes.studentIdCardName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const StudentIdCardScreen(),
      ),
    ),

    // Student Biometric Face Check-in Scanner
    GoRoute(
      path: AppRoutes.studentFaceCheckinPath,
      name: AppRoutes.studentFaceCheckinName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const StudentFaceCheckinScreen(),
      ),
    ),

    // Offline sync dashboard route
    GoRoute(
      path: AppRoutes.syncDashboardPath,
      name: AppRoutes.syncDashboardName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const SyncDashboardScreen(),
      ),
    ),

    // Leave Details route
    GoRoute(
      path: AppRoutes.studentLeaveDetailsPath,
      name: AppRoutes.studentLeaveDetailsName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) {
        final id = state.pathParameters['id'] ?? '';
        return buildPageWithTransition(
          context: context,
          state: state,
          child: LeaveDetailsScreen(leaveId: id),
        );
      },
    ),

    // Teacher Leave Dashboard route
    GoRoute(
      path: AppRoutes.teacherLeaveDashboardPath,
      name: AppRoutes.teacherLeaveDashboardName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const TeacherLeaveDashboardScreen(),
      ),
    ),

    // Admin Leave Analytics route
    GoRoute(
      path: AppRoutes.adminLeaveAnalyticsPath,
      name: AppRoutes.adminLeaveAnalyticsName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const AdminLeaveAnalyticsScreen(),
      ),
    ),

    // â”€â”€ TEACHER ROLE ROOT STATEFUL SHELL â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    StatefulShellRoute.indexedStack(
      parentNavigatorKey: rootNavigatorKey,
      builder: (context, state, navigationShell) {
        return TeacherShell(navigationShell: navigationShell);
      },
      branches: [
        StatefulShellBranch(
          navigatorKey: teacherShellKey,
          routes: [
            GoRoute(
              path: AppRoutes.teacherHomePath,
              name: AppRoutes.teacherHomeName,
              builder: (context, state) => const TeacherDashboard(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.teacherFeedPath,
              name: AppRoutes.teacherFeedName,
              builder: (context, state) => const LiveMonitorScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.teacherQrPath,
              name: AppRoutes.teacherQrName,
              builder: (context, state) => const QRGeneratorScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.teacherStatsPath,
              name: AppRoutes.teacherStatsName,
              builder: (context, state) => const TeacherStatsScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.teacherProfilePath,
              name: AppRoutes.teacherProfileName,
              builder: (context, state) => const ProfileScreen(),
            ),
          ],
        ),
      ],
    ),

    // ── PARENT ROLE ROOT STATEFUL SHELL ──────────────────────────────────────
    StatefulShellRoute.indexedStack(
      parentNavigatorKey: rootNavigatorKey,
      builder: (context, state, navigationShell) {
        return ParentShell(navigationShell: navigationShell);
      },
      branches: [
        StatefulShellBranch(
          navigatorKey: parentShellKey,
          routes: [
            GoRoute(
              path: AppRoutes.parentHomePath,
              name: AppRoutes.parentHomeName,
              builder: (context, state) => const ParentDashboard(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.parentLeaveStatusPath,
              name: AppRoutes.parentLeaveStatusName,
              builder: (context, state) =>
                  const ParentLeaveStatusScreen(wardEmail: null),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.parentAttendanceLogsPath,
              name: AppRoutes.parentAttendanceLogsName,
              builder: (context, state) =>
                  const ParentAttendanceLogsScreen(wardEmail: null),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.parentAlertsPath,
              name: AppRoutes.parentAlertsName,
              builder: (context, state) => const NotificationNexusScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: '/parent/profile',
              name: 'parentProfile',
              builder: (context, state) => const ProfileScreen(),
            ),
          ],
        ),
      ],
    ),

    // Sibling fullscreen routes for Teacher (Facial Training, System Health)
    GoRoute(
      path: AppRoutes.teacherTrainFacesPath,
      name: AppRoutes.teacherTrainFacesName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const TrainFacesScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.teacherSystemHealthPath,
      name: AppRoutes.teacherSystemHealthName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const SystemHealthScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.teacherAttendanceCommandPath,
      name: AppRoutes.teacherAttendanceCommandName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const AttendanceCommandCenter(),
      ),
    ),
    GoRoute(
      path: AppRoutes.teacherAtRiskRadarPath,
      name: AppRoutes.teacherAtRiskRadarName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const TeacherAtRiskRadarScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.teacherRosterOverridePath,
      name: AppRoutes.teacherRosterOverrideName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const TeacherRosterOverrideScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.teacherQrProjectorPath,
      name: AppRoutes.teacherQrProjectorName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const QRProjectorScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.teacherDisputesPath,
      name: AppRoutes.teacherDisputesName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const TeacherDisputeCorrectionScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.teacherAiCopilotPath,
      name: AppRoutes.teacherAiCopilotName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const TeacherAiCopilotScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.parentLinkWardPath,
      name: AppRoutes.parentLinkWardName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const ParentLinkWardScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.adminIntruderSentinelPath,
      name: AppRoutes.adminIntruderSentinelName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const AdminIntruderSentinelScreen(),
      ),
    ),

    // â”€â”€ ADMIN ROLE ROOT STATEFUL SHELL â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    StatefulShellRoute.indexedStack(
      parentNavigatorKey: rootNavigatorKey,
      builder: (context, state, navigationShell) {
        return AdminShell(navigationShell: navigationShell);
      },
      branches: [
        StatefulShellBranch(
          navigatorKey: adminShellKey,
          routes: [
            GoRoute(
              path: AppRoutes.adminHomePath,
              name: AppRoutes.adminHomeName,
              builder: (context, state) => const AdminDashboard(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.adminApprovalsPath,
              name: AppRoutes.adminApprovalsName,
              builder: (context, state) => const AdminUsersScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.adminSecurityPath,
              name: AppRoutes.adminSecurityName,
              builder: (context, state) => const SecurityLogsScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.adminAnalyticsPath,
              name: AppRoutes.adminAnalyticsName,
              builder: (context, state) => const AIAnalyticsScreen(),
            ),
          ],
        ),
        StatefulShellBranch(
          routes: [
            GoRoute(
              path: AppRoutes.adminProfilePath,
              name: AppRoutes.adminProfileName,
              builder: (context, state) => const ServerSettingsScreen(),
            ),
          ],
        ),
      ],
    ),

    // AI Analyst (shared across roles)
    GoRoute(
      path: AppRoutes.aiAnalystPath,
      name: AppRoutes.aiAnalystName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const AIAnalystScreen(),
      ),
    ),
    // Advanced Analytics Dashboard (v1.1 — admin/teacher)
    GoRoute(
      path: AppRoutes.analyticsDashboardPath,
      name: AppRoutes.analyticsDashboardName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const AnalyticsDashboardScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.settingsPath,
      name: AppRoutes.settingsName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const ServerSettingsScreen(),
      ),
    ),
    GoRoute(
      path: AppRoutes.alertsNexusPath,
      name: AppRoutes.alertsNexusName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const NotificationNexusScreen(),
      ),
    ),

    // Management Command Center (hod / principal / management roles).
    // Guarded by RouteGuards so only elevated roles + admin can reach it.
    GoRoute(
      path: AppRoutes.managementDashboardPath,
      name: AppRoutes.managementDashboardName,
      parentNavigatorKey: rootNavigatorKey,
      pageBuilder: (context, state) => buildPageWithTransition(
        context: context,
        state: state,
        child: const ManagementDashboardScreen(),
      ),
    ),
  ],
);

// ============================================================================
// Shell scaffolds use bottom navigation on phones and a rail in wide windows.
// ============================================================================

const double _wideNavigationBreakpoint = 840;

Widget _buildRoleShell({
  required StatefulNavigationShell navigationShell,
  required String role,
  required List<SmartSalomonNavItemData> items,
}) {
  return LayoutBuilder(
    builder: (context, constraints) {
      final isWide = constraints.maxWidth >= _wideNavigationBreakpoint;
      final isDark = Theme.of(context).brightness == Brightness.dark;
      final selectedColor = isDark
          ? AppColors.primaryLight
          : AppColors.primaryDark;
      final unselectedColor = isDark
          ? AppColors.textMutedDark
          : AppColors.textMuted;
      final dividerColor = isDark
          ? const Color(0xFF1E2848)
          : const Color(0xFFE5E7F0);
      final content = TabTransitionWrapper(
        index: navigationShell.currentIndex,
        child: navigationShell,
      );

      return Scaffold(
        extendBody: !isWide,
        backgroundColor: Colors.transparent,
        body: FloatingChatbotOverlay(
          child: isWide
              ? Row(
                  children: [
                    SafeArea(
                      child: NavigationRail(
                        selectedIndex: navigationShell.currentIndex,
                        onDestinationSelected: navigationShell.goBranch,
                        labelType: NavigationRailLabelType.selected,
                        groupAlignment: -1,
                        backgroundColor: isDark
                            ? AppColors.bgDeep
                            : AppColors.bgLight,
                        unselectedIconTheme: IconThemeData(
                          color: unselectedColor,
                        ),
                        selectedIconTheme: IconThemeData(color: selectedColor),
                        selectedLabelTextStyle: TextStyle(
                          color: selectedColor,
                          fontWeight: FontWeight.w600,
                        ),
                        unselectedLabelTextStyle: TextStyle(
                          color: unselectedColor,
                        ),
                        destinations: [
                          for (final item in items)
                            NavigationRailDestination(
                              icon: Tooltip(
                                message: item.title,
                                child: Icon(item.icon),
                              ),
                              selectedIcon: Tooltip(
                                message: item.title,
                                child: Icon(item.activeIcon ?? item.icon),
                              ),
                              label: Text(item.title),
                            ),
                        ],
                      ),
                    ),
                    VerticalDivider(
                      width: 1,
                      thickness: 1,
                      color: dividerColor,
                    ),
                    Expanded(child: content),
                  ],
                )
              : content,
        ),
        bottomNavigationBar: isWide
            ? null
            : SmartSalomonBottomBar(
                currentIndex: navigationShell.currentIndex,
                onTap: navigationShell.goBranch,
                role: role,
                items: items,
              ),
      );
    },
  );
}

/// Student Shell
class StudentShell extends StatelessWidget {
  final StatefulNavigationShell navigationShell;

  const StudentShell({super.key, required this.navigationShell});

  @override
  Widget build(BuildContext context) {
    return _buildRoleShell(
      navigationShell: navigationShell,
      role: 'student',
      items: const [
        SmartSalomonNavItemData(
          icon: Icons.home_outlined,
          activeIcon: Icons.home_rounded,
          animateIcon: AnimateIcons.home,
          title: 'Home',
          route: AppRoutes.studentHomePath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.calendar_view_week_rounded,
          activeIcon: Icons.calendar_view_week_rounded,
          animateIcon: AnimateIcons.calendar,
          title: 'Schedule',
          route: AppRoutes.studentTimetablePath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.qr_code_scanner_rounded,
          activeIcon: Icons.qr_code_scanner_rounded,
          animateIcon: AnimateIcons.qrCode,
          title: 'Scan',
          route: AppRoutes.studentScanPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.analytics_outlined,
          activeIcon: Icons.analytics_rounded,
          animateIcon: AnimateIcons.document,
          title: 'Reports',
          route: AppRoutes.studentAttendanceHubPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.person_outline_rounded,
          activeIcon: Icons.person_rounded,
          title: 'Profile',
          route: AppRoutes.studentProfilePath,
        ),
      ],
    );
  }
}

/// Teacher Shell
class TeacherShell extends StatelessWidget {
  final StatefulNavigationShell navigationShell;

  const TeacherShell({super.key, required this.navigationShell});

  @override
  Widget build(BuildContext context) {
    return _buildRoleShell(
      navigationShell: navigationShell,
      role: 'teacher',
      items: const [
        SmartSalomonNavItemData(
          icon: Icons.home_outlined,
          activeIcon: Icons.home_rounded,
          animateIcon: AnimateIcons.home,
          title: 'Home',
          route: AppRoutes.teacherHomePath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.school_outlined,
          activeIcon: Icons.school_rounded,
          animateIcon: AnimateIcons.list,
          title: 'Classes',
          route: AppRoutes.teacherFeedPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.qr_code_rounded,
          activeIcon: Icons.qr_code_rounded,
          animateIcon: AnimateIcons.checkmarkOk,
          title: 'Attendance',
          route: AppRoutes.teacherQrPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.analytics_outlined,
          activeIcon: Icons.analytics_rounded,
          animateIcon: AnimateIcons.document,
          title: 'Reports',
          route: AppRoutes.teacherStatsPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.person_outline_rounded,
          activeIcon: Icons.person_rounded,
          title: 'Profile',
          route: AppRoutes.teacherProfilePath,
        ),
      ],
    );
  }
}

/// Parent Shell
class ParentShell extends StatelessWidget {
  final StatefulNavigationShell navigationShell;

  const ParentShell({super.key, required this.navigationShell});

  @override
  Widget build(BuildContext context) {
    return _buildRoleShell(
      navigationShell: navigationShell,
      role: 'parent',
      items: const [
        SmartSalomonNavItemData(
          icon: Icons.home_outlined,
          activeIcon: Icons.home_rounded,
          animateIcon: AnimateIcons.home,
          title: 'Home',
          route: AppRoutes.parentHomePath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.event_busy_outlined,
          activeIcon: Icons.event_busy_rounded,
          animateIcon: AnimateIcons.smile,
          title: 'Ward',
          route: AppRoutes.parentLeaveStatusPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.analytics_outlined,
          activeIcon: Icons.analytics_rounded,
          animateIcon: AnimateIcons.document,
          title: 'Reports',
          route: AppRoutes.parentAttendanceLogsPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.notifications_none_rounded,
          activeIcon: Icons.notifications_rounded,
          animateIcon: AnimateIcons.bell,
          title: 'Alerts',
          route: AppRoutes.parentAlertsPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.person_outline_rounded,
          activeIcon: Icons.person_rounded,
          title: 'Profile',
          route: '/parent/profile',
        ),
      ],
    );
  }
}

/// Admin Shell
class AdminShell extends StatelessWidget {
  final StatefulNavigationShell navigationShell;

  const AdminShell({super.key, required this.navigationShell});

  @override
  Widget build(BuildContext context) {
    return _buildRoleShell(
      navigationShell: navigationShell,
      role: 'admin',
      items: const [
        SmartSalomonNavItemData(
          icon: Icons.home_outlined,
          activeIcon: Icons.home_rounded,
          animateIcon: AnimateIcons.home,
          title: 'Home',
          route: AppRoutes.adminHomePath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.people_alt_outlined,
          activeIcon: Icons.people_alt_rounded,
          animateIcon: AnimateIcons.list,
          title: 'Users',
          route: AppRoutes.adminApprovalsPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.security_outlined,
          activeIcon: Icons.security_rounded,
          animateIcon: AnimateIcons.activity,
          title: 'Monitor',
          route: AppRoutes.adminSecurityPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.analytics_outlined,
          activeIcon: Icons.analytics_rounded,
          animateIcon: AnimateIcons.document,
          title: 'Reports',
          route: AppRoutes.adminAnalyticsPath,
        ),
        SmartSalomonNavItemData(
          icon: Icons.settings_applications_outlined,
          activeIcon: Icons.settings_applications_rounded,
          animateIcon: AnimateIcons.settings,
          title: 'Settings',
          route: AppRoutes.adminProfilePath,
        ),
      ],
    );
  }
}

/// Unauthorized Access Denial screen
class UnauthorizedScreen extends StatelessWidget {
  const UnauthorizedScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.bgDeep,
      body: Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: AppSpacing.xl),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              const Icon(
                Icons.gpp_bad_outlined,
                color: AppColors.errorLight,
                size: 80,
              ),
              const SizedBox(height: 24),
              Text(
                'Access Denied',
                style: AppText.display(color: Colors.white),
              ),
              const SizedBox(height: 12),
              Text(
                'You do not have the required permissions to view this screen.',
                textAlign: TextAlign.center,
                style: AppText.body(),
              ),
              const SizedBox(height: 36),
              ElevatedButton.icon(
                onPressed: () {
                  final session = context.read<SessionManager>();
                  if (session.isLoggedIn) {
                    final role = session.userRole;
                    switch (role) {
                      case UserRole.superAdmin:
                      case UserRole.admin:
                        context.go(AppRoutes.adminHomePath);
                        break;
                      case UserRole.teacher:
                        context.go(AppRoutes.teacherHomePath);
                        break;
                      case UserRole.student:
                        context.go(AppRoutes.studentHomePath);
                        break;
                      case UserRole.parent:
                        context.go(AppRoutes.parentHomePath);
                        break;
                      case UserRole.hod:
                      case UserRole.principal:
                      case UserRole.management:
                        context.go(AppRoutes.managementDashboardPath);
                        break;
                      default:
                        context.go(AppRoutes.loginPath);
                    }
                  } else {
                    context.go(AppRoutes.loginPath);
                  }
                },
                icon: const Icon(Icons.arrow_back, color: Colors.black),
                label: Text('BACK TO DASHBOARD', style: AppText.button()),
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.gold,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 24,
                    vertical: 14,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.md),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
