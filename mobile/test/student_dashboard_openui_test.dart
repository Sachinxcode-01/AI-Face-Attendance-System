import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/analytics/ui/insights_nexa_screen.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/roles/student/data/student_models.dart';
import 'package:smartface_attendance/roles/student/ui/student_analytics_widgets.dart';
import 'package:smartface_attendance/roles/student/ui/student_dashboard_screen.dart';
import 'package:smartface_attendance/roles/student/ui/student_feature_sheets.dart';

class _FakeStudentApiClient extends ApiClient {
  _FakeStudentApiClient() : super(tokenStorage: TokenStorage());

  final List<String> calls = [];

  @override
  Future<Result<Map<String, dynamic>>> get(
    String path, {
    String? bearerOverride,
  }) async {
    calls.add('GET $path');
    if (path.endsWith('/streaks')) {
      return const Ok({
        'data': {
          'current_streak': 21,
          'longest_streak': 30,
          'total_present_days': 45,
          'milestones': [
            {
              'id': 'm30',
              'days': 30,
              'title': 'Monthly Scholar',
              'description': '30 active class days',
              'unlocked': true,
              'progress': 100,
            },
          ],
        },
      });
    }
    if (path.endsWith('/digital-id')) {
      return const Ok({
        'data': {
          'usn': '1RV24CS099',
          'course': 'B.Tech',
          'department': 'CSE',
          'semester': 'Sem 5',
          'status': 'active',
          'verification_token': 'tok.sig',
        },
      });
    }
    if (path.endsWith('/announcements')) {
      return const Ok({
        'data': {
          'announcements': [
            {
              'id': 'ann-live-1',
              'title': 'Live Exam Notice',
              'message': 'Carry your signed Digital ID.',
              'priority': 'High',
              'pinned': true,
              'sender': 'Controller of Exams',
              'created_at': '2026-12-24T08:00:00Z',
            },
          ],
        },
      });
    }
    if (path.endsWith('/guardians')) {
      return const Ok({
        'data': {
          'relationships': [
            {
              'id': 'g-live-1',
              'parent_name': 'Ananya Rao',
              'parent_email': 'ananya@example.com',
              'relationship_type': 'mother',
              'status': 'active',
              'permissions': {'view_attendance': true, 'download_reports': false},
            },
          ],
        },
      });
    }
    return const Ok({'data': {}});
  }

  @override
  Future<Result<Map<String, dynamic>>> patch(
    String path, {
    Map<String, dynamic>? body,
    String? bearerOverride,
  }) async {
    calls.add('PATCH $path');
    return const Ok({'success': true});
  }

  @override
  Future<Result<Map<String, dynamic>>> post(
    String path, {
    Map<String, dynamic>? body,
    String? bearerOverride,
  }) async {
    calls.add('POST $path');
    if (path.endsWith('/guardians/invite')) {
      return const Ok({'data': {'code': 'LIVE-CODE-72'}});
    }
    return const Ok({'success': true});
  }
}

Widget _wrap(
  Widget child, {
  Size size = const Size(375, 812),
  bool reducedMotion = false,
}) {
  final tokens = TokenStorage();
  final api = ApiClient(tokenStorage: tokens);
  final session = SessionController(
    authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
  )..enterDemoMode(workspace: RoleWorkspace.student);

  return MultiProvider(
    providers: [
      Provider<TokenStorage>.value(value: tokens),
      Provider<ApiClient>.value(value: api),
      ChangeNotifierProvider<SessionController>.value(value: session),
    ],
    child: MediaQuery(
      data: MediaQueryData(size: size, disableAnimations: reducedMotion),
      child: MaterialApp(
        theme: AppTheme.dark,
        builder: (context, c) => FTheme(data: AppTheme.foruiDark, child: c!),
        home: Scaffold(body: SingleChildScrollView(child: child)),
      ),
    ),
  );
}

