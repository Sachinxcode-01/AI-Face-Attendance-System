import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';

/// Executive Suite dashboard (HOD / Principal / Management) wired to
/// `GET /api/v1/management/health-score`.
class ManagementDashboardView extends StatefulWidget {
  const ManagementDashboardView({super.key});

  @override
  State<ManagementDashboardView> createState() =>
      _ManagementDashboardViewState();
}

class _ManagementDashboardViewState extends State<ManagementDashboardView> {
  bool _loading = true;
  double _healthScore = 88.7;
  int _departments = 12;
  int _criticalRiskCount = 4;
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
        _healthScore = 88.7;
        _departments = 12;
        _criticalRiskCount = 4;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.management}/health-score',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final d = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        setState(() {
          _healthScore =
              ((d['health_score'] ?? d['score'] ?? 0) as num).toDouble().clamp(
                0,
                100,
              );
          _departments =
              (d['departments_count'] ?? d['departments'] ?? 0) as int;
          _criticalRiskCount =
              (d['critical_risk_count'] ?? d['at_risk'] ?? 0) as int;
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
          borderColor: p.accent.withValues(alpha: 0.32),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Campus Health Score',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  FBadge(child: const Text('EXECUTIVE')),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                '${_healthScore.toStringAsFixed(1)} / 100',
                style: AppTypography.mono(color: p.textHi, size: 28),
              ),
              const SizedBox(height: AppSpacing.sm),
              GFProgressBar(
                percentage: (_healthScore / 100).clamp(0.0, 1.0),
                lineHeight: 8,
                radius: 99,
                backgroundColor: p.hairline,
                progressBarColor: p.accent,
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
                  '$_departments',
                  style: AppTypography.mono(color: p.textHi, size: 22),
                ),
                subtitle: const Text('Departments'),
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: FCard(
                title: Text(
                  '$_criticalRiskCount',
                  style: AppTypography.mono(
                    color: _criticalRiskCount > 0 ? p.danger : p.success,
                    size: 22,
                  ),
                ),
                subtitle: const Text('Critical Risk'),
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),
        Text(
          'Department Snapshot',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: AppSpacing.xs),
        for (final dept in const [
          ('Computer Science', 92.4, true),
          ('Electronics & Comm.', 87.8, true),
          ('Mechanical Eng.', 74.2, false),
        ]) ...[
          GlassSurface(
            radius: AppRadius.md,
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Row(
              children: [
                Icon(
                  LucideIcons.building2,
                  size: 18,
                  color: dept.$3 ? p.accent : p.danger,
                ),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    dept.$1,
                    style: Theme.of(context).textTheme.labelLarge,
                  ),
                ),
                Text(
                  '${dept.$2.toStringAsFixed(1)}%',
                  style: AppTypography.mono(
                    color: dept.$3 ? p.success : p.danger,
                    size: 13,
                    weight: FontWeight.w700,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
        ],
      ],
    );
  }
}
