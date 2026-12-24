import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/leave/ui/leave_apply_sheet.dart';
import 'package:smartface_attendance/features/leave/ui/my_leaves_sheet.dart';
import 'package:smartface_attendance/features/notifications/ui/notifications_sheet.dart';
import 'package:smartface_attendance/roles/student/data/student_models.dart';
import 'package:smartface_attendance/roles/student/ui/student_analytics_widgets.dart';
import 'package:smartface_attendance/roles/student/ui/student_feature_sheets.dart';
import 'package:smartface_attendance/shared/widgets/legal_policies_sheet.dart';

/// Modern Student Dashboard featuring:
/// - Runmo (`1170541626`) radial readiness gauge + Snapchat-style animated streak flame
/// - Uniform same-size animated 2×2 KPI bento cards (Safe Bunks, Streak, Leaves, Alerts)
/// - Dedicated clearly-visible Leave Requests card (Apply + View All)
/// - Harvee (`1410946995`) + Family (`1940261900`) coordinated live analytics hub
/// - Uniform same-size animated 2-column Student Workspace grid (no staff/admin switchers)
class StudentDashboardView extends StatefulWidget {
  const StudentDashboardView({super.key});

  @override
  State<StudentDashboardView> createState() => _StudentDashboardViewState();
}

class _StudentDashboardViewState extends State<StudentDashboardView> {
  static const double _kpiCardHeight = 102;
  static const double _workspaceCardHeight = 108;

  bool _loading = true;
  double _attendancePct = 92.4;
  int _attended = 61;
  int _totalClasses = 66;
  int _streakDays = 14;
  int _pendingLeaves = 1;
  int _approvedLeaves = 1;
  int _unreadAlerts = 0;
  AnalyticsWindow _window = AnalyticsWindow.sevenDays;
  List<Map<String, dynamic>> _activeSessions = const [];
  List<StudentSubjectStat> _subjects = StudentPreviewData.normalizedSubjects;
  List<StudentHistoryLog> _history = const [];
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
        _streakDays = 14;
        _pendingLeaves = 1;
        _approvedLeaves = 1;
        _unreadAlerts = 2;
        _subjects = StudentPreviewData.normalizedSubjects;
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
    final api = context.read<ApiClient>();
    final dashFuture = api.get('${ApiEndpoints.student}/dashboard');
    final subFuture = api.get('${ApiEndpoints.student}/subjects');
    final histFuture = api.get(
      '${ApiEndpoints.student}/attendance/history?limit=200',
    );
    final leaveFuture = api.get('${ApiEndpoints.student}/leave/summary');

    final res = await dashFuture;
    final subRes = await subFuture;
    final histRes = await histFuture;
    final leaveRes = await leaveFuture;
    if (!mounted) return;

