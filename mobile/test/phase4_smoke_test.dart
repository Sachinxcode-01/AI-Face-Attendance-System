import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/sync/offline_checkin_queue.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/timetable/ui/timetable_screen.dart';

void main() {
  test('OfflineCheckInQueue enqueues, ignores blanks, and clears cleanly', () {
    final queue = OfflineCheckInQueue();
    queue.enqueue('   ');
    expect(queue.count, 0);

    queue.enqueue('SF-2026-QR01');
    queue.enqueue('SF-2026-QR02');
    expect(queue.count, 2);
    expect(queue.pending.first.token, 'SF-2026-QR01');

    queue.clear();
    expect(queue.count, 0);
  });

  testWidgets(
    'TimetableScreen renders cleanly at 375px with reduced motion enabled',
    (tester) async {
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
          ],
          child: MediaQuery(
            data: const MediaQueryData(
              size: Size(375, 812),
              disableAnimations: true,
            ),
            child: MaterialApp(
              theme: AppTheme.dark,
              builder: (context, child) =>
                  FTheme(data: AppTheme.foruiDark, child: child!),
              home: const TimetableScreen(),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 200));

      expect(find.text('Timetable'), findsOneWidget);
      await tester.tap(find.text('Mon'));
      await tester.pump();
      expect(find.text('Operating Systems'), findsOneWidget);

      await tester.tap(find.text('Tue'));
      await tester.pump();
      expect(find.text('Database Systems'), findsOneWidget);
    },
  );
}
