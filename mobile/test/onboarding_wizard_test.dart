import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/app.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/attendance/ui/attendance_scan_screen.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';
import 'package:smartface_attendance/core/sync/offline_checkin_queue.dart';

class _FakeTokenStorage extends TokenStorage {
  @override
  Future<String?> readAccessToken() async => 'test-jwt';

  @override
  Future<String?> readWorkspaceId() async => null;
}

Widget _buildFreshApp({
  required SessionController session,
  required OnboardingController onboarding,
}) {
  final tokens = TokenStorage();
  final api = ApiClient(tokenStorage: tokens);
  return MultiProvider(
    providers: [
      Provider<TokenStorage>.value(value: tokens),
      Provider<ApiClient>.value(value: api),
      ChangeNotifierProvider<ThemeController>(create: (_) => ThemeController()),
      ChangeNotifierProvider<SessionController>.value(value: session),
      ChangeNotifierProvider<OnboardingController>.value(value: onboarding),
    ],
    child: MediaQuery(
      data: const MediaQueryData(
        size: Size(375, 812),
        disableAnimations: true,
      ),
      child: const SmartFaceApp(),
    ),
  );
}

Future<void> _pumpSettle(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 350));
  await tester.pump(const Duration(milliseconds: 350));
}

void main() {
  test('OnboardingController tracks completion and per-role setup state', () async {
    final ctrl = OnboardingController();
    expect(ctrl.hasCompletedOnboarding, isFalse);
    expect(ctrl.hasCompletedSetup(RoleWorkspace.student), isFalse);

    await ctrl.completeOnboarding(preferredRole: RoleWorkspace.teacher);
    expect(ctrl.hasCompletedOnboarding, isTrue);
    expect(ctrl.preferredRole, RoleWorkspace.teacher);

    await ctrl.completeRoleSetup(RoleWorkspace.teacher, {
      'department': 'CSE',
      'qr_interval': '15s',
    });
    expect(ctrl.hasCompletedSetup(RoleWorkspace.teacher), isTrue);
    expect(ctrl.hasCompletedSetup(RoleWorkspace.student), isFalse);
    expect(ctrl.preferencesFor(RoleWorkspace.teacher)['qr_interval'], '15s');

    await ctrl.resetRoleSetup(RoleWorkspace.teacher);
    expect(ctrl.hasCompletedSetup(RoleWorkspace.teacher), isFalse);
  });

  testWidgets('Fresh launch shows Splash -> Onboarding with role preview', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final tokens = TokenStorage();
    final api = ApiClient(tokenStorage: tokens);
    final session = SessionController(
      authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
    );
    final onboarding = OnboardingController();

    await tester.pumpWidget(
      _buildFreshApp(session: session, onboarding: onboarding),
    );
    await tester.pump();
    // Splash screen visible initially
    expect(find.text('SmartFace AI'), findsOneWidget);
    expect(find.text('Securing campus workspace…'), findsOneWidget);

    // Wait for reduced-motion splash timer (250ms) to transition to Onboarding
    await _pumpSettle(tester);
    expect(find.text('Attendance in\nunder a second'), findsOneWidget);
    expect(find.text('01 / 03'), findsOneWidget);

    // Advance to Role Picker slide
    await tester.tap(find.text('Continue'));
    await _pumpSettle(tester);
    expect(find.text('Tailored to\nyour campus role'), findsOneWidget);

    // Pick Teacher role and verify OpenUI preview card updates
    await tester.tap(find.text('Teacher'));
    await _pumpSettle(tester);
    expect(find.text('FACULTY CONSOLE'), findsOneWidget);
    expect(onboarding.preferredRole, RoleWorkspace.teacher);

    // Back returns to slide 1
    await tester.tap(find.text('Back'));
    await _pumpSettle(tester);
    expect(find.text('01 / 03'), findsOneWidget);

    // Skip lands on login
    await tester.tap(find.text('Skip'));
    await _pumpSettle(tester);
    expect(onboarding.hasCompletedOnboarding, isTrue);
  });

  testWidgets('Student 3-step Role Setup Wizard completes and routes Home', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final tokens = TokenStorage();
    final api = ApiClient(tokenStorage: tokens);
    final session = SessionController(
      authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
    );
    final onboarding = OnboardingController(initialOnboardingComplete: true);

    await tester.pumpWidget(
      _buildFreshApp(session: session, onboarding: onboarding),
    );
    await _pumpSettle(tester);

    // Enter Student demo mode -> automatically redirected to /setup
    session.enterDemoMode(workspace: RoleWorkspace.student);
    await _pumpSettle(tester);

    expect(find.text('Step 1 of 3'), findsOneWidget);
    expect(find.text('Academic Profile'), findsOneWidget);

    await tester.tap(find.text('Continue'));
    await _pumpSettle(tester);
    expect(find.text('Step 2 of 3'), findsOneWidget);
    expect(find.text('Attendance Goals'), findsOneWidget);

    await tester.tap(find.text('80%'));
    await _pumpSettle(tester);

    await tester.tap(find.text('Continue'));
    await _pumpSettle(tester);
    expect(find.text('Step 3 of 3'), findsOneWidget);
    expect(find.text('Alerts & Readiness'), findsOneWidget);

    await tester.tap(find.text('Finish Setup'));
    await _pumpSettle(tester);

    expect(onboarding.hasCompletedSetup(RoleWorkspace.student), isTrue);
    expect(
      onboarding.preferencesFor(RoleWorkspace.student)['min_attendance'],
      '80%',
    );
    expect(find.text('Overall Attendance'), findsOneWidget);
  });

  test('ApiClient.patch sends HTTP PATCH with JSON payload', () async {
    late http.Request captured;
    final client = ApiClient(
      tokenStorage: _FakeTokenStorage(),
      baseUrl: 'https://example.test',
      httpClient: MockClient((req) async {
        captured = req;
        return http.Response('{"ok":true}', 200);
      }),
    );

    final res = await client.patch(
      '/api/v1/leave/action',
      body: {'leave_id': 'abc', 'status': 'Approved'},
    );
    expect(captured.method, 'PATCH');
    expect(captured.url.path, '/api/v1/leave/action');
    expect(captured.body, '{"leave_id":"abc","status":"Approved"}');
    expect(captured.headers['Authorization'], 'Bearer test-jwt');
    expect(res.toString(), contains('Ok'));
  });

  testWidgets('AttendanceScanScreen renders face guide and runs demo check-in', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final tokens = TokenStorage();
    final api = ApiClient(tokenStorage: tokens);
    final session = SessionController(
      authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
    )..enterDemoMode(workspace: RoleWorkspace.student);

    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<ApiClient>.value(value: api),
          ChangeNotifierProvider<SessionController>.value(value: session),
          ChangeNotifierProvider<OfflineCheckInQueue>(
            create: (_) => OfflineCheckInQueue(),
          ),
        ],
        child: MaterialApp(
          theme: AppTheme.dark,
          builder: (context, child) =>
              FTheme(data: AppTheme.foruiDark, child: child!),
          home: const AttendanceScanScreen(),
        ),
      ),
    );
    await _pumpSettle(tester);

    expect(find.text('Face Check-In'), findsOneWidget);
    expect(find.text('Recent Activity'), findsOneWidget);
    await tester.tap(find.text('Face Check-In'));
    await tester.pump(const Duration(milliseconds: 650));
    expect(
      find.text('Face verified (liveness passed). Attendance marked.'),
      findsOneWidget,
    );
  });
}
