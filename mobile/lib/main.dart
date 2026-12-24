import 'package:flutter/foundation.dart'
    show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_displaymode/flutter_displaymode.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/app.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/sync/offline_checkin_queue.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Edge-to-edge transparent system chrome for modern full-bleed layout.
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      systemNavigationBarColor: Colors.transparent,
    ),
  );

  // Unlock native 90Hz/120Hz+ refresh rate on Android.
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    try {
      await FlutterDisplayMode.setHighRefreshRate();
    } catch (e) {
      debugPrint('[DisplayMode] High refresh rate unavailable: $e');
    }
  }

  final tokenStorage = TokenStorage();
  final apiClient = ApiClient(tokenStorage: tokenStorage);
  final authRepo = AuthRepository(
    apiClient: apiClient,
    tokenStorage: tokenStorage,
  );
  final sessionController = SessionController(authRepository: authRepo);
  await sessionController.restoreSession();

  final onboardingController = OnboardingController(
    storage: const FlutterSecureStorage(),
  );
  await onboardingController.restore();

  final checkInQueue = OfflineCheckInQueue(
    storage: const FlutterSecureStorage(),
  );
  await checkInQueue.restore();

  runApp(
    MultiProvider(
      providers: [
        Provider<TokenStorage>.value(value: tokenStorage),
        Provider<ApiClient>.value(value: apiClient),
        Provider<AuthRepository>.value(value: authRepo),
        ChangeNotifierProvider<ThemeController>(
          create: (_) => ThemeController(),
        ),
        ChangeNotifierProvider<SessionController>.value(
          value: sessionController,
        ),
        ChangeNotifierProvider<OnboardingController>.value(
          value: onboardingController,
        ),
        ChangeNotifierProvider<OfflineCheckInQueue>.value(value: checkInQueue),
      ],
      child: const SmartFaceApp(),
    ),
  );
}
