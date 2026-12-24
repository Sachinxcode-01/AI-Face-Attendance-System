import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';

class WorkspaceSelectScreen extends StatelessWidget {
  const WorkspaceSelectScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();

    return Scaffold(
      backgroundColor: p.bg0,
      appBar: AppBar(title: const Text('Select Workspace')),
      body: SafeArea(
        child: ListView.separated(
          padding: const EdgeInsets.all(AppSpacing.md),
          itemCount: session.workspaces.length,
          separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.xs),
          itemBuilder: (context, index) {
            final ws = session.workspaces[index];
            final roleWs = ws.role.workspace;
            return GlassSurface(
              elevated: ws.id == session.activeWorkspace?.id,
              onTap: session.isBusy
                  ? null
                  : () async {
                      HapticFeedback.selectionClick();
                      final ok = await session.selectWorkspace(ws.id);
                      if (ok && context.mounted) context.go(AppRoutes.home);
                    },
              child: Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: roleWs.accent.withValues(alpha: 0.16),
                      borderRadius: AppRadius.smAll,
                    ),
                    child: Icon(roleWs.icon, size: 20, color: roleWs.accent),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          ws.name,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        Text(
                          '${ws.role.label}${ws.institutionName != null ? ' · ${ws.institutionName}' : ''}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  Icon(LucideIcons.chevronRight, size: 18, color: p.textLow),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}
