import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/app.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

Future<void> _pumpFrames(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 250));
  await tester.pump(const Duration(milliseconds: 350));
}

void main() {
  testWidgets(
    'Phase 3 Admin, Management, and Insights/Nexa AI render at 375px cleanly',
    (tester) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final tokens = TokenStorage();
      final api = ApiClient(tokenStorage: tokens);
      final session = SessionController(
        authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
      )..enterDemoMode(workspace: RoleWorkspace.admin);

      await tester.pumpWidget(
        MultiProvider(
          providers: [
            Provider<TokenStorage>.value(value: tokens),
            Provider<ApiClient>.value(value: api),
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
      await _pumpFrames(tester);

      // Admin Command visible
      expect(find.text('Admin Command'), findsOneWidget);
      expect(find.text('SYSTEM OK'), findsOneWidget);

      // Switch to Management Executive Suite
      session.switchDemoWorkspace(RoleWorkspace.management);
      await _pumpFrames(tester);
      expect(find.text('Campus Health Score'), findsOneWidget);
      expect(find.text('EXECUTIVE'), findsOneWidget);

      // Open Insights & Nexa AI tab
      await tester.tap(find.text('Insights'));
      await _pumpFrames(tester);
      expect(find.text('6-Month Attendance Trend'), findsOneWidget);
      expect(find.text('Ask Nexa AI'), findsOneWidget);
    },
  );
}
