/// Compile-time environment config. Pass values via `--dart-define`.
/// Never embed secrets or private keys here.
abstract final class AppEnv {
  static const String name = String.fromEnvironment(
    'ENV',
    defaultValue: 'development',
  );

  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://localhost:8000',
  );

  static const String wsBaseUrl = String.fromEnvironment(
    'WS_BASE_URL',
    defaultValue: 'ws://localhost:8000',
  );

  static bool get isProduction => name == 'production';
}
