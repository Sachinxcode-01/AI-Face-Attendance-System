import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/app.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';

Widget _buildTestApp(SessionController session) {
  final tokens = TokenStorage();
  final api = ApiClient(tokenStorage: tokens);
  return MultiProvider(
    providers: [
      Provider<TokenStorage>.value(value: tokens),
      Provider<ApiClient>.value(value: api),
      ChangeNotifierProvider<ThemeController>(create: (_) => ThemeController()),
      ChangeNotifierProvider<SessionController>.value(value: session),
    ],
    child: const SmartFaceApp(),
  );
}

Future<void> _pumpFrames(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 200));
  await tester.pump(const Duration(milliseconds: 300));
}

void main() {
  test('AuthPayload parses backend formatAuthResponse shape cleanly', () {
    final payload = AuthPayload.fromJson({
      'access_token': 'jwt-123',
      'refresh_token': 'ref-456',
      'role': 'teacher',
      'name': 'Dr. Meera Nair',
      'requires_workspace_selection': false,
      'workspaces': [
        {
          'id': 'ws-1',
          'name': 'Block A',
          'role': 'teacher',
          'institution': {'name': 'SmartFace U'},
        },
      ],
      'data': {
        'user': {
          'id': 'u-1',
          'email': 'meera@smartface.edu',
          'name': 'Dr. Meera Nair',
          'role': 'teacher',
          'biometric_registered': true,
        },
      },
    });

    expect(payload.accessToken, 'jwt-123');
    expect(payload.user.role, UserRole.teacher);
    expect(payload.user.initials, 'DN');
    expect(payload.workspaces.single.institutionName, 'SmartFace U');
  });

  testWidgets('Auth guard opens Login, Demo mode switches Student -> Teacher -> Parent', (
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

    await tester.pumpWidget(_buildTestApp(session));
    await _pumpFrames(tester);

    expect(find.text('Welcome back'), findsOneWidget);

    // Enter Student demo mode
    final studentChip = find.text('Student');
    await tester.ensureVisible(studentChip);
    await tester.pump();
    await tester.tap(studentChip);
    await _pumpFrames(tester);
    expect(find.text('Overall Attendance'), findsOneWidget);
    expect(find.text('Safe Bunks (75% min)'), findsOneWidget);

    // Switch to Teacher
    final teacherChip = find.text('Teacher');
    await tester.ensureVisible(teacherChip);
    await tester.pump();
    await tester.tap(teacherChip);
    await _pumpFrames(tester);
    expect(find.text('Faculty Console'), findsOneWidget);

    // Switch to Parent
    final parentChip = find.text('Parent');
    await tester.ensureVisible(parentChip);
    await tester.pump();
    await tester.tap(parentChip);
    await _pumpFrames(tester);
    expect(find.text('Aarav Sharma'), findsOneWidget);
    expect(find.text('LINKED'), findsOneWidget);
  });
}
