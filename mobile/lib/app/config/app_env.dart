/// Compile-time environment config. Pass values via `--dart-define`.
/// Never embed secrets or private keys here.
abstract final class AppEnv {
  static const String name = String.fromEnvironment(
    'ENV',
    defaultValue: 'production',
  );

  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://ai-face-attendance-system-cqcb.onrender.com',
  );

  static const String wsBaseUrl = String.fromEnvironment(
    'WS_BASE_URL',
    defaultValue: 'wss://ai-face-attendance-system-cqcb.onrender.com',
  );

  /// Public Cloudflare Turnstile site key (safe on client; secret stays server-side).
  /// Leave empty here so mobile defers to `GET /api/v1/auth/config` from the server
  /// (or override explicitly with `--dart-define=TURNSTILE_SITEKEY=...`).
  static const String turnstileSitekey = String.fromEnvironment(
    'TURNSTILE_SITEKEY',
    defaultValue: '',
  );

  /// Approved HTTPS origin matching backend `TURNSTILE_HOSTNAMES` for WebView rendering.
  static const String turnstileBaseUrl = String.fromEnvironment(
    'TURNSTILE_BASE_URL',
    defaultValue: 'https://ai-face-attendance-system-portal.vercel.app',
  );

  static bool get isProduction => name == 'production';
}
