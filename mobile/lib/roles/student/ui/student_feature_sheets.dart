import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/roles/student/data/student_models.dart';
import 'package:smartface_attendance/roles/student/ui/student_analytics_widgets.dart';

Widget _sheetChrome(
  BuildContext context, {
  required String title,
  required Widget body,
  Widget? trailing,
}) {
  final p = AppPalette.of(context);
  final maxH = MediaQuery.sizeOf(context).height * 0.86;
  return SafeArea(
    child: ConstrainedBox(
      constraints: BoxConstraints(maxHeight: maxH),
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.sm,
          AppSpacing.md,
          AppSpacing.lg + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 36,
                height: 4,
                decoration: BoxDecoration(
                  color: p.hairlineStrong,
                  borderRadius: AppRadius.pillAll,
                ),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                ),
                ?trailing,
              ],
            ),
            const SizedBox(height: AppSpacing.sm),
            Flexible(child: SingleChildScrollView(child: body)),
          ],
        ),
      ),
    ),
  );
}

/// Interactive Safe Bunk & Recovery Simulator wired to the Runmo-inspired gauge.
Future<void> showSafeBunkSimulatorSheet(
  BuildContext context, {
  required int attended,
  required int conducted,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => _SafeBunkSimulatorSheet(
      attended: attended,
      conducted: conducted,
    ),
  );
}

class _SafeBunkSimulatorSheet extends StatefulWidget {
  const _SafeBunkSimulatorSheet({
    required this.attended,
    required this.conducted,
  });

  final int attended;
  final int conducted;

  @override
  State<_SafeBunkSimulatorSheet> createState() =>
      _SafeBunkSimulatorSheetState();
}

class _SafeBunkSimulatorSheetState extends State<_SafeBunkSimulatorSheet> {
  int _attendNext = 0;
  int _missNext = 0;
  double _target = 75.0;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final currentPct = StudentForecastMath.project(
      attended: widget.attended,
      conducted: widget.conducted,
      attendUpcoming: 0,
      missUpcoming: 0,
    );
    final projected = StudentForecastMath.project(
      attended: widget.attended,
      conducted: widget.conducted,
      attendUpcoming: _attendNext,
      missUpcoming: _missNext,
    );
    final delta = projected - currentPct;
    final safeBunks = StudentForecastMath.safeBunks(
      widget.attended + _attendNext,
      widget.conducted + _attendNext + _missNext,
      targetPct: _target,
    );
    final needed = StudentForecastMath.classesNeeded(
      widget.attended + _attendNext,
      widget.conducted + _attendNext + _missNext,
      targetPct: _target,
    );

