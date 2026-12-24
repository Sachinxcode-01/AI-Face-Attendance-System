import 'dart:async';

import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_router.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

/// Root SmartFace AI application binding Material 3 + Forui FTheme + auth-guarded
/// GoRouter + deep-link OAuth SSO handoff listener (`smartface://auth/*`).
class SmartFaceApp extends StatefulWidget {
  const SmartFaceApp({super.key});

  @override
  State<SmartFaceApp> createState() => _SmartFaceAppState();
}

class _SmartFaceAppState extends State<SmartFaceApp> {
  GoRouter? _router;
  StreamSubscription<Uri>? _linkSub;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_router == null) {
      _router = createAppRouter(
        context.read<SessionController>(),
        onboarding: context.read<OnboardingController>(),
      );
      _listenDeepLinks();
    }
  }

  void _listenDeepLinks() {
    if (kIsWeb) return;
    try {
      final appLinks = AppLinks();
      appLinks.getInitialLink().then((uri) {
        if (uri != null && mounted) _handleDeepLink(uri);
      }).catchError((_) {});
      _linkSub = appLinks.uriLinkStream.listen(
        (uri) {
          if (mounted) _handleDeepLink(uri);
        },
        onError: (_) {},
      );
    } catch (_) {
      // Platform channel unavailable (e.g., widget tests).
    }
  }

  void _handleDeepLink(Uri uri) {
    if (uri.scheme.toLowerCase() != 'smartface' ||
        uri.host.toLowerCase() != 'auth') {
      return;
    }

    final router = _router;
    final session = context.read<SessionController>();
    final frag = uri.fragment.isNotEmpty
        ? Uri.splitQueryString(uri.fragment)
        : const <String, String>{};

    switch (uri.path) {
      case '/oauth/callback':
        final qp = <String, String>{
          ...uri.queryParameters,
          if (frag['handoff'] != null) 'handoff': frag['handoff']!,
        };
        router?.go(
          Uri(path: AppRoutes.oauthCallback, queryParameters: qp).toString(),
        );
      case '/mfa':
        final token = frag['token'] ?? uri.queryParameters['token'] ?? '';
        if (token.isNotEmpty) {
          session.applyMfaRedirectToken(token);
        }
      case '/link-account':
        session.setNotice(
          'This SSO email matches an existing account. Sign in with your password or OTP to link it.',
        );
        router?.go(AppRoutes.login);
    }
  }

  @override
  void dispose() {
    _linkSub?.cancel();
    _router?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final themeCtrl = context.watch<ThemeController>();
    final fTheme = themeCtrl.isDark ? AppTheme.foruiDark : AppTheme.foruiLight;

    return MaterialApp.router(
      title: 'SmartFace AI',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: themeCtrl.mode,
      routerConfig: _router!,
      builder: (context, child) => FTheme(
        data: fTheme,
        child: FToaster(child: child ?? const SizedBox.shrink()),
      ),
    );
  }
}
