import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final themeCtrl = context.watch<ThemeController>();
    final user = session.user;
    final ws = session.activeRoleWorkspace;

    return Scaffold(
      backgroundColor: p.bg0,
      appBar: AppBar(title: const Text('Profile & Workspace')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.xs,
            AppSpacing.md,
            112,
          ),
          children: [
            // Digital ID card
            GlassSurface(
              elevated: true,
              borderColor: ws.accent.withValues(alpha: 0.35),
              child: Row(
                children: [
                  GFAvatar(
                    size: GFSize.LARGE,
                    backgroundColor: ws.accent.withValues(alpha: 0.2),
                    child: Text(
                      user?.initials ?? 'SF',
                      style: AppTypography.mono(
                        color: ws.accent,
                        size: 18,
                        weight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.md),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          user?.name ?? 'SmartFace User',
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                        const SizedBox(height: 2),
                        Text(
                          user?.email ?? '',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          children: [
                            FBadge(child: Text(user?.role.label ?? 'Student')),
                            if (session.isDemoMode)
                              FBadge(
                                variant: FBadgeVariant.secondary,
                                child: const Text('DEMO'),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            GlassSurface(
              padding: EdgeInsets.zero,
              child: Column(
                children: [
                  ListTile(
                    leading: Icon(
                      user?.biometricRegistered == true
                          ? LucideIcons.shieldCheck
                          : LucideIcons.shieldAlert,
                      color: user?.biometricRegistered == true
                          ? p.success
                          : p.warning,
                      size: 20,
                    ),
                    title: Text(
                      'Biometric Face Profile',
                      style: TextStyle(color: p.textHi),
                    ),
                    subtitle: Text(
                      user?.biometricRegistered == true
                          ? 'Registered'
                          : 'Pending enrollment',
                      style: TextStyle(color: p.textLow),
                    ),
                  ),
                  Divider(height: 1, color: p.hairline),
                  SwitchListTile(
                    secondary: Icon(
                      themeCtrl.isDark ? LucideIcons.moon : LucideIcons.sun,
                      color: p.accent,
                      size: 20,
                    ),
                    title: Text('Dark Mode', style: TextStyle(color: p.textHi)),
                    value: themeCtrl.isDark,
                    onChanged: (_) => themeCtrl.toggle(),
                  ),
                  if (session.workspaces.length > 1) ...[
                    Divider(height: 1, color: p.hairline),
                    ListTile(
                      leading: Icon(
                        LucideIcons.repeat,
                        color: p.accent2,
                        size: 20,
                      ),
                      title: Text(
                        'Switch Workspace',
                        style: TextStyle(color: p.textHi),
                      ),
                      trailing: Icon(
                        LucideIcons.chevronRight,
                        size: 18,
                        color: p.textLow,
                      ),
                      onTap: () => context.push(AppRoutes.selectWorkspace),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.lg),
            FButton(
              variant: FButtonVariant.destructive,
              prefix: const Icon(LucideIcons.logOut, size: 16),
              onPress: () async {
                HapticFeedback.lightImpact();
                await session.logout();
                if (context.mounted) context.go(AppRoutes.login);
              },
              child: const Text('Sign Out'),
            ),
          ],
        ),
      ),
    );
  }
}
