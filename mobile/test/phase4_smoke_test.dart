import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/core/sync/offline_checkin_queue.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/timetable/ui/timetable_screen.dart';

class _FakeApiClient extends ApiClient {
  _FakeApiClient(this.handler) : super(tokenStorage: TokenStorage());

  final Future<Result<Map<String, dynamic>>> Function(
    String path,
    Map<String, dynamic>? body,
  )
  handler;

  @override
  Future<Result<Map<String, dynamic>>> post(
    String path, {
    Map<String, dynamic>? body,
    String? bearerOverride,
  }) => handler(path, body);
}

void main() {
  test('OfflineCheckInQueue enqueues, serializes, ignores blanks, and clears', () {
    final queue = OfflineCheckInQueue();
    queue.enqueue('   ');
    expect(queue.count, 0);

    queue.enqueue('SF-2026-QR01');
    queue.enqueue('SF-2026-QR02');
    expect(queue.count, 2);
    expect(queue.pending.first.token, 'SF-2026-QR01');

    final json = queue.pending.first.toJson();
    final roundTrip = QueuedCheckIn.fromJson(json);
    expect(roundTrip?.token, 'SF-2026-QR01');
    expect(QueuedCheckIn.fromJson({'token': ''}), isNull);

    queue.clear();
    expect(queue.count, 0);
  });

  test(
    'OfflineCheckInQueue.flush keeps failed and concurrently enqueued items',
    () async {
      final queue = OfflineCheckInQueue();
      queue.enqueue('QR-OK');
      queue.enqueue('QR-FAIL');

      final gate = Completer<void>();
      final api = _FakeApiClient((path, body) async {
        if (body?['token'] == 'QR-OK') {
          await gate.future;
          return const Ok({'ok': true});
        }
        return const Err('network down');
      });

      final flushFuture = queue.flush(api);
      queue.enqueue('QR-LATE');
      gate.complete();

      final synced = await flushFuture;
      expect(synced, 1);
      expect(queue.pending.map((e) => e.token).toList(), [
        'QR-FAIL',
        'QR-LATE',
      ]);
    },
  );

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
