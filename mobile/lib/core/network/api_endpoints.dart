/// Versioned API endpoint constants matching backend/api/src/api/v1/index.js.
abstract final class ApiEndpoints {
  static const String v1 = '/api/v1';

  // Health
  static const String health = '$v1/health';

  // Role-based v1 surfaces
  static const String auth = '$v1/auth';
  static const String student = '$v1/student';
  static const String teacher = '$v1/teacher';
  static const String admin = '$v1/admin';
  static const String parent = '$v1/parent';
  static const String superAdmin = '$v1/super-admin';

  // Shared domain mounts
  static const String attendance = '$v1/attendance';
  static const String accuracy = '$v1/accuracy';
  static const String sessions = '$v1/sessions';
  static const String leave = '$v1/leave';
  static const String analytics = '$v1/analytics';
  static const String notifications = '$v1/notifications';
  static const String academic = '$v1/academic';
  static const String reports = '$v1/reports';
  static const String security = '$v1/security';
  static const String telemetry = '$v1/telemetry';
  static const String management = '$v1/management';
  static const String colleges = '$v1/colleges';
}
