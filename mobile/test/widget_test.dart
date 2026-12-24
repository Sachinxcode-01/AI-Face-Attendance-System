import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/app.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

void main() {
  testWidgets('SmartFaceApp renders login screen', (WidgetTester tester) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final tokens = TokenStorage();
    final api = ApiClient(tokenStorage: tokens);
    final authRepo = AuthRepository(apiClient: api, tokenStorage: tokens);
    final session = SessionController(authRepository: authRepo);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<TokenStorage>.value(value: tokens),
          Provider<ApiClient>.value(value: api),
          Provider<AuthRepository>.value(value: authRepo),
          ChangeNotifierProvider<ThemeController>(
            create: (_) => ThemeController(),
          ),
          ChangeNotifierProvider<SessionController>.value(value: session),
          ChangeNotifierProvider<OnboardingController>(
            create: (_) => OnboardingController(
              initialOnboardingComplete: true,
              initialCompletedSetups: RoleWorkspace.values.toSet(),
            ),
          ),
        ],
        child: const SmartFaceApp(),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 200));
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.byType(SmartFaceApp), findsOneWidget);
    expect(find.text('Welcome back to SmartFace'), findsOneWidget);
  });
}
