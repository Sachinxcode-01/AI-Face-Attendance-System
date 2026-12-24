import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/notifications/ui/notifications_sheet.dart';
import 'package:smartface_attendance/roles/admin/ui/admin_dashboard_screen.dart';
import 'package:smartface_attendance/roles/management/ui/management_dashboard_screen.dart';
import 'package:smartface_attendance/roles/parent/ui/parent_dashboard_screen.dart';
import 'package:smartface_attendance/roles/student/ui/student_dashboard_screen.dart';
import 'package:smartface_attendance/roles/teacher/ui/teacher_dashboard_screen.dart';

/// Authenticated home shell keeping the Blinkit-style collapsing top navbar
/// and routing body content to the active role's live dashboard.
class RoleHomeScreen extends StatelessWidget {
  const RoleHomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final themeCtrl = context.watch<ThemeController>();
    final ws = session.activeRoleWorkspace;
    final topPadding = MediaQuery.paddingOf(context).top;
    final gutter = AppSpacing.gutter(MediaQuery.sizeOf(context).width);

    final Widget dashboard = switch (ws) {
      RoleWorkspace.student => const StudentDashboardView(),
      RoleWorkspace.teacher => const TeacherDashboardView(),
      RoleWorkspace.parent => const ParentDashboardView(),
      RoleWorkspace.admin => const AdminDashboardView(),
      RoleWorkspace.management => const ManagementDashboardView(),
    };

    return Scaffold(
      backgroundColor: p.bg0,
      body: CustomScrollView(
        physics: const BouncingScrollPhysics(
          parent: AlwaysScrollableScrollPhysics(),
        ),
        slivers: [
          SliverPersistentHeader(
            pinned: true,
            delegate: ModernTopNavBarDelegate(
              topPadding: topPadding,
              workspace: ws,
              campusLabel: session.activeWorkspace?.name ?? 'Main Campus',
              unreadAlerts: session.isDemoMode ? 2 : 0,
              isDark: themeCtrl.isDark,
              onWorkspaceTap: () {
                if (session.workspaces.length > 1) {
                  context.push(AppRoutes.selectWorkspace);
                }
              },
              onSearchTap: () => context.go(AppRoutes.insights),
              onAlertsTap: () {
                HapticFeedback.selectionClick();
                showNotificationsSheet(context);
              },
              onThemeToggle: themeCtrl.toggle,
            ),
          ),
          SliverPadding(
            padding: EdgeInsets.fromLTRB(gutter, AppSpacing.sm, gutter, 112),
            sliver: SliverList.list(
              children: [
                if (session.isDemoMode && ws != RoleWorkspace.student) ...[
                  SizedBox(
                    height: 40,
                    child: ListView.separated(
                      scrollDirection: Axis.horizontal,
                      itemCount: RoleWorkspace.values.length,
                      separatorBuilder: (_, _) =>
                          const SizedBox(width: AppSpacing.xs),
                      itemBuilder: (context, i) {
                        final roleWs = RoleWorkspace.values[i];
                        final active = roleWs == ws;
                        return InkWell(
                          borderRadius: AppRadius.pillAll,
                          onTap: () {
                            HapticFeedback.selectionClick();
                            session.switchDemoWorkspace(roleWs);
                          },
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 8,
                            ),
                            decoration: BoxDecoration(
                              color: active ? p.textHi : p.surface,
                              borderRadius: AppRadius.pillAll,
                              border: Border.all(
                                color: active ? p.textHi : p.hairline,
                              ),
                            ),
                            child: Text(
                              roleWs.label,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: active
                                    ? FontWeight.w700
                                    : FontWeight.w500,
                                color: active ? p.bg0 : p.textMid,
                              ),
                            ),
                          ),
                        );
                      },
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
                dashboard,
              ],
            ),
          ),
        ],
      ),
    );
  }
}
