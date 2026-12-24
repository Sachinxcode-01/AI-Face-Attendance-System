import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';

/// Multi-tenant workspace selector wired to `POST /api/v1/auth/workspaces/select`.
class WorkspaceSelectScreen extends StatefulWidget {
  const WorkspaceSelectScreen({super.key});

  @override
  State<WorkspaceSelectScreen> createState() => _WorkspaceSelectScreenState();
}

class _WorkspaceSelectScreenState extends State<WorkspaceSelectScreen> {
  bool _remember = true;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();

    return AuthScaffold(
      title: 'Choose workspace',
      subtitle: 'Select the institution and role you want to open right now.',
      badgeLabel: 'MULTI-TENANT ACCESS',
      onBack: session.isAuthenticated
          ? () => context.pop()
          : () async {
              await session.logout();
              if (context.mounted) context.go(AppRoutes.login);
            },
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AuthAlertBanner(
            variant: AuthAlertVariant.error,
            message: session.error,
          ),
          for (final ws in session.workspaces) ...[
            Builder(
              builder: (context) {
                final roleWs = ws.role.workspace;
                final isActive = ws.id == session.activeWorkspace?.id;
                return GlassSurface(
                  elevated: isActive,
                  radius: AppRadius.md,
                  borderColor: isActive
                      ? roleWs.accent.withValues(alpha: 0.55)
                      : p.hairline,
                  onTap: session.isBusy
                      ? null
                      : () async {
                          HapticFeedback.selectionClick();
                          final ok = await session.selectWorkspace(
                            ws.id,
                            rememberWorkspace: _remember,
                          );
                          if (ok && context.mounted) {
                            context.go(AppRoutes.home);
                          }
                        },
                  child: Row(
                    children: [
                      Container(
                        width: 42,
                        height: 42,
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
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            Text(
                              '${ws.role.label}${ws.institutionName != null ? ' · ${ws.institutionName}' : ''}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      Icon(
                        isActive
                            ? LucideIcons.circleCheck
                            : LucideIcons.chevronRight,
                        size: 18,
                        color: isActive ? roleWs.accent : p.textLow,
                      ),
                    ],
                  ),
                );
              },
            ),
            const SizedBox(height: AppSpacing.xs),
          ],
          const SizedBox(height: AppSpacing.xs),
          Row(
            children: [
              SizedBox(
                width: 24,
                height: 24,
                child: Checkbox(
                  value: _remember,
                  activeColor: p.accent,
                  checkColor: p.onAccent,
                  side: BorderSide(color: p.hairlineStrong),
                  onChanged: (v) => setState(() => _remember = v ?? true),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Remember this workspace on next sign-in',
                  style: TextStyle(fontSize: 12, color: p.textMid),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