void main() {
  test('StudentForecastMath handles edge cases and projections accurately', () {
    expect(StudentForecastMath.safeBunks(0, 0), 0);
    expect(StudentForecastMath.classesNeeded(0, 0), 0);
    expect(StudentForecastMath.safeBunks(61, 66, targetPct: 75), 15);
    expect(StudentForecastMath.classesNeeded(11, 15, targetPct: 75), 1);
    expect(
      StudentForecastMath.project(
        attended: 61,
        conducted: 66,
        attendUpcoming: 4,
        missUpcoming: 0,
      ),
      closeTo(92.86, 0.01),
    );
    expect(
      StudentForecastMath.project(
        attended: 10,
        conducted: 10,
        attendUpcoming: 0,
        missUpcoming: 10,
      ),
      50.0,
    );
  });

  testWidgets('StudentTimeframeControl supports touch and keyboard arrows', (
    tester,
  ) async {
    AnalyticsWindow current = AnalyticsWindow.sevenDays;
    await tester.pumpWidget(
      StatefulBuilder(
        builder: (context, setState) => _wrap(
          Padding(
            padding: const EdgeInsets.all(16),
            child: StudentTimeframeControl(
              selected: current,
              onChanged: (next) => setState(() => current = next),
            ),
          ),
        ),
      ),
    );

    // Touch switch
    await tester.tap(find.text('4 Weeks'));
    await tester.pumpAndSettle();
    expect(current, AnalyticsWindow.fourWeeks);

    // Keyboard switch (arrowRight -> Term, arrowLeft -> 4 Weeks)
    final focusNode = Focus.of(
      tester.element(find.text('4 Weeks')),
      scopeOk: true,
    );
    focusNode.requestFocus();
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowRight);
    await tester.pumpAndSettle();
    expect(current, AnalyticsWindow.term);

    await tester.sendKeyEvent(LogicalKeyboardKey.arrowLeft);
    await tester.pumpAndSettle();
    expect(current, AnalyticsWindow.fourWeeks);
  });

  testWidgets(
    'StudentDashboardView switches analytics windows cleanly with reduced motion at 375px',
    (tester) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        _wrap(const StudentDashboardView(), reducedMotion: true),
      );
      await tester.pump();

      expect(find.text('Overall Attendance'), findsOneWidget);
      expect(find.text('Dec 18 – Dec 24'), findsOneWidget);
      expect(find.text('Pattern Matrix'), findsOneWidget);
      expect(find.text('Status Breakdown'), findsOneWidget);

      await tester.tap(find.text('4 Weeks'));
      await tester.pump();
      expect(find.text('Nov 26 – Dec 24'), findsOneWidget);

      await tester.tap(find.text('Term'));
      await tester.pump();
      expect(find.text('Jul – Dec 2026'), findsOneWidget);

      // Open Safe Bunk Simulator sheet
      final simBtn = find.text('Simulate');
      await tester.ensureVisible(simBtn);
      await tester.tap(simBtn);
      await tester.pumpAndSettle();
      expect(find.text('Safe Bunk Simulator'), findsOneWidget);
      expect(find.text('ELIGIBLE'), findsOneWidget);
    },
  );

  testWidgets('StudentDashboardView renders wide layout and opens feature sheets', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(840, 900);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      _wrap(
        const StudentDashboardView(),
        size: const Size(840, 900),
        reducedMotion: true,
      ),
    );
    await tester.pump();

    // Open Digital Student ID
    final idRow = find.text('Digital Student ID');
    await tester.ensureVisible(idRow);
    await tester.tap(idRow);
    await tester.pumpAndSettle();
    expect(find.text('ID: SF-2026-CS301'), findsOneWidget);
    Navigator.of(tester.element(find.text('ID: SF-2026-CS301'))).pop();
    await tester.pumpAndSettle();

    // Open Guardians & Consent and generate invite code
    final guardRow = find.text('Guardians & Consent');
    await tester.ensureVisible(guardRow);
    await tester.tap(guardRow);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Generate Guardian Invite Code'));
    await tester.pumpAndSettle();
    expect(find.text('SF-G7K2-9M'), findsOneWidget);
  });

  testWidgets('InsightsNexaScreen supports chart toggle and AI quick prompts', (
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
          Provider<TokenStorage>.value(value: tokens),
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
            builder: (context, c) =>
                FTheme(data: AppTheme.foruiDark, child: c!),
            home: const InsightsNexaScreen(),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('6-Month Attendance Trend'), findsOneWidget);
    await tester.tap(find.text('Bars'));
    await tester.pump();
    expect(find.text('Spline'), findsOneWidget);

    await tester.tap(find.text('Can I skip tomorrow?'));
    await tester.pump(const Duration(milliseconds: 250));
    expect(find.text('Nexa AI · Safe Bunk Check'), findsOneWidget);
  });

  test('Student JSON parsers normalize backend payloads safely', () {
    final m = StudentMilestone.fromJson({
      'id': 'm7',
      'days': 7,
      'title': 'Weekly',
      'unlocked': true,
      'progress': 100,
    });
    expect(m.progress, 1.0);
    expect(m.unlocked, isTrue);

    final a = StudentAnnouncement.fromJson({
      'id': 'a1',
      'title': 'Notice',
      'created_at': '2026-12-24T10:00:00Z',
      'pinned': true,
    });
    expect(a.dateLabel, '2026-12-24');
    expect(a.pinned, isTrue);

    final g = StudentGuardianLink.fromJson({
      'id': 'g1',
      'parent_name': 'Priya',
      'relationship_type': 'legal_guardian',
      'permissions': {'view_attendance': true, 'download_reports': false},
    });
    expect(g.relationship, 'legal guardian');
    expect(g.permissions['view_attendance'], isTrue);
  });

  testWidgets('Live-mode student sheets call backend APIs and handle mutations', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final tokens = TokenStorage();
    final api = _FakeStudentApiClient();
    final session = SessionController(
      authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
    ); // non-demo mode

    late BuildContext sheetHost;
    await tester.pumpWidget(
      MultiProvider(
        providers: [
          Provider<TokenStorage>.value(value: tokens),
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
            builder: (context, c) =>
                FTheme(data: AppTheme.foruiDark, child: c!),
            home: Builder(
              builder: (ctx) {
                sheetHost = ctx;
                return const Scaffold(body: SizedBox.shrink());
              },
            ),
          ),
        ),
      ),
    );

    // Live Streaks sheet
    showStreaksSheet(sheetHost);
    await tester.pumpAndSettle();
    expect(find.text('21D STREAK'), findsOneWidget);
    expect(find.text('Monthly Scholar'), findsOneWidget);
    Navigator.of(sheetHost).pop();
    await tester.pumpAndSettle();

    // Live Digital ID sheet
    showDigitalIdSheet(sheetHost);
    await tester.pumpAndSettle();
    expect(find.text('ID: 1RV24CS099'), findsOneWidget);
    expect(find.text('B.Tech · CSE · Sem 5'), findsOneWidget);
    Navigator.of(sheetHost).pop();
    await tester.pumpAndSettle();

    // Live Announcements sheet
    showAnnouncementsSheet(sheetHost);
    await tester.pumpAndSettle();
    expect(find.text('Live Exam Notice'), findsOneWidget);
    Navigator.of(sheetHost).pop();
    await tester.pumpAndSettle();

    // Live Guardians sheet: toggle permission, generate invite, revoke
    showGuardiansSheet(sheetHost);
    await tester.pumpAndSettle();
    expect(find.text('Ananya Rao'), findsOneWidget);
    await tester.tap(find.text('download reports'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Generate Guardian Invite Code'));
    await tester.pumpAndSettle();
    expect(find.text('LIVE-CODE-72'), findsOneWidget);
    await tester.tap(find.text('Revoke Access'));
    await tester.pumpAndSettle();
    expect(find.text('REVOKED'), findsOneWidget);

    expect(api.calls, contains('PATCH /api/v1/student/guardians/g-live-1/permissions'));
    expect(api.calls, contains('POST /api/v1/student/guardians/g-live-1/revoke'));
    expect(api.calls, contains('POST /api/v1/student/guardians/invite'));
  });

  test('StudentWindowSnapshot.fromHistory aggregates 7d, 4w, term, and empty lists', () {
    final now = DateTime(2026, 12, 24, 15, 0);
    final empty = StudentWindowSnapshot.fromHistory(
      AnalyticsWindow.sevenDays,
      const [],
      now: now,
      fallbackOverallPct: 88.5,
    );
    expect(empty.presentCount, 0);
    expect(empty.percentage, 88.5);
    expect(empty.delta, 0.0);

    final logs = [
      StudentHistoryLog.fromJson({
        'id': '1',
        'session_id': 's1',
        'subject': 'OS',
        'date': '2026-12-24',
        'time': '09:00',
        'status': 'Present',
      }),
      StudentHistoryLog.fromJson({
        'id': '2',
        'session_id': 's2',
        'subject': 'CN',
        'date': '2026-12-23',
        'time': '10:00',
        'status': 'Late',
      }),
      StudentHistoryLog.fromJson({
        'id': '3',
        'session_id': 's3',
        'subject': 'DBMS',
        'date': '2026-12-22',
        'time': '11:00',
        'status': 'Absent',
      }),
      // Previous 7-day window: 100% present
      StudentHistoryLog.fromJson({
        'id': '4',
        'session_id': 's4',
        'subject': 'OS',
        'date': '2026-12-14',
        'time': '09:00',
        'status': 'Present',
      }),
    ];

    final seven = StudentWindowSnapshot.fromHistory(
      AnalyticsWindow.sevenDays,
      logs,
      now: now,
    );
    expect(seven.presentCount, 1);
    expect(seven.lateCount, 1);
    expect(seven.absentCount, 1);
    expect(seven.percentage, closeTo(66.67, 0.1));
    expect(seven.delta, closeTo(-33.3, 0.1));

    final fourW = StudentWindowSnapshot.fromHistory(
      AnalyticsWindow.fourWeeks,
      logs,
      now: now,
    );
    expect(fourW.presentCount, 2);
    expect(fourW.lateCount, 1);
    expect(fourW.absentCount, 1);
    expect(fourW.percentage, 75.0);

    final term = StudentWindowSnapshot.fromHistory(
      AnalyticsWindow.term,
      logs,
      now: now,
    );
    expect(term.totalCount, 4);
    expect(term.trendPoints.length, 6);
  });

  testWidgets(
    'AnimatedStreakFire, Leave card, uniform cards, and LegalPoliciesSheet work at 375px',
    (tester) async {
      tester.view.physicalSize = const Size(375, 812);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      await tester.pumpWidget(
        _wrap(const StudentDashboardView(), reducedMotion: true),
      );
      await tester.pump();

      // Snapchat-style streak fire widget rendered & Leave feature clearly visible
      expect(find.byType(AnimatedStreakFire), findsWidgets);
      expect(find.text('Leave Management'), findsOneWidget);
      expect(find.text('Apply Leave'), findsOneWidget);
      expect(find.text('View Requests'), findsOneWidget);

      // Uniform KPI card heights
      final safeBunkSize = tester.getSize(
        find
            .ancestor(
              of: find.text('Safe Bunks (75% min)'),
              matching: find.byType(SizedBox),
            )
            .first,
      );
      final streakSize = tester.getSize(
        find
            .ancestor(
              of: find.text('Current Streak'),
              matching: find.byType(SizedBox),
            )
            .first,
      );
      expect(safeBunkSize.height, streakSize.height);

      // Open Privacy & Terms sheet and switch all three tabs
      final privacyTile = find.text('Privacy & Terms');
      await tester.ensureVisible(privacyTile);
      await tester.tap(privacyTile);
      await tester.pumpAndSettle();
      expect(find.text('Privacy, Terms & Data Rights'), findsOneWidget);
      expect(
        find.text('1. Biometric & Operational Data Lifecycle'),
        findsOneWidget,
      );

      await tester.tap(find.text('Terms'));
      await tester.pumpAndSettle();
      expect(find.text('1. Scope & License'), findsOneWidget);

      await tester.tap(find.text('Data Rights'));
      await tester.pumpAndSettle();
      expect(find.text('Opt Out Anytime'), findsOneWidget);
    },
  );

  testWidgets(
    'ScrollRevealCard animates staggered cards into view and AnimatedCountText reaches target',
    (tester) async {
      await tester.pumpWidget(
        _wrap(
          Column(
            children: [
              const ScrollRevealCard(
                staggerIndex: 0,
                child: Text('Top Reveal Card'),
              ),
              const SizedBox(height: 1200),
              const ScrollRevealCard(
                staggerIndex: 2,
                child: Text('Below Fold Card'),
              ),
              const AnimatedCountText(
                value: 42,
                suffix: 'd',
                style: TextStyle(fontSize: 20),
              ),
            ],
          ),
          size: const Size(375, 812),
          reducedMotion: false,
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.text('Top Reveal Card'), findsOneWidget);

      // Scroll down to trigger below-fold staggered reveal
      final below = find.text('Below Fold Card');
      await tester.scrollUntilVisible(below, 300);
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.text('42d'), findsOneWidget);
    },
  );
}