    return _sheetChrome(
      context,
      title: 'Safe Bunk Simulator',
      trailing: FBadge(
        variant: projected >= _target
            ? FBadgeVariant.primary
            : FBadgeVariant.destructive,
        child: Text(projected >= _target ? 'ELIGIBLE' : 'BELOW TARGET'),
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          GlassSurface(
            elevated: true,
            borderColor: (projected >= _target ? p.accent : p.danger)
                .withValues(alpha: 0.35),
            child: AttendanceReadinessGauge(
              percentage: projected,
              targetPercentage: _target,
              delta: delta,
              subtitle:
                  '${widget.attended + _attendNext} / ${widget.conducted + _attendNext + _missNext} classes',
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: FCard(
                  title: Text(
                    '$safeBunks',
                    style: AppTypography.mono(color: p.success, size: 22),
                  ),
                  subtitle: Text('Can Skip (${_target.round()}%)'),
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: FCard(
                  title: Text(
                    '$needed',
                    style: AppTypography.mono(
                      color: needed > 0 ? p.warning : p.textHi,
                      size: 22,
                    ),
                  ),
                  subtitle: const Text('Must Attend'),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          Text(
            'Attend upcoming classes: $_attendNext',
            style: Theme.of(context).textTheme.labelLarge,
          ),
          Slider(
            value: _attendNext.toDouble(),
            min: 0,
            max: 15,
            divisions: 15,
            activeColor: p.success,
            label: '$_attendNext',
            onChanged: (v) => setState(() => _attendNext = v.round()),
          ),
          Text(
            'Skip upcoming classes: $_missNext',
            style: Theme.of(context).textTheme.labelLarge,
          ),
          Slider(
            value: _missNext.toDouble(),
            min: 0,
            max: 15,
            divisions: 15,
            activeColor: p.danger,
            label: '$_missNext',
            onChanged: (v) => setState(() => _missNext = v.round()),
          ),
          Row(
            children: [
              Text(
                'Policy Target:',
                style: Theme.of(context).textTheme.labelMedium,
              ),
              const SizedBox(width: AppSpacing.xs),
              for (final tgt in const [75.0, 80.0, 85.0]) ...[
                ChoiceChip(
                  label: Text('${tgt.round()}%'),
                  selected: _target == tgt,
                  onSelected: (_) {
                    HapticFeedback.selectionClick();
                    setState(() => _target = tgt);
                  },
                ),
                const SizedBox(width: 6),
              ],
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          FButton(
            variant: FButtonVariant.secondary,
            onPress: () => setState(() {
              _attendNext = 0;
              _missNext = 0;
              _target = 75.0;
            }),
            child: const Text('Reset Scenario'),
          ),
        ],
      ),
    );
  }
}

/// Complete Subject Breakdown sheet (`GET /api/v1/student/subjects`).
Future<void> showSubjectsSheet(
  BuildContext context, {
  required List<StudentSubjectStat> initialSubjects,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => _SubjectsSheet(initialSubjects: initialSubjects),
  );
}

class _SubjectsSheet extends StatelessWidget {
  const _SubjectsSheet({required this.initialSubjects});

  final List<StudentSubjectStat> initialSubjects;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return _sheetChrome(
      context,
      title: 'Enrolled Subjects',
      trailing: FBadge(child: Text('${initialSubjects.length} COURSES')),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final s in initialSubjects) ...[
            GlassSurface(
              radius: AppRadius.md,
              borderColor: (s.isEligible ? p.hairline : p.danger)
                  .withValues(alpha: s.isEligible ? 1 : 0.45),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              s.name,
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            Text(
                              '${s.code} · ${s.faculty}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      Text(
                        '${s.percentage.toStringAsFixed(1)}%',
                        style: AppTypography.mono(
                          color: s.isEligible ? p.success : p.danger,
                          size: 16,
                          weight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  GFProgressBar(
                    percentage: (s.percentage / 100).clamp(0.0, 1.0),
                    lineHeight: 6,
                    radius: 99,
                    backgroundColor: p.hairline,
                    progressBarColor: s.isEligible ? p.accent : p.danger,
                    animation: false,
                  ),
                  const SizedBox(height: 6),
                  Row(
                    children: [
                      Text(
                        '${s.attended}/${s.conducted} present',
                        style: Theme.of(context).textTheme.labelSmall,
                      ),
                      const Spacer(),
                      Text(
                        s.classesNeeded > 0
                            ? 'Need ${s.classesNeeded} class(es)'
                            : '${s.allowableAbsences} safe skip(s)',
                        style: AppTypography.mono(
                          color: s.classesNeeded > 0 ? p.warning : p.success,
                          size: 10.5,
                        ),
                      ),
                    ],
                  ),
                  if (s.nextSlot != null && s.nextSlot!.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      'Next: ${s.nextSlot}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
          ],
        ],
      ),
    );
  }
}

/// Attendance History + Correction Dispute composer sheet.
Future<void> showAttendanceHistorySheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _AttendanceHistorySheet(),
  );
}

class _AttendanceHistorySheet extends StatefulWidget {
  const _AttendanceHistorySheet();

  @override
  State<_AttendanceHistorySheet> createState() =>
      _AttendanceHistorySheetState();
}

class _AttendanceHistorySheetState extends State<_AttendanceHistorySheet> {
  bool _loading = true;
  String _filter = 'All';
  List<StudentHistoryLog> _logs = const [];
  final Set<String> _disputedIds = {};
  String? _banner;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _logs = StudentPreviewData.history;
        _loading = false;
      });
      return;
    }
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.student}/attendance/history',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final raw =
            (data['records'] ?? data['history'] ?? const []) as List<dynamic>;
        setState(() {
          _logs = raw
              .whereType<Map<String, dynamic>>()
              .map(StudentHistoryLog.fromJson)
              .toList(growable: false);
          _loading = false;
        });
      case Err():
        setState(() {
          _logs = StudentPreviewData.history;
          _loading = false;
        });
    }
  }

  Future<void> _submitDispute(StudentHistoryLog log) async {
    HapticFeedback.lightImpact();
    if (!context.read<SessionController>().isDemoMode) {
      final res = await context.read<ApiClient>().post(
        '${ApiEndpoints.student}/disputes',
        body: {
          'session_id': log.sessionId,
          'subject': log.subject,
          'requested_status': 'Present',
          'reason_category': 'scanner_issue',
          'remarks': 'Submitted from Student Mobile App',
        },
      );
      if (!mounted) return;
      if (res case Err(:final message)) {
        setState(() => _banner = message);
        return;
      }
    }
    setState(() {
      _disputedIds.add(log.id);
      _banner = 'Correction request submitted for ${log.subject}.';
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final filtered = _filter == 'All'
        ? _logs
        : _logs
              .where((l) => l.status.toLowerCase() == _filter.toLowerCase())
              .toList(growable: false);

    return _sheetChrome(
      context,
      title: 'Attendance History & Disputes',
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 6,
            children: [
              for (final f in const ['All', 'Present', 'Late', 'Absent'])
                ChoiceChip(
                  label: Text(f),
                  selected: _filter == f,
                  onSelected: (_) => setState(() => _filter = f),
                ),
            ],
          ),
          if (_banner != null) ...[
            const SizedBox(height: AppSpacing.xs),
            Text(_banner!, style: TextStyle(color: p.success, fontSize: 12)),
          ],
          const SizedBox(height: AppSpacing.sm),
          if (_loading)
            const AppSkeletonBox(height: 80, radius: AppRadius.sm)
          else if (filtered.isEmpty)
            Text(
              'No $_filter records found.',
              style: Theme.of(context).textTheme.bodyMedium,
            )
          else
            for (final log in filtered) ...[
              GlassSurface(
                radius: AppRadius.md,
                padding: const EdgeInsets.all(AppSpacing.sm),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          log.isPresent
                              ? LucideIcons.circleCheck
                              : (log.isLate
                                    ? LucideIcons.clock
                                    : LucideIcons.circleX),
                          size: 18,
                          color: log.isPresent
                              ? p.success
                              : (log.isLate ? p.warning : p.danger),
                        ),
                        const SizedBox(width: AppSpacing.xs),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${log.subject} · ${log.code}',
                                style: Theme.of(context).textTheme.labelLarge,
                              ),
                              Text(
                                '${log.dateLabel} · ${log.method}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                        FBadge(
                          variant: log.isPresent
                              ? FBadgeVariant.primary
                              : (log.isLate
                                    ? FBadgeVariant.secondary
                                    : FBadgeVariant.destructive),
                          child: Text(log.status.toUpperCase()),
                        ),
                      ],
                    ),
                    if (!log.isPresent) ...[
                      const SizedBox(height: 6),
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton.icon(
                          onPressed: _disputedIds.contains(log.id)
                              ? null
                              : () => _submitDispute(log),
                          icon: Icon(
                            _disputedIds.contains(log.id)
                                ? LucideIcons.check
                                : LucideIcons.messageSquareWarning,
                            size: 14,
                          ),
                          label: Text(
                            _disputedIds.contains(log.id)
                                ? 'Dispute Pending'
                                : 'Request Correction',
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
            ],
        ],
      ),
    );
  }
}

