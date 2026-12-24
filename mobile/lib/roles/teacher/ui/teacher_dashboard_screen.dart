import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/roles/teacher/ui/teacher_action_sheets.dart';

/// Live Teacher Console wired to `GET /api/v1/teacher/dashboard`.
class TeacherDashboardView extends StatefulWidget {
  const TeacherDashboardView({super.key});

  @override
  State<TeacherDashboardView> createState() => _TeacherDashboardViewState();
}

class _TeacherDashboardViewState extends State<TeacherDashboardView> {
  bool _loading = true;
  int _activeSessions = 0;
  int _pendingLeaves = 0;
  int _totalStudents = 0;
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
        _activeSessions = 2;
        _pendingLeaves = 4;
        _totalStudents = 128;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.teacher}/dashboard',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        setState(() {
          _activeSessions =
              (value['active_sessions_count'] ?? value['activeSessions'] ?? 0)
                  as int;
          _pendingLeaves =
              (value['pending_leaves'] ?? value['pendingLeaves'] ?? 0) as int;
          _totalStudents =
              (value['total_students'] ?? value['studentCount'] ?? 0) as int;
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
          borderColor: p.accent2.withValues(alpha: 0.3),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  LivePulseDot(color: p.success, size: 7),
                  const SizedBox(width: 6),
                  Text(
                    'Faculty Console',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const Spacer(),
                  FBadge(child: Text('$_activeSessions LIVE')),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Row(
                children: [
                  Expanded(
                    child: FCard(
                      title: Text(
                        '$_totalStudents',
                        style: AppTypography.mono(color: p.textHi, size: 22),
                      ),
                      subtitle: const Text('Students'),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: FCard(
                      title: Text(
                        '$_pendingLeaves',
                        style: AppTypography.mono(color: p.warning, size: 22),
                      ),
                      subtitle: const Text('Pending Leaves'),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        for (final item in [
          (
            LucideIcons.qrCode,
            'Dynamic QR Projector',
            'Start live rotating token session',
            () => showQrProjectorSheet(context),
          ),
          (
            LucideIcons.clipboardCheck,
            'Roster Override',
            'Mark Present / Late / Absent quickly',
            () => showRosterOverrideSheet(context),
          ),
          (
            LucideIcons.inbox,
            'Leave Approvals',
            'Review $_pendingLeaves pending requests',
            () => showTeacherLeaveQueueSheet(context),
          ),
        ]) ...[
          GlassSurface(
            radius: AppRadius.md,
            onTap: item.$4,
            child: Row(
              children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: BoxDecoration(
                    color: p.accent2.withValues(alpha: 0.14),
                    borderRadius: AppRadius.smAll,
                  ),
                  child: Icon(item.$1, size: 18, color: p.accent2),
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
