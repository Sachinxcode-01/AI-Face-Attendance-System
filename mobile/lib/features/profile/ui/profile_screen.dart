import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/config/app_env.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/shared/widgets/legal_policies_sheet.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final themeCtrl = context.watch<ThemeController>();
    final onboarding = context.watch<OnboardingController>();
    final user = session.user;
    final ws = session.activeRoleWorkspace;
    final setupPrefs = onboarding.preferencesFor(ws);

    return Scaffold(
      backgroundColor: p.bg0,
      appBar: AppBar(title: const Text('Profile & Settings')),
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
            // Role setup status & preferences summary
            GlassSurface(
              radius: AppRadius.md,
              borderColor: ws.accent.withValues(alpha: 0.25),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(ws.icon, size: 17, color: ws.accent),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          '${ws.label} Setup',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      FBadge(
                        variant: onboarding.hasCompletedSetup(ws)
                            ? FBadgeVariant.primary
                            : FBadgeVariant.secondary,
                        child: Text(
                          onboarding.hasCompletedSetup(ws)
                              ? 'CONFIGURED'
                              : 'PENDING',
                        ),
                      ),
                    ],
                  ),
                  if (setupPrefs.isNotEmpty) ...[
                    const SizedBox(height: AppSpacing.xs),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: [
                        for (final e in setupPrefs.entries
                            .where((e) => e.value is String && (e.value as String).isNotEmpty)
                            .take(4))
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 9,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: p.panel,
                              borderRadius: AppRadius.pillAll,
                              border: Border.all(color: p.hairline),
                            ),
                            child: Text(
                              '${e.value}',
                              style: TextStyle(
                                color: p.textMid,
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ],
                  const SizedBox(height: AppSpacing.sm),
                  FButton(
                    variant: FButtonVariant.secondary,
                    prefix: const Icon(LucideIcons.slidersHorizontal, size: 15),
                    onPress: () {
                      HapticFeedback.selectionClick();
                      context.push(AppRoutes.setup);
                    },
                    child: Flexible(
                      child: Text(
                        onboarding.hasCompletedSetup(ws)
                            ? 'Update ${ws.label} Setup'
                            : '${ws.label} Setup Wizard',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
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
                          ? 'Registered · Encrypted vector'
                          : 'Pending enrollment',
                      style: TextStyle(color: p.textLow),
                    ),
                  ),
                  Divider(height: 1, color: p.hairline),
                  SwitchListTile(
                    secondary: Icon(
                      LucideIcons.bellRing,
                      color: p.accent2,
                      size: 20,
                    ),
                    title: Text(
                      'Push Notifications',
                      style: TextStyle(color: p.textHi),
                    ),
                    subtitle: Text(
                      'Session & attendance alerts',
                      style: TextStyle(color: p.textLow, fontSize: 12),
                    ),
                    value: onboarding.notificationsEnabled,
                    onChanged: (v) {
                      HapticFeedback.selectionClick();
                      onboarding.setNotificationsEnabled(v);
                    },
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
                  Divider(height: 1, color: p.hairline),
                  ListTile(
                    leading: Icon(
                      LucideIcons.compass,
                      color: p.accent,
                      size: 20,
                    ),
                    title: Text(
                      'Replay Onboarding Tour',
                      style: TextStyle(color: p.textHi),
                    ),
                    trailing: Icon(
                      LucideIcons.chevronRight,
                      size: 18,
                      color: p.textLow,
                    ),
                    onTap: () => context.push(AppRoutes.onboarding),
                  ),
                  Divider(height: 1, color: p.hairline),
                  ListTile(
                    leading: Icon(
                      LucideIcons.server,
                      color: p.textMid,
                      size: 20,
                    ),
                    title: Text(
                      'API Server',
                      style: TextStyle(color: p.textHi),
                    ),
                    subtitle: Text(
                      AppEnv.apiBaseUrl,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AppTypography.mono(color: p.textLow, size: 11.5),
                    ),
                  ),
                  Divider(height: 1, color: p.hairline),
                  ListTile(
                    leading: Icon(
                      LucideIcons.info,
                      color: p.textMid,
                      size: 20,
                    ),
                    title: Text(
                      'Privacy Policy & Terms',
                      style: TextStyle(color: p.textHi),
                    ),
                    subtitle: Text(
                      'SmartFace AI v1.0.0 · Data Rights & Biometrics',
                      style: TextStyle(color: p.textLow, fontSize: 12),
                    ),
                    trailing: Icon(
                      LucideIcons.chevronRight,
                      size: 18,
                      color: p.textLow,
                    ),
                    onTap: () => showLegalPoliciesSheet(context),
                  ),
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