    List<StudentSubjectStat> parsedSubjects = _subjects;
    if (subRes case Ok(:final value)) {
      final data = value['data'] is Map<String, dynamic>
          ? value['data'] as Map<String, dynamic>
          : value;
      final raw = (data['subjects'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(StudentSubjectStat.fromJson)
          .toList(growable: false);
      if (raw.isNotEmpty) parsedSubjects = raw;
    }

    List<StudentHistoryLog> parsedHistory = _history;
    if (histRes case Ok(:final value)) {
      final data = value['data'] is Map<String, dynamic>
          ? value['data'] as Map<String, dynamic>
          : value;
      final raw =
          (data['records'] ?? data['logs'] ?? const []) as List<dynamic>;
      parsedHistory = raw
          .whereType<Map<String, dynamic>>()
          .map(StudentHistoryLog.fromJson)
          .toList(growable: false);
    }

    var pendingLv = _pendingLeaves;
    var approvedLv = _approvedLeaves;
    if (leaveRes case Ok(:final value)) {
      final data = value['data'] is Map<String, dynamic>
          ? value['data'] as Map<String, dynamic>
          : value;
      pendingLv = (data['pending'] ?? data['pending_count'] ?? 0) as int;
      approvedLv = (data['approved'] ?? data['approved_count'] ?? 0) as int;
    }

    switch (res) {
      case Ok(:final value):
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final pct =
            (data['overall_attendance'] ??
                    data['attendance_percentage'] ??
                    data['percentage'] ??
                    0)
                as num;
        final present =
            (data['total_present'] ??
                    data['present_count'] ??
                    data['attended'] ??
                    0)
                as num;
        final total =
            (data['total_conducted'] ??
                    data['total_classes'] ??
                    data['total'] ??
                    0)
                as num;
        final sessions = (data['active_sessions'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(growable: false);
        setState(() {
          _attendancePct = pct.toDouble().clamp(0, 100);
          _attended = present.toInt();
          _totalClasses = total.toInt();
          _streakDays = (data['streak'] as num?)?.toInt() ?? 0;
          _unreadAlerts = (data['unread_notifications'] as num?)?.toInt() ?? 0;
          _pendingLeaves = pendingLv;
          _approvedLeaves = approvedLv;
          _activeSessions = sessions;
          _subjects = parsedSubjects;
          _history = parsedHistory;
          _loading = false;
        });
      case Err(:final message):
        setState(() {
          _error = message;
          _subjects = parsedSubjects;
          _history = parsedHistory;
          _loading = false;
        });
    }
  }

  int get _safeBunks =>
      StudentForecastMath.safeBunks(_attended, _totalClasses, targetPct: 75.0);

  Widget _stagger(Widget child, int index) =>
      ScrollRevealCard(staggerIndex: index, child: child);

  @override
  Widget build(BuildContext context) {
    if (_loading) return const DashboardSkeletonView();

    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    final isSafe = _attendancePct >= 75.0;
    final isDemo = context.watch<SessionController>().isDemoMode;
    final snapshot = isDemo
        ? StudentPreviewData.snapshotFor(
            _window,
            liveOverallPct: _attendancePct,
            liveAttended: _attended,
            liveTotal: _totalClasses,
          )
        : StudentWindowSnapshot.fromHistory(
            _window,
            _history,
            fallbackOverallPct: _attendancePct,
          );

    final workspaceTiles = <_WorkspaceTileData>[
      _WorkspaceTileData(
        icon: LucideIcons.history,
        color: p.accent2,
        title: 'Recent Attendance History',
        subtitle: 'Logs & disputes',
        onTap: () => showAttendanceHistorySheet(context),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.fileClock,
        color: p.accent,
        title: 'My Leave Requests',
        subtitle: '$_pendingLeaves pending · $_approvedLeaves approved',
        onTap: () => showMyLeavesSheet(context),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.flame,
        color: const Color(0xFFFF7A00),
        title: 'Streaks & Milestones',
        subtitle: '$_streakDays-day flame',
        trailingFire: true,
        onTap: () => showStreaksSheet(context, currentStreak: _streakDays),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.idCard,
        color: p.accent,
        title: 'Digital Student ID',
        subtitle: 'Signed QR pass',
        onTap: () => showDigitalIdSheet(context),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.calendarDays,
        color: p.accent2,
        title: 'Timetable',
        subtitle: 'Daily schedule',
        onTap: () => context.push(AppRoutes.timetable),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.megaphone,
        color: p.warning,
        title: 'Announcements',
        subtitle: 'Campus notices',
        onTap: () => showAnnouncementsSheet(context),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.bookOpen,
        color: p.accent,
        title: 'Subjects',
        subtitle: '${_subjects.length} enrolled',
        onTap: () => showSubjectsSheet(context, initialSubjects: _subjects),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.users,
        color: p.success,
        title: 'Guardians & Consent',
        subtitle: 'Permissions & code',
        onTap: () => showGuardiansSheet(context),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.fileDown,
        color: p.textMid,
        title: 'Reports & Support',
        subtitle: 'CSV & helpdesk',
        onTap: () => showReportsSupportSheet(context),
      ),
      _WorkspaceTileData(
        icon: LucideIcons.shieldCheck,
        color: p.accent2,
        title: 'Privacy & Terms',
        subtitle: 'Data rights',
        onTap: () => showLegalPoliciesSheet(context),
      ),
    ];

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

        // ── Hero Readiness Card with Animated Snapchat Streak Pill ──────
        _stagger(
          Container(
            decoration: BoxDecoration(
              borderRadius: AppRadius.lgAll,
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  (isSafe ? p.accent : p.danger).withValues(alpha: 0.24),
                  p.accent2.withValues(alpha: 0.08),
                  p.surface,
                ],
              ),
              border: Border.all(
                color: (isSafe ? p.accent : p.danger).withValues(alpha: 0.36),
                width: 1.0,
              ),
            ),
            padding: const EdgeInsets.all(AppSpacing.md),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Overall Attendance',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                    ),
                    // Animated Snapchat-style Streak pill
                    InkWell(
                      borderRadius: AppRadius.pillAll,
                      onTap: () =>
                          showStreaksSheet(context, currentStreak: _streakDays),
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFF7A00).withValues(alpha: 0.16),
                          borderRadius: AppRadius.pillAll,
                          border: Border.all(
                            color: const Color(0xFFFF7A00).withValues(alpha: 0.45),
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            AnimatedStreakFire(
                              size: 16,
                              active: _streakDays > 0,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              '$_streakDays',
                              style: AppTypography.mono(
                                color: const Color(0xFFFFB300),
                                size: 11.5,
                                weight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    FBadge(
                      variant: isSafe
                          ? FBadgeVariant.primary
                          : FBadgeVariant.destructive,
                      child: Text(isSafe ? 'ON TRACK' : 'AT RISK'),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.xs),
                AttendanceReadinessGauge(
                  percentage: snapshot.percentage,
                  targetPercentage: 75.0,
                  delta: snapshot.delta,
                  subtitle: '$_attended / $_totalClasses classes · 75% min policy',
                ),
                const SizedBox(height: AppSpacing.xs),
                GFProgressBar(
                  percentage: (_attendancePct / 100).clamp(0.0, 1.0),
                  lineHeight: 7,
                  radius: 99,
                  backgroundColor: p.hairline,
                  progressBarColor: isSafe ? p.accent : p.danger,
                  animation: false,
                ),
              ],
            ),
          ),
          0,
        ),
        const SizedBox(height: AppSpacing.sm),

        // ── Uniform Same-Size 2×2 Animated Bento KPI Cards ──────────────
        Column(
          children: [
            Row(
              children: [
                Expanded(
                  child: _stagger(
                    _UniformKpiCard(
                      height: _kpiCardHeight,
                      accent: _safeBunks > 0 ? p.success : p.warning,
                      value: _safeBunks,
                      label: 'Safe Bunks (75% min)',
                      icon: LucideIcons.calculator,
                      onTap: () => showSafeBunkSimulatorSheet(
                        context,
                        attended: _attended,
                        conducted: _totalClasses,
                      ),
                    ),
                    0,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: _stagger(
                    _UniformKpiCard(
                      height: _kpiCardHeight,
                      accent: const Color(0xFFFF7A00),
                      value: _streakDays,
                      suffix: 'd',
                      label: 'Current Streak',
                      leadingWidget: AnimatedStreakFire(
                        size: 22,
                        active: _streakDays > 0,
                      ),
                      onTap: () =>
                          showStreaksSheet(context, currentStreak: _streakDays),
                    ),
                    1,
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            Row(
              children: [
                Expanded(
                  child: _stagger(
                    _UniformKpiCard(
                      height: _kpiCardHeight,
                      accent: p.accent,
                      value: _pendingLeaves,
                      label: 'Pending Leave',
                      icon: LucideIcons.fileClock,
                      onTap: () => showMyLeavesSheet(context),
                    ),
                    2,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: _stagger(
                    _UniformKpiCard(
                      height: _kpiCardHeight,
                      accent: p.accent2,
                      value: _unreadAlerts,
                      label: 'Unread Alerts',
                      icon: LucideIcons.bellRing,
                      onTap: () => showNotificationsSheet(context),
                    ),
                    3,
                  ),
                ),
              ],
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.md),

        // ── Quick Actions Row ───────────────────────────────────────────
        _stagger(
          Row(
            children: [
              Expanded(
                child: FButton(
                  onPress: () => context.go(AppRoutes.attendance),
                  child: const Flexible(
                    child: Text(
                      'Check In',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: FButton(
                  variant: FButtonVariant.secondary,
                  onPress: () => showLeaveApplySheet(context),
                  child: const Flexible(
                    child: Text(
                      'Leave',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Expanded(
                child: FButton(
                  variant: FButtonVariant.secondary,
                  onPress: () => showSafeBunkSimulatorSheet(
                    context,
                    attended: _attended,
                    conducted: _totalClasses,
                  ),
                  child: const Flexible(
                    child: Text(
                      'Simulate',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ),
            ],
          ),
          1,
        ),
        const SizedBox(height: AppSpacing.md),

        // ── Prominent Dedicated Leave Feature Card ──────────────────────
        _stagger(
          GlassSurface(
            elevated: true,
            borderColor: p.accent.withValues(alpha: 0.34),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: p.accentSoft,
                        borderRadius: AppRadius.smAll,
                      ),
                      child: Icon(
                        LucideIcons.calendarPlus,
                        size: 18,
                        color: p.accent,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Leave Management',
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          Text(
                            '$_pendingLeaves pending · $_approvedLeaves approved',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                    FBadge(
                      child: Text(
                        _pendingLeaves > 0 ? '$_pendingLeaves OPEN' : 'CLEAR',
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: [
                    Expanded(
                      child: FButton(
                        onPress: () => showLeaveApplySheet(context),
                        prefix: const Icon(LucideIcons.plus, size: 15),
                        child: const Flexible(
                          child: Text(
                            'Apply Leave',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Expanded(
                      child: FButton(
                        variant: FButtonVariant.secondary,
                        onPress: () => showMyLeavesSheet(context),
                        child: const Flexible(
                          child: Text(
                            'View Requests',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          2,
        ),
        const SizedBox(height: AppSpacing.md),

        // ── Coordinated Modern Analytics Hub ────────────────────────────
        _stagger(
          Container(
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              borderRadius: AppRadius.lgAll,
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  p.panel,
                  p.surface,
                  p.accent.withValues(alpha: 0.08),
                ],
              ),
              border: Border.all(
                color: p.hairlineStrong,
                width: 0.9,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Icon(LucideIcons.sparkles, size: 17, color: p.accent2),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'Attendance Analytics',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                    ),
                    Text(
                      snapshot.rangeLabel,
                      style: AppTypography.mono(color: p.textLow, size: 10.5),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                StudentTimeframeControl(
                  selected: _window,
                  onChanged: (next) => setState(() => _window = next),
                ),
                const SizedBox(height: AppSpacing.md),
                Row(
                  children: [
                    Icon(LucideIcons.grid3x3, size: 14, color: p.accent),
                    const SizedBox(width: 6),
                    Text(
                      'Pattern Matrix',
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.xs),
                AttendanceDotMatrix(snapshot: snapshot),
                Divider(height: AppSpacing.lg, color: p.hairline),
                Row(
                  children: [
                    Icon(LucideIcons.pieChart, size: 14, color: p.accent2),
                    const SizedBox(width: 6),
                    Text(
                      'Status Breakdown',
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.xs),
                AttendanceDonutBreakdown(
                  present: snapshot.presentCount,
                  late: snapshot.lateCount,
                  absent: snapshot.absentCount,
                ),
                Divider(height: AppSpacing.lg, color: p.hairline),
                Row(
                  children: [
                    Icon(LucideIcons.trendingUp, size: 14, color: p.accent2),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        'Trend Trajectory',
                        style: Theme.of(context).textTheme.labelLarge,
                      ),
                    ),
                    Text(
                      '75% policy line',
                      style: Theme.of(context).textTheme.labelSmall,
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.xs),
                StudentTrendSplineChart(
                  points: snapshot.trendPoints,
                  labels: snapshot.trendLabels,
                ),
              ],
            ),
          ),
          3,
        ),
        const SizedBox(height: AppSpacing.md),

        // ── Live Sessions ───────────────────────────────────────────────
        Row(
          children: [
            Expanded(
              child: Text(
                'Live Sessions (${_activeSessions.length})',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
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
          for (var si = 0; si < _activeSessions.length; si++) ...[
            _stagger(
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
                            (_activeSessions[si]['subject'] ?? 'Live Class')
                                .toString(),
                            style: Theme.of(context).textTheme.labelLarge,
                          ),
                          Text(
                            '${_activeSessions[si]['subject_code'] ?? ''} · ${_activeSessions[si]['room'] ?? 'Classroom'}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                    Icon(LucideIcons.chevronRight, size: 18, color: p.textLow),
                  ],
                ),
              ),
              si,
            ),
            const SizedBox(height: AppSpacing.xs),
          ],
        const SizedBox(height: AppSpacing.md),

        // ── Subject Health Snapshot ─────────────────────────────────────
        Row(
          children: [
            Expanded(
              child: Text(
                'Subject Health',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            TextButton(
              onPressed: () =>
                  showSubjectsSheet(context, initialSubjects: _subjects),
              child: const Text('View All'),
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.xs),
        for (var idx = 0; idx < _subjects.take(3).length; idx++) ...[
          _stagger(
            Builder(
              builder: (_) {
                final sub = _subjects[idx];
                return GlassSurface(
                  radius: AppRadius.md,
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  onTap: () =>
                      showSubjectsSheet(context, initialSubjects: _subjects),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${sub.name} (${sub.code})',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.labelLarge,
                            ),
                          ),
                          Text(
                            '${sub.percentage.toStringAsFixed(0)}%',
                            style: AppTypography.mono(
                              color: sub.isEligible ? p.success : p.danger,
                              size: 12.5,
                              weight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      GFProgressBar(
                        percentage: (sub.percentage / 100).clamp(0.0, 1.0),
                        lineHeight: 5,
                        radius: 99,
                        backgroundColor: p.hairline,
                        progressBarColor: sub.isEligible ? p.accent : p.danger,
                        animation: !reduced,
                        animationDuration: 520,
                      ),
                    ],
                  ),
                );
              },
            ),
            idx,
          ),
          const SizedBox(height: AppSpacing.xs),
        ],
        const SizedBox(height: AppSpacing.md),

        // ── Uniform Same-Size 2-Column Student Workspace Grid ───────────
        Text(
          'Student Workspace',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: AppSpacing.xs),
        for (var i = 0; i < workspaceTiles.length; i += 2) ...[
          Row(
            children: [
              Expanded(
                child: _stagger(
                  _UniformWorkspaceCard(
                    height: _workspaceCardHeight,
                    data: workspaceTiles[i],
                  ),
                  i,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: i + 1 < workspaceTiles.length
                    ? _stagger(
                        _UniformWorkspaceCard(
                          height: _workspaceCardHeight,
                          data: workspaceTiles[i + 1],
                        ),
                        i + 1,
                      )
                    : const SizedBox.shrink(),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
        ],

        // ── Glowing Nexa AI Banner ──────────────────────────────────────
        _stagger(
          GlassSurface(
            elevated: true,
            borderColor: p.accent.withValues(alpha: 0.45),
            onTap: () {
              HapticFeedback.selectionClick();
              context.go(AppRoutes.insights);
            },
            child: Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(
                    gradient: p.accentGradient,
                    borderRadius: AppRadius.smAll,
                  ),
                  child: Icon(
                    LucideIcons.sparkles,
                    size: 20,
                    color: p.onAccent,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Ask Nexa AI',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      Text(
                        'Live insights, risk alerts & OpenUI cards',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                Icon(LucideIcons.arrowUpRight, size: 18, color: p.accent2),
              ],
            ),
          ),
          2,
        ),
      ],
    );
  }
}

class _UniformKpiCard extends StatefulWidget {
  const _UniformKpiCard({
    required this.height,
    required this.accent,
    required this.value,
    required this.label,
    required this.onTap,
    this.suffix = '',
    this.icon,
    this.leadingWidget,
  });

  final double height;
  final Color accent;
  final int value;
  final String suffix;
  final String label;
  final IconData? icon;
  final Widget? leadingWidget;
  final VoidCallback onTap;

  @override
  State<_UniformKpiCard> createState() => _UniformKpiCardState();
}

class _UniformKpiCardState extends State<_UniformKpiCard> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    return GestureDetector(
      onTapDown: (_) => setState(() => _pressed = true),
      onTapUp: (_) => setState(() => _pressed = false),
      onTapCancel: () => setState(() => _pressed = false),
      onTap: () {
        HapticFeedback.selectionClick();
        widget.onTap();
      },
      child: AnimatedScale(
        scale: _pressed ? 0.955 : 1.0,
        duration: reduced ? Duration.zero : AppMotion.instant,
        curve: AppMotion.springPop,
        child: SizedBox(
          height: widget.height,
          child: GlassSurface(
            radius: AppRadius.md,
            borderColor: widget.accent.withValues(alpha: _pressed ? 0.65 : 0.28),
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    if (widget.leadingWidget != null)
                      widget.leadingWidget!
                    else if (widget.icon != null)
                      Container(
                        width: 28,
                        height: 28,
                        decoration: BoxDecoration(
                          color: widget.accent.withValues(alpha: 0.16),
                          borderRadius: AppRadius.smAll,
                        ),
                        child: Icon(
                          widget.icon,
                          size: 15,
                          color: widget.accent,
                        ),
                      ),
                    const Spacer(),
                    Icon(
                      LucideIcons.arrowUpRight,
                      size: 14,
                      color: p.textLow,
                    ),
                  ],
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AnimatedCountText(
                      value: widget.value,
                      suffix: widget.suffix,
                      style: AppTypography.mono(
                        color: widget.accent,
                        size: 21,
                        weight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      widget.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _WorkspaceTileData {
  const _WorkspaceTileData({
    required this.icon,
    required this.color,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.trailingFire = false,
  });

  final IconData icon;
  final Color color;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final bool trailingFire;
}

class _UniformWorkspaceCard extends StatefulWidget {
  const _UniformWorkspaceCard({
    required this.height,
    required this.data,
  });

  final double height;
  final _WorkspaceTileData data;

  @override
  State<_UniformWorkspaceCard> createState() => _UniformWorkspaceCardState();
}

class _UniformWorkspaceCardState extends State<_UniformWorkspaceCard> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    final d = widget.data;
    return GestureDetector(
      onTapDown: (_) => setState(() => _pressed = true),
      onTapUp: (_) => setState(() => _pressed = false),
      onTapCancel: () => setState(() => _pressed = false),
      onTap: () {
        HapticFeedback.selectionClick();
        d.onTap();
      },
      child: AnimatedScale(
        scale: _pressed ? 0.955 : 1.0,
        duration: reduced ? Duration.zero : AppMotion.instant,
        curve: AppMotion.springPop,
        child: SizedBox(
          height: widget.height,
          child: GlassSurface(
            radius: AppRadius.md,
            borderColor: _pressed
                ? d.color.withValues(alpha: 0.55)
                : p.hairline,
            padding: const EdgeInsets.all(AppSpacing.sm),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Row(
                  children: [
                    if (d.trailingFire)
                      const AnimatedStreakFire(size: 24, active: true)
                    else
                      Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          color: d.color.withValues(alpha: 0.14),
                          borderRadius: AppRadius.smAll,
                        ),
                        child: Icon(d.icon, size: 17, color: d.color),
                      ),
                    const Spacer(),
                    Icon(LucideIcons.chevronRight, size: 16, color: p.textLow),
                  ],
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      d.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelLarge,
                    ),
                    Text(
                      d.subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