/// Streaks & Milestones sheet (`GET /api/v1/student/streaks`).
Future<void> showStreaksSheet(BuildContext context, {int currentStreak = 14}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => _StreaksSheet(initialStreak: currentStreak),
  );
}

class _StreaksSheet extends StatefulWidget {
  const _StreaksSheet({required this.initialStreak});

  final int initialStreak;

  @override
  State<_StreaksSheet> createState() => _StreaksSheetState();
}

class _StreaksSheetState extends State<_StreaksSheet> {
  bool _loading = true;
  String? _error;
  late int _currentStreak = widget.initialStreak;
  int _longestStreak = 14;
  int _presentDays = 0;
  List<StudentMilestone> _milestones = StudentPreviewData.milestones;
  List<String> _policyNotes = const [
    'Weekends and published holidays never break your streak.',
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _loading = false;
        _currentStreak = widget.initialStreak;
        _longestStreak = widget.initialStreak;
        _milestones = StudentPreviewData.milestones;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.student}/streaks',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final rawMilestones =
            (data['milestones'] as List<dynamic>? ?? const [])
                .whereType<Map<String, dynamic>>()
                .map(StudentMilestone.fromJson)
                .toList(growable: false);
        final rawNotes = (data['policy_notes'] as List<dynamic>? ?? const [])
            .map((e) => e.toString())
            .toList(growable: false);
        setState(() {
          _currentStreak =
              (data['current_streak'] as num?)?.toInt() ?? widget.initialStreak;
          _longestStreak =
              (data['longest_streak'] as num?)?.toInt() ?? _currentStreak;
          _presentDays = (data['total_present_days'] as num?)?.toInt() ?? 0;
          if (rawMilestones.isNotEmpty) _milestones = rawMilestones;
          if (rawNotes.isNotEmpty) _policyNotes = rawNotes;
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
    final p = AppPalette.of(context);
    return _sheetChrome(
      context,
      title: 'Streaks & Milestones',
      trailing: FBadge(child: Text('${_currentStreak}D STREAK')),
      body: _loading
          ? const AppSkeletonBox(height: 120, radius: AppRadius.md)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_error != null) ...[
                  Text(_error!, style: TextStyle(color: p.warning, fontSize: 12)),
                  TextButton(onPressed: _load, child: const Text('Retry')),
                ],
                GlassSurface(
                  elevated: true,
                  borderColor: p.accent2.withValues(alpha: 0.35),
                  child: Row(
                    children: [
                      const AnimatedStreakFire(size: 36, active: true),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '$_currentStreak consecutive class days',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            Text(
                              _presentDays > 0
                                  ? 'Longest: ${_longestStreak}d · $_presentDays present days'
                                  : _policyNotes.first,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                for (final m in _milestones) ...[
                  GlassSurface(
                    radius: AppRadius.md,
                    padding: const EdgeInsets.all(AppSpacing.sm),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              m.unlocked ? LucideIcons.award : LucideIcons.lock,
                              size: 16,
                              color: m.unlocked ? p.success : p.textLow,
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            Expanded(
                              child: Text(
                                m.title,
                                style: Theme.of(context).textTheme.labelLarge,
                              ),
                            ),
                            Text(
                              '${m.days}d',
                              style: AppTypography.mono(
                                color: m.unlocked ? p.success : p.textMid,
                                size: 12,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          m.description,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 6),
                        GFProgressBar(
                          percentage: m.progress.clamp(0.0, 1.0),
                          lineHeight: 5,
                          radius: 99,
                          backgroundColor: p.hairline,
                          progressBarColor: m.unlocked ? p.success : p.accent,
                          animation: false,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                ],
              ],
            ),
    );
  }
}

/// Digital Student ID Pass sheet (`GET /api/v1/student/digital-id`).
Future<void> showDigitalIdSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _DigitalIdSheet(),
  );
}

class _DigitalIdSheet extends StatefulWidget {
  const _DigitalIdSheet();

  @override
  State<_DigitalIdSheet> createState() => _DigitalIdSheetState();
}

class _DigitalIdSheetState extends State<_DigitalIdSheet> {
  bool _loading = true;
  String? _error;
  String _idCode = 'SF-2026-CS301';
  String _status = 'VERIFIED';
  String? _deptLine;
  String? _expiresHint;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() => _loading = false);
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.student}/digital-id',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final idStr = (data['usn'] ?? data['roll_number'] ?? data['id'] ?? '')
            .toString();
        final dept = [data['course'], data['department'], data['semester']]
            .where((e) => e != null && e.toString().isNotEmpty)
            .join(' · ');
        final token = (data['verification_token'] ?? '').toString();
        setState(() {
          if (idStr.isNotEmpty) _idCode = idStr;
          _status = (data['status'] ?? 'active').toString().toUpperCase();
          _deptLine = dept.isNotEmpty ? dept : null;
          _expiresHint = token.isNotEmpty
              ? 'Signed token issued · refreshes every 5 min'
              : null;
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
    final p = AppPalette.of(context);
    final session = context.read<SessionController>();
    final user = session.user;
    return _sheetChrome(
      context,
      title: 'Digital Student ID',
      trailing: FBadge(child: Text(_status)),
      body: _loading
          ? const AppSkeletonBox(height: 180, radius: AppRadius.md)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_error != null) ...[
                  Text(_error!, style: TextStyle(color: p.warning, fontSize: 12)),
                  TextButton(onPressed: _load, child: const Text('Retry')),
                ],
                GlassSurface(
                  elevated: true,
                  borderColor: p.accent.withValues(alpha: 0.45),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          GFAvatar(
                            size: GFSize.LARGE,
                            backgroundColor: p.accentSoft,
                            child: Text(
                              user?.initials ?? 'AS',
                              style: AppTypography.mono(
                                color: p.accent,
                                size: 18,
                                weight: FontWeight.w700,
                              ),
                            ),
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  user?.name ?? 'Aarav Sharma',
                                  style: Theme.of(context).textTheme.titleMedium,
                                ),
                                Text(
                                  user?.email ?? 'student@smartface.edu',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                                Text(
                                  _deptLine ??
                                      session.activeWorkspace?.name ??
                                      'Main Campus',
                                  style: AppTypography.mono(
                                    color: p.accent2,
                                    size: 11,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Container(
                        padding: const EdgeInsets.all(AppSpacing.md),
                        decoration: BoxDecoration(
                          color: p.panel,
                          borderRadius: AppRadius.mdAll,
                          border: Border.all(color: p.hairlineStrong),
                        ),
                        child: Column(
                          children: [
                            Icon(LucideIcons.qrCode, size: 96, color: p.textHi),
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              'ID: $_idCode',
                              style: AppTypography.mono(
                                color: p.accent,
                                size: 13,
                                weight: FontWeight.w700,
                              ),
                            ),
                            Text(
                              _expiresHint ??
                                  'Signed HMAC pass · Rotates periodically',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      if (!session.isDemoMode) ...[
                        const SizedBox(height: AppSpacing.sm),
                        FButton(
                          variant: FButtonVariant.secondary,
                          onPress: _load,
                          prefix: const Icon(LucideIcons.refreshCw, size: 14),
                          child: const Flexible(
                            child: Text(
                              'Refresh Signed Pass',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
    );
  }
}

/// Announcements sheet (`GET /api/v1/student/announcements`).
Future<void> showAnnouncementsSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _AnnouncementsSheet(),
  );
}

class _AnnouncementsSheet extends StatefulWidget {
  const _AnnouncementsSheet();

  @override
  State<_AnnouncementsSheet> createState() => _AnnouncementsSheetState();
}

class _AnnouncementsSheetState extends State<_AnnouncementsSheet> {
  bool _loading = true;
  String? _error;
  List<StudentAnnouncement> _items = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _items = StudentPreviewData.announcements;
        _loading = false;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.student}/announcements',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final raw = (data['announcements'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(StudentAnnouncement.fromJson)
            .toList(growable: false);
        setState(() {
          _items = raw;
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
    final p = AppPalette.of(context);
    return _sheetChrome(
      context,
      title: 'Campus Announcements',
      body: _loading
          ? const AppSkeletonBox(height: 120, radius: AppRadius.md)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_error != null) ...[
                  Text(_error!, style: TextStyle(color: p.warning, fontSize: 12)),
                  TextButton(onPressed: _load, child: const Text('Retry')),
                ],
                if (_items.isEmpty && _error == null)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
                    child: Text(
                      'No campus announcements right now.',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium,
                    ),
                  )
                else
                  for (final a in _items) ...[
                    GlassSurface(
                      radius: AppRadius.md,
                      borderColor: a.pinned
                          ? p.accent.withValues(alpha: 0.4)
                          : p.hairline,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              if (a.pinned) ...[
                                Icon(LucideIcons.pin, size: 13, color: p.accent),
                                const SizedBox(width: 4),
                              ],
                              Expanded(
                                child: Text(
                                  a.title,
                                  style: Theme.of(context).textTheme.labelLarge,
                                ),
                              ),
                              FBadge(
                                variant: a.priority == 'High'
                                    ? FBadgeVariant.destructive
                                    : FBadgeVariant.secondary,
                                child: Text(a.priority.toUpperCase()),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                            a.message,
                            style: Theme.of(context).textTheme.bodyMedium,
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '${a.sender} · ${a.dateLabel}',
                            style: Theme.of(context).textTheme.labelSmall,
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                  ],
              ],
            ),
    );
  }
}

/// Guardian Management & Invite Code sheet (`GET/POST/PATCH /api/v1/student/guardians*`).
Future<void> showGuardiansSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _GuardiansSheet(),
  );
}

class _GuardiansSheet extends StatefulWidget {
  const _GuardiansSheet();

  @override
  State<_GuardiansSheet> createState() => _GuardiansSheetState();
}

class _GuardiansSheetState extends State<_GuardiansSheet> {
  bool _loading = true;
  String? _error;
  String? _inviteCode;
  List<StudentGuardianLink> _guardians = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _guardians = StudentPreviewData.guardians;
        _loading = false;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.student}/guardians',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final raw = (data['relationships'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .map(StudentGuardianLink.fromJson)
            .toList(growable: false);
        setState(() {
          _guardians = raw;
          _loading = false;
        });
      case Err(:final message):
        setState(() {
          _error = message;
          _loading = false;
        });
    }
  }

  Future<void> _togglePermission(
    StudentGuardianLink g,
    String key,
    bool nextVal,
  ) async {
    HapticFeedback.selectionClick();
    if (!context.read<SessionController>().isDemoMode) {
      final res = await context.read<ApiClient>().patch(
        '${ApiEndpoints.student}/guardians/${g.id}/permissions',
        body: {'permissions': {key: nextVal}},
      );
      if (!mounted) return;
      if (res case Err(:final message)) {
        setState(() => _error = message);
        return;
      }
    }
    setState(() {
      _guardians = _guardians
          .map(
            (item) => item.id == g.id
                ? StudentGuardianLink(
                    id: item.id,
                    name: item.name,
                    email: item.email,
                    relationship: item.relationship,
                    status: item.status,
                    permissions: {...item.permissions, key: nextVal},
                  )
                : item,
          )
          .toList(growable: false);
    });
  }

  Future<void> _revoke(StudentGuardianLink g) async {
    HapticFeedback.lightImpact();
    if (!context.read<SessionController>().isDemoMode) {
      final res = await context.read<ApiClient>().post(
        '${ApiEndpoints.student}/guardians/${g.id}/revoke',
        body: {'reason': 'Revoked from Student Mobile App'},
      );
      if (!mounted) return;
      if (res case Err(:final message)) {
        setState(() => _error = message);
        return;
      }
    }
    setState(() {
      _guardians = _guardians
          .map(
            (item) => item.id == g.id
                ? StudentGuardianLink(
                    id: item.id,
                    name: item.name,
                    email: item.email,
                    relationship: item.relationship,
                    status: 'revoked',
                    permissions: item.permissions,
                  )
                : item,
          )
          .toList(growable: false);
    });
  }

  Future<void> _generateInvite() async {
    HapticFeedback.selectionClick();
    if (!context.read<SessionController>().isDemoMode) {
      final res = await context.read<ApiClient>().post(
        '${ApiEndpoints.student}/guardians/invite',
        body: {'relationship_type': 'legal_guardian'},
      );
      if (!mounted) return;
      switch (res) {
        case Ok(:final value):
          final data = value['data'] is Map<String, dynamic>
              ? value['data'] as Map<String, dynamic>
              : value;
          setState(() {
            _inviteCode =
                (data['code'] ?? data['invite_code'] ?? 'SF-GUARD-72H')
                    .toString();
          });
        case Err(:final message):
          setState(() => _error = message);
      }
      return;
    }
    setState(() => _inviteCode = 'SF-G7K2-9M');
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return _sheetChrome(
      context,
      title: 'Guardians & Consent',
      body: _loading
          ? const AppSkeletonBox(height: 120, radius: AppRadius.md)
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_error != null) ...[
                  Text(_error!, style: TextStyle(color: p.danger, fontSize: 12)),
                  const SizedBox(height: AppSpacing.xs),
                ],
                if (_guardians.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
                    child: Text(
                      'No linked guardians yet. Generate a single-use invite code below.',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium,
                    ),
                  )
                else
                  for (final g in _guardians) ...[
                    GlassSurface(
                      radius: AppRadius.md,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      g.name,
                                      style: Theme.of(context)
                                          .textTheme
                                          .titleMedium,
                                    ),
                                    Text(
                                      '${g.relationship} · ${g.email}',
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodySmall,
                                    ),
                                  ],
                                ),
                              ),
                              FBadge(
                                variant: g.status.toLowerCase() == 'revoked'
                                    ? FBadgeVariant.destructive
                                    : FBadgeVariant.primary,
                                child: Text(g.status.toUpperCase()),
                              ),
                            ],
                          ),
                          const SizedBox(height: AppSpacing.xs),
                          Wrap(
                            spacing: 6,
                            runSpacing: 6,
                            children: [
                              for (final entry in g.permissions.entries)
                                FilterChip(
                                  label: Text(
                                    entry.key.replaceAll('_', ' '),
                                    style: const TextStyle(fontSize: 10.5),
                                  ),
                                  selected: entry.value,
                                  onSelected:
                                      g.status.toLowerCase() == 'revoked'
                                      ? null
                                      : (val) => _togglePermission(
                                          g,
                                          entry.key,
                                          val,
                                        ),
                                ),
                            ],
                          ),
                          if (g.status.toLowerCase() != 'revoked') ...[
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton(
                                onPressed: () => _revoke(g),
                                child: Text(
                                  'Revoke Access',
                                  style: TextStyle(color: p.danger, fontSize: 12),
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                  ],
                if (_inviteCode != null) ...[
                  GlassSurface(
                    radius: AppRadius.md,
                    borderColor: p.success.withValues(alpha: 0.45),
                    child: Column(
                      children: [
                        Text(
                          'Single-Use Invite Code (72h)',
                          style: Theme.of(context).textTheme.labelMedium,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _inviteCode!,
                          style: AppTypography.mono(
                            color: p.success,
                            size: 20,
                            weight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                ],
                FButton(
                  onPress: _generateInvite,
                  prefix: const Icon(LucideIcons.userPlus, size: 15),
                  child: const Flexible(
                    child: Text(
                      'Generate Guardian Invite Code',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}

/// Reports Export & Student Support quick sheet (`GET/POST /reports/jobs`, `/support/*`).
Future<void> showReportsSupportSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _ReportsSupportSheet(),
  );
}

class _ReportsSupportSheet extends StatefulWidget {
  const _ReportsSupportSheet();

  @override
  State<_ReportsSupportSheet> createState() => _ReportsSupportSheetState();
}

class _ReportsSupportSheetState extends State<_ReportsSupportSheet> {
  String _selectedType = 'overall';
  String? _statusMsg;
  bool _loadingJobs = false;
  List<Map<String, dynamic>> _jobs = const [];
  List<Map<String, dynamic>> _articles = const [
    {
      'title': 'Dynamic QR Check-In',
      'summary':
          'Codes rotate every 15–20s; enter manually if camera is blocked.',
    },
    {
      'title': 'Biometric Privacy',
      'summary':
          'Only encrypted embeddings are stored; withdraw consent in Profile.',
    },
  ];

  @override
  void initState() {
    super.initState();
    _loadLiveMeta();
  }

  Future<void> _loadLiveMeta() async {
    if (context.read<SessionController>().isDemoMode) return;
    setState(() => _loadingJobs = true);
    final api = context.read<ApiClient>();
    final jobsRes = await api.get('${ApiEndpoints.student}/reports/jobs');
    final artRes = await api.get('${ApiEndpoints.student}/support/articles');
    if (!mounted) return;
    setState(() {
      _loadingJobs = false;
      if (jobsRes case Ok(:final value)) {
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        _jobs = (data['jobs'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(growable: false);
      }
      if (artRes case Ok(:final value)) {
        final data = value['data'] is Map<String, dynamic>
            ? value['data'] as Map<String, dynamic>
            : value;
        final parsed = (data['articles'] as List<dynamic>? ?? const [])
            .whereType<Map<String, dynamic>>()
            .toList(growable: false);
        if (parsed.isNotEmpty) _articles = parsed;
      }
    });
  }

  Future<void> _requestReport() async {
    HapticFeedback.lightImpact();
    if (!context.read<SessionController>().isDemoMode) {
      final res = await context.read<ApiClient>().post(
        '${ApiEndpoints.student}/reports/jobs',
        body: {'report_type': _selectedType, 'format': 'csv'},
      );
      if (!mounted) return;
      switch (res) {
        case Ok():
          setState(() => _statusMsg = 'CSV report generated and ready.');
          _loadLiveMeta();
        case Err(:final message):
          setState(() => _statusMsg = message);
      }
      return;
    }
    setState(
      () => _statusMsg =
          'Preview CSV report "$_selectedType" prepared (offline demo).',
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return _sheetChrome(
      context,
      title: 'Reports & Support',
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Export Attendance Report',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: AppSpacing.xs),
          Wrap(
            spacing: 6,
            children: [
              for (final kind in const [
                ('overall', 'Overall'),
                ('subject', 'By Subject'),
                ('leave_history', 'Leaves'),
                ('correction_history', 'Disputes'),
              ])
                ChoiceChip(
                  label: Text(kind.$2),
                  selected: _selectedType == kind.$1,
                  onSelected: (_) => setState(() => _selectedType = kind.$1),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          FButton(
            onPress: _requestReport,
            prefix: const Icon(LucideIcons.download, size: 15),
            child: const Flexible(
              child: Text(
                'Generate CSV Report',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
          ),
          if (_statusMsg != null) ...[
            const SizedBox(height: AppSpacing.xs),
            Text(_statusMsg!, style: TextStyle(color: p.success, fontSize: 12)),
          ],
          if (_loadingJobs) ...[
            const SizedBox(height: AppSpacing.sm),
            const AppSkeletonBox(height: 52, radius: AppRadius.sm),
          ] else if (_jobs.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.md),
            Text(
              'Recent Exports',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: AppSpacing.xs),
            for (final j in _jobs.take(3)) ...[
              GlassSurface(
                radius: AppRadius.sm,
                padding: const EdgeInsets.all(AppSpacing.xs),
                child: Row(
                  children: [
                    Icon(LucideIcons.fileText, size: 15, color: p.accent2),
                    const SizedBox(width: AppSpacing.xs),
                    Expanded(
                      child: Text(
                        '${j['category']} · ${j['record_count'] ?? 0} rows',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                    FBadge(
                      child: Text((j['format'] ?? 'CSV').toString().toUpperCase()),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 6),
            ],
          ],
          const SizedBox(height: AppSpacing.md),
          Text(
            'Quick Help',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: AppSpacing.xs),
          for (final tip in _articles.take(3)) ...[
            GlassSurface(
              radius: AppRadius.md,
              padding: const EdgeInsets.all(AppSpacing.sm),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(LucideIcons.circleHelp, size: 16, color: p.accent),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          (tip['title'] ?? 'Help').toString(),
                          style: Theme.of(context).textTheme.labelLarge,
                        ),
                        Text(
                          (tip['summary'] ?? '').toString(),
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
          ],
        ],
      ),
    );
  }
}

