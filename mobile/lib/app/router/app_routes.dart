/// Typed route paths aligned with portal/src/app/.
abstract final class AppRoutes {
  // Primary workspace shell tabs (StatefulShellRoute)
  static const String home = '/home';
  static const String attendance = '/attendance';
  static const String insights = '/insights';
  static const String alerts = '/alerts';
  static const String profile = '/profile';

  // Auth surface
  static const String login = '/auth/login';
  static const String register = '/auth/register';
  static const String verify = '/auth/verify';
  static const String selectWorkspace = '/auth/select-workspace';

  // Secondary feature routes
  static const String timetable = '/timetable';
}
