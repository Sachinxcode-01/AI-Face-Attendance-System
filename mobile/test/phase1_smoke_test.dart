import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/shared/widgets/phase_home_shell.dart';

void main() {
  test('UserRole maps backend rbac values and workspaces accurately', () {
    expect(UserRoleX.fromApi('super_admin').workspace, RoleWorkspace.admin);
    expect(UserRoleX.fromApi('admin').hierarchy, 80);
    expect(UserRoleX.fromApi('principal').workspace, RoleWorkspace.management);
    expect(UserRoleX.fromApi('hod').workspace, RoleWorkspace.management);
    expect(UserRoleX.fromApi('faculty'), UserRole.teacher);
    expect(UserRoleX.fromApi('guardian'), UserRole.parent);
    expect(UserRoleX.fromApi('student').workspace, RoleWorkspace.student);
    expect(UserRole.admin.isAtLeast(UserRole.teacher), isTrue);
    expect(UserRole.student.isAtLeast(UserRole.teacher), isFalse);
  });

  testWidgets('Phase 1 shell renders at 375px and switches role & skeleton', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      ChangeNotifierProvider(
        create: (_) => ThemeController(),
        child: MaterialApp(
          theme: AppTheme.dark,
          builder: (context, child) =>
              FTheme(data: AppTheme.foruiDark, child: child!),
          home: const PhaseHomeScreen(),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.text('Main Campus · Block A'), findsOneWidget);
    expect(find.text('Student Workspace'), findsOneWidget);

    await tester.tap(find.text('Teacher'));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('Faculty Console'), findsOneWidget);

    await tester.tap(find.text('Skeleton'));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byType(DashboardSkeletonView), findsOneWidget);
    expect(find.text('Show UI'), findsOneWidget);
  });
}
