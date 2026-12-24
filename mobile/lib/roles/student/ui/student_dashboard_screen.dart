import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/leave/ui/leave_apply_sheet.dart';

/// Live Student Dashboard wired to `GET /api/v1/student/dashboard`.
class StudentDashboardView extends StatefulWidget {
  const StudentDashboardView({super.key});

  @override
  State<StudentDashboardView> createState() => _StudentDashboardViewState();
}

class _StudentDashboardViewState extends State<StudentDashboardView> {
  bool _loading = true;
  double _attendancePct = 92.4;
  int _attended = 61;
  int _totalClasses = 66;
  int _unreadAlerts = 0;
  List<Map<String, dynamic>> _activeSessions = const [];
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final session = context.read<SessionController>();
    if (session.isDemoMode) {
      setState(() {
        _loading = false;
        _attendancePct = 92.4;
        _attended = 61;
        _totalClasses = 66;
        _unreadAlerts = 2;
        _activeSessions = const [
          {
            'subject': 'Operating Systems',
            'subject_code': 'CS301',
            'room': 'Block A · 204',
            'status': 'active',
          },
          {
            'subject': 'Computer Networks',
            'subject_code': 'CS304',
            'room': 'Lab 3',
            'status': 'active',
          },
        ];
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.student}/dashboard',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final pct =
            (data['attendance_percentage'] ?? data['percentage'] ?? 0) as num;
        final present = (data['present_count'] ?? data['attended'] ?? 0) as num;
        final total = (data['total_classes'] ?? data['total'] ?? 0) as num;
        final sessions = (data['active_sessions'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(growable: false);
        setState(() {
          _attendancePct = pct.toDouble().clamp(0, 100);
          _attended = present.toInt();
          _totalClasses = total.toInt();
          _unreadAlerts = (data['unread_notifications'] as num?)?.toInt() ?? 0;
          _activeSessions = sessions;
          _loading = false;
        });
      case Err(:final message):
        setState(() {
          _error = message;
          _loading = false;
        });
    }
  }

  /// Safe bunk calculator: how many consecutive classes can be skipped while staying >= 75%.
  int get _safeBunks {
    if (_totalClasses == 0) return 0;
    final maxTotal = (_attended / 0.75).floor();
    final diff = maxTotal - _totalClasses;
    return diff > 0 ? diff : 0;
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const DashboardSkeletonView();

    final p = AppPalette.of(context);
    final isSafe = _attendancePct >= 75.0;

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
          borderColor: (isSafe ? p.accent : p.danger).withValues(alpha: 0.3),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Text(
                    'Overall Attendance',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const Spacer(),
                  FBadge(
                    variant: isSafe
                        ? FBadgeVariant.primary
                        : FBadgeVariant.destructive,
                    child: Text(isSafe ? 'ON TRACK' : 'AT RISK'),
                  ),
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
                        '${_attendancePct.toStringAsFixed(1)}%',
                        style: AppTypography.mono(
                          color: p.textHi,
                          size: 32,
                          weight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Text(
                    '$_attended / $_totalClasses classes',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              GFProgressBar(
                percentage: (_attendancePct / 100).clamp(0.0, 1.0),
                lineHeight: 8,
                radius: 99,
                backgroundColor: p.hairline,
                progressBarColor: isSafe ? p.accent : p.danger,
                animation: true,
                animationDuration: 450,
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
                  '$_safeBunks',
                  style: AppTypography.mono(
                    color: _safeBunks > 0 ? p.success : p.warning,
                    size: 22,
                  ),
                ),
                subtitle: const Text('Safe Bunks (75% min)'),
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: FCard(
                title: Text(
                  '$_unreadAlerts',
                  style: AppTypography.mono(color: p.accent2, size: 22),
                ),
                subtitle: const Text('Unread Alerts'),
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),
        Row(
          children: [
            Expanded(
              child: FButton(
                onPress: () => context.go(AppRoutes.attendance),
                child: const Text(
                  'Check In',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: FButton(
                variant: FButtonVariant.secondary,
                onPress: () => showLeaveApplySheet(context),
                child: const Text(
                  'Leave',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),
        Row(
          children: [
            Text(
              'Live Sessions (${_activeSessions.length})',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const Spacer(),
            TextButton(
              onPressed: () => context.push(AppRoutes.timetable),
              child: const Text('Timetable'),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.xs),
        if (_activeSessions.isEmpty)
          GlassSurface(
            radius: AppRadius.md,
            child: Text(
              'No active sessions right now.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          )
        else
          for (final s in _activeSessions) ...[
            GlassSurface(
              radius: AppRadius.md,
              onTap: () => context.go(AppRoutes.attendance),
              child: Row(
                children: [
                  LivePulseDot(color: p.success, size: 7),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          (s['subject'] ?? 'Live Class').toString(),
                          style: Theme.of(context).textTheme.labelLarge,
                        ),
                        Text(
                          '${s['subject_code'] ?? ''} · ${s['room'] ?? 'Classroom'}',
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
