import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/auth/ui/oauth_callback_screen.dart';

class _MemTokenStorage extends TokenStorage {
  final Map<String, String> _data = {};

  @override
  Future<String?> readAccessToken() async => _data['access'];
  @override
  Future<String?> readRefreshToken() async => _data['refresh'];
  @override
  Future<String?> readWorkspaceId() async => _data['ws'];
  @override
  Future<String?> readRememberedEmail() async => _data['email'];
  @override
  Future<bool> readRememberWorkspacePref() async => _data['ws_pref'] == '1';

  @override
  Future<void> saveTokens({
    required String accessToken,
    String? refreshToken,
    String? workspaceId,
  }) async {
    _data['access'] = accessToken;
    if (refreshToken != null) _data['refresh'] = refreshToken;
    if (workspaceId != null) _data['ws'] = workspaceId;
  }

  @override
  Future<void> saveRememberedEmail(String? email) async {
    if (email == null || email.isEmpty) {
      _data.remove('email');
    } else {
      _data['email'] = email;
    }
  }
}

void main() {
  test('AuthConfig parses Turnstile and provider readiness flags', () {
    final cfg = AuthConfig.fromJson({
      'turnstile': {'enabled': true, 'sitekey': '0x4AAA-TEST'},
      'providers': {'google': false, 'github': true, 'linkedin': false},
    });
    expect(cfg.turnstileEnabled, isTrue);
    expect(cfg.turnstileSitekey, '0x4AAA-TEST');
    expect(cfg.isProviderEnabled(OAuthProvider.google), isFalse);
    expect(cfg.isProviderEnabled(OAuthProvider.github), isTrue);
    expect(cfg.isProviderEnabled(OAuthProvider.linkedin), isFalse);
  });

  test('AuthRepository sends Turnstile token and builds mobile OAuth URLs', () async {
    late http.Request lastReq;
    final tokens = _MemTokenStorage();
    final api = ApiClient(
      tokenStorage: tokens,
      baseUrl: 'https://api.smartface.test',
      httpClient: MockClient((req) async {
        lastReq = req;
        return http.Response(
          jsonEncode({
            'access_token': 'jwt-abc',
            'refresh_token': 'ref-xyz',
            'role': 'student',
            'name': 'Aarav',
            'email': 'aarav@uni.edu',
          }),
          200,
        );
      }),
    );
    final repo = AuthRepository(apiClient: api, tokenStorage: tokens);

    // Password login includes cf-turnstile-response
    await repo.login(
      email: 'aarav@uni.edu',
      password: 'Password123!',
      turnstileToken: 'cf-token-live',
    );
    expect(lastReq.url.path, '/api/v1/auth/mobile/login-password');
    final body = jsonDecode(lastReq.body) as Map<String, dynamic>;
    expect(body['cf-turnstile-response'], 'cf-token-live');

    // Mobile OAuth URL appends ?client=mobile
    final googleUri = repo.buildOAuthUri(
      OAuthProvider.google,
      mobileClient: true,
    );
    expect(googleUri.toString(), 'https://api.smartface.test/api/v1/auth/google?client=mobile');

    // Web OAuth URL appends ?redirect_origin=...
    final webGhUri = repo.buildOAuthUri(
      OAuthProvider.github,
      redirectOrigin: 'https://portal.smartface.test',
    );
    expect(
      webGhUri.queryParameters['redirect_origin'],
      'https://portal.smartface.test',
    );

    // OAuth handoff exchange hits /api/v1/auth/oauth/exchange and stores tokens
    await repo.exchangeOAuthHandoff('handoff-123');
    expect(lastReq.url.path, '/api/v1/auth/oauth/exchange');
    expect(jsonDecode(lastReq.body)['handoff_token'], 'handoff-123');
    expect(await tokens.readAccessToken(), 'jwt-abc');
  });

  testWidgets('OAuthCallbackScreen shows clear error on cancelled SSO', (
    tester,
  ) async {
    final tokens = _MemTokenStorage();
    final api = ApiClient(tokenStorage: tokens);
    final session = SessionController(
      authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
    );

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          ChangeNotifierProvider<ThemeController>(create: (_) => ThemeController()),
          ChangeNotifierProvider<SessionController>.value(value: session),
        ],
        child: MaterialApp(
          theme: AppTheme.dark,
          home: const OAuthCallbackScreen(
            provider: 'google',
            errorCode: 'oauth_cancelled',
          ),
        ),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 200));

    expect(find.text('Sign-in interrupted'), findsOneWidget);
    expect(find.text('Google sign-in was cancelled.'), findsOneWidget);
    expect(find.text('Back to Sign In'), findsOneWidget);
  });
}
