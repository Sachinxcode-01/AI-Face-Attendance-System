/// Typed route paths aligned with portal/src/app/.
abstract final class AppRoutes {
  // Entry flow
  static const String splash = '/splash';
  static const String onboarding = '/onboarding';
  static const String setup = '/setup';

  // Primary workspace shell tabs (StatefulShellRoute)
  static const String home = '/home';
  static const String attendance = '/attendance';
  static const String insights = '/insights';
  static const String alerts = '/alerts';
  static const String profile = '/profile';

  // Complete Auth surface (full parity with portal/src/app/auth/*)
  static const String login = '/auth/login';
  static const String register = '/auth/register';
  static const String verify = '/auth/verify';
  static const String forgotPassword = '/auth/forgot-password';
  static const String resetPassword = '/auth/reset-password';
  static const String mfa = '/auth/mfa';
  static const String acceptInvitation = '/auth/accept-invitation';
  static const String pendingAccess = '/auth/pending-access';
  static const String selectWorkspace = '/auth/select-workspace';
  static const String oauthCallback = '/auth/oauth/callback';

  // Secondary feature routes
  static const String timetable = '/timetable';
}
