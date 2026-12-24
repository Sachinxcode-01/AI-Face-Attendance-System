import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

/// Admin Command dashboard wired to `GET /api/v1/ai/admin/stats`.
class AdminDashboardView extends StatefulWidget {
  const AdminDashboardView({super.key});

  @override
  State<AdminDashboardView> createState() => _AdminDashboardViewState();
}

class _AdminDashboardViewState extends State<AdminDashboardView> {
  bool _loading = true;
  int _totalUsers = 0;
  int _activeSessions = 0;
  int _securityAlerts = 0;
  double _uptime = 99.9;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _loading = false;
        _totalUsers = 1284;
        _activeSessions = 14;
        _securityAlerts = 0;
        _uptime = 99.94;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.v1}/ai/admin/stats',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final d = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        setState(() {
          _totalUsers =
              (d['total_users'] ?? d['totalUsers'] ?? d['students'] ?? 0)
                  as int;
          _activeSessions =
              (d['active_sessions'] ?? d['activeSessions'] ?? 0) as int;
          _securityAlerts =
              (d['intruder_alerts'] ?? d['security_alerts'] ?? 0) as int;
          _uptime = ((d['uptime'] ?? 99.9) as num).toDouble().clamp(0, 100);
          _loading = false;
        });
      case Err(:final message):
        setState(() {
          _error = message;
          _loading = false;
        });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const DashboardSkeletonView();
    final p = AppPalette.of(context);
    final adminPrefs = context.watch<OnboardingController>().preferencesFor(
      RoleWorkspace.admin,
    );
    final antiSpoof = (adminPrefs['antispoof_level'] ?? 'Strict').toString();
    final geofenceOn = adminPrefs['geofence_enabled'] != false;
    final deviceBindOn = adminPrefs['device_binding'] != false;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_error != null) ...[
          GlassSurface(
            borderColor: p.warning.withValues(alpha: 0.45),
            child: Row(
              children: [
                Icon(LucideIcons.wifiOff, size: 18, color: p.warning),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    _error!,
                    style: TextStyle(fontSize: 12.5, color: p.textHi),
                  ),
                ),
                TextButton(onPressed: _load, child: const Text('Retry')),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
        GlassSurface(
          elevated: true,
          borderColor: p.warning.withValues(alpha: 0.3),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  LivePulseDot(color: p.success, size: 7),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      'Admin Command',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  FBadge(child: const Text('SYSTEM OK')),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              Row(
                crossAxisAlignment: CrossAxisAlignment.baseline,
                textBaseline: TextBaseline.alphabetic,
                children: [
                  Flexible(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerLeft,
                      child: Text(
                        '${_uptime.toStringAsFixed(2)}%',
                        style: AppTypography.mono(color: p.textHi, size: 30),
                      ),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Text(
                    'uptime',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              GFProgressBar(
                percentage: (_uptime / 100).clamp(0.0, 1.0),
                lineHeight: 8,
                radius: 99,
                backgroundColor: p.hairline,
                progressBarColor: p.success,
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        Row(
          children: [
            Expanded(
              child: FCard(
                title: Text(
                  '$_totalUsers',
                  style: AppTypography.mono(color: p.textHi, size: 22),
                ),
                subtitle: const Text('Total Users'),
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: FCard(
                title: Text(
                  '$_securityAlerts',
                  style: AppTypography.mono(
                    color: _securityAlerts > 0 ? p.danger : p.success,
                    size: 22,
                  ),
                ),
                subtitle: const Text('Intruder Alerts'),
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),
        GlassSurface(
          radius: AppRadius.md,
          padding: const EdgeInsets.all(AppSpacing.sm),
          child: Wrap(
            spacing: 8,
            runSpacing: 6,
            children: [
              FBadge(child: Text('SPOOF: ${antiSpoof.toUpperCase()}')),
              FBadge(
                variant: FBadgeVariant.secondary,
                child: Text(geofenceOn ? 'GEOFENCE ON' : 'GEOFENCE OFF'),
              ),
              FBadge(
                variant: FBadgeVariant.secondary,
                child: Text(deviceBindOn ? 'DEVICE BIND ON' : 'DEVICE BIND OFF'),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        for (final item in [
          (
            LucideIcons.users,
            'Users & RBAC',
            '$_totalUsers provisioned accounts',
            'Super Admin, Admin, Principal, HOD, Teacher, Parent & Student roles are enforced server-side with tenant isolation.',
          ),
          (
            LucideIcons.camera,
            'Active Sessions',
            '$_activeSessions live recognition streams',
            'Monitor rotating QR windows and anti-spoofing liveness streams across campus blocks in real time.',
          ),
          (
            LucideIcons.shieldCheck,
            'Security & Audit Log',
            'Tenant-scoped immutable events',
            'All RBAC updates, attendance overrides, and failed spoof alerts are recorded to immutable audit logs.',
          ),
        ]) ...[
          GlassSurface(
            radius: AppRadius.md,
            onTap: () => showModalBottomSheet<void>(
              context: context,
              builder: (ctx) => SafeArea(
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.lg),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Icon(item.$1, color: p.warning, size: 20),
                          const SizedBox(width: 8),
                          Text(
                            item.$2,
                            style: Theme.of(ctx).textTheme.titleLarge,
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        item.$3,
                        style: Theme.of(ctx).textTheme.labelMedium?.copyWith(
                          color: p.accent2,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      Text(
                        item.$4,
                        style: Theme.of(ctx).textTheme.bodyMedium,
                      ),
                      const SizedBox(height: AppSpacing.md),
                      FButton(
                        onPress: () => Navigator.pop(ctx),
                        child: const Text('Close'),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            child: Row(
              children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: BoxDecoration(
                    color: p.warning.withValues(alpha: 0.14),
                    borderRadius: AppRadius.smAll,
                  ),
                  child: Icon(item.$1, size: 18, color: p.warning),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.$2,
                        style: Theme.of(context).textTheme.labelLarge,
                      ),
                      Text(
                        item.$3,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                Icon(LucideIcons.chevronRight, size: 18, color: p.textLow),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
        ],
      ],
    );
  }
}
