import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/roles/student/data/student_models.dart';
import 'package:smartface_attendance/roles/student/ui/student_analytics_widgets.dart';

/// Insights & Nexa AI screen featuring:
/// - Open UI adapted timeframe switcher (`7 Days` | `4 Weeks` | `Term`)
/// - Coordinated 120 FPS spline & bar attendance trend + donut breakdown
/// - OpenUI-inspired structured generative AI cards wired to `POST /api/v1/ai/ask`
class InsightsNexaScreen extends StatefulWidget {
  const InsightsNexaScreen({super.key});

  @override
  State<InsightsNexaScreen> createState() => _InsightsNexaScreenState();
}

class _InsightsNexaScreenState extends State<InsightsNexaScreen> {
  final _promptCtrl = TextEditingController();
  bool _loadingTrends = true;
  bool _asking = false;
  bool _showSpline = true;
  AnalyticsWindow _window = AnalyticsWindow.term;
  List<({String label, double value})> _trends = const [];
  List<StudentHistoryLog> _history = const [];
  final List<_NexaCardMessage> _messages = [];

  static const List<String> _quickPrompts = [
    'Can I skip tomorrow?',
    'Subjects at risk',
    '6-month summary',
    'Streak tip',
  ];

  @override
  void initState() {
    super.initState();
    _loadTrends();
  }

  @override
  void dispose() {
    _promptCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadTrends() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _loadingTrends = false;
        _trends = const [
          (label: 'Jul', value: 0.84),
          (label: 'Aug', value: 0.88),
          (label: 'Sep', value: 0.91),
          (label: 'Oct', value: 0.86),
          (label: 'Nov', value: 0.93),
          (label: 'Dec', value: 0.92),
        ];
      });
      return;
    }

    final api = context.read<ApiClient>();
    final trendsFuture = api.get('${ApiEndpoints.analytics}/trends');
    final histFuture = api.get('${ApiEndpoints.student}/attendance/history?limit=200');
    final res = await trendsFuture;
    final histRes = await histFuture;
    if (!mounted) return;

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

    switch (res) {
      case Ok(:final value):
        final list =
            (value['trends'] ?? value['data'] ?? const []) as List<dynamic>;
        final parsed = list.whereType<Map<String, dynamic>>().map((item) {
          final rawPct = (item['rate'] ?? item['attendance_rate'] ?? 0) as num;
          final normalized = rawPct > 1 ? rawPct / 100.0 : rawPct.toDouble();
          return (
            label: (item['month'] ?? item['label'] ?? '—').toString(),
            value: normalized.clamp(0.0, 1.0),
          );
        }).toList();
        setState(() {
          _trends = parsed;
          _history = parsedHistory;
          _loadingTrends = false;
        });
      case Err():
        setState(() {
          _history = parsedHistory;
          _loadingTrends = false;
        });
    }
  }

  Future<void> _askNexa([String? overridePrompt]) async {
    final prompt = (overridePrompt ?? _promptCtrl.text).trim();
    if (prompt.isEmpty || _asking) return;
    HapticFeedback.lightImpact();
    _promptCtrl.clear();

    setState(() {
      _asking = true;
      _messages.insert(
        0,
        _NexaCardMessage(isUser: true, title: 'You', body: prompt),
      );
    });

    final session = context.read<SessionController>();
    if (session.isDemoMode) {
      await Future<void>.delayed(const Duration(milliseconds: 180));
      if (!mounted) return;
      final demoReply = _buildDemoCard(prompt);
      setState(() {
        _asking = false;
        _messages.insert(0, demoReply);
      });
      return;
    }

    // Matches backend/api/src/routes/ai.js POST /ai/ask contract (requires student email).
    final res = await context.read<ApiClient>().post(
      '${ApiEndpoints.v1}/ai/ask',
      body: {
        'email': session.user?.email ?? '',
        'question': prompt,
        'prompt': prompt,
      },
    );
    if (!mounted) return;
    setState(() {
      _asking = false;
      switch (res) {
        case Ok(:final value):
          final reply =
              (value['answer'] ??
                      value['response'] ??
                      value['message'] ??
                      'Response received.')
                  .toString();
          _messages.insert(
            0,
            _NexaCardMessage(
              isUser: false,
              title: 'Nexa AI',
              body: reply,
              metricLabel: 'STATUS',
              metricValue: 'VERIFIED',
            ),
          );
        case Err(:final message):
          _messages.insert(
            0,
            _NexaCardMessage(
              isUser: false,
              title: 'Nexa AI · Offline',
              body: message,
            ),
          );
      }
    });
  }

  _NexaCardMessage _buildDemoCard(String prompt) {
    final lower = prompt.toLowerCase();
    if (lower.contains('skip') || lower.contains('bunk')) {
      return const _NexaCardMessage(
        isUser: false,
        title: 'Nexa AI · Safe Bunk Check',
        body:
            'At 92.4% (61/66 classes), you can safely skip up to 15 overall classes and stay at 75%. Watch CS302 (73.3%), which needs 1 more attended class.',
        metricLabel: 'BUFFER',
        metricValue: '+15 SAFE',
      );
    }
    if (lower.contains('risk') || lower.contains('subject')) {
      return const _NexaCardMessage(
        isUser: false,
        title: 'Nexa AI · Subject Risk Alert',
        body:
            'Database Systems (CS302) is currently at 73.3% (11/15). Attend the next lecture to regain 75% eligibility.',
        metricLabel: 'AT RISK',
        metricValue: '1 COURSE',
      );
    }
    if (lower.contains('streak')) {
      return const _NexaCardMessage(
        isUser: false,
        title: 'Nexa AI · Streak Insight',
        body:
            'You are on a 14-day consecutive attendance streak. Weekends and holidays are excluded automatically.',
        metricLabel: 'STREAK',
        metricValue: '14 DAYS',
      );
    }
    return const _NexaCardMessage(
      isUser: false,
      title: 'Nexa AI · Preview',
      body:
          'Attendance averaged 89.0% over the last 6 months. Peak month was November at 93.0%.',
      metricLabel: '6-MO AVG',
      metricValue: '89.0%',
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    final isDemo = context.watch<SessionController>().isDemoMode;
    final snapshot = isDemo
        ? StudentPreviewData.snapshotFor(_window)
        : StudentWindowSnapshot.fromHistory(_window, _history);
    final chartPoints = _window == AnalyticsWindow.term && _trends.isNotEmpty
        ? _trends.map((e) => e.value).toList(growable: false)
        : snapshot.trendPoints;
    final chartLabels = _window == AnalyticsWindow.term && _trends.isNotEmpty
        ? _trends.map((e) => e.label).toList(growable: false)
        : snapshot.trendLabels;

    return Scaffold(
      backgroundColor: p.bg0,
      appBar: AppBar(title: const Text('Insights & Nexa AI')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.xs,
            AppSpacing.md,
            112,
          ),
          children: [
            StudentTimeframeControl(
              selected: _window,
              onChanged: (next) => setState(() => _window = next),
            ),
            const SizedBox(height: AppSpacing.sm),

            // ── Attendance Trend Chart Card ─────────────────────────────
            GlassSurface(
              elevated: true,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.trendingUp, size: 18, color: p.accent2),
                      const SizedBox(width: AppSpacing.xs),
                      Expanded(
                        child: Text(
                          '6-Month Attendance Trend',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      TextButton(
                        onPressed: () {
                          HapticFeedback.selectionClick();
                          setState(() => _showSpline = !_showSpline);
                        },
                        child: Text(_showSpline ? 'Bars' : 'Spline'),
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  if (_loadingTrends)
                    const AppSkeletonBox(height: 112, radius: AppRadius.sm)
                  else if (chartPoints.isEmpty)
                    Text(
                      'No trend data available yet.',
                      style: Theme.of(context).textTheme.bodySmall,
                    )
                  else if (_showSpline)
                    StudentTrendSplineChart(
                      points: chartPoints,
                      labels: chartLabels,
                      height: 132,
                    )
                  else
                    RepaintBoundary(
                      child: SizedBox(
                        height: 120,
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            for (var i = 0; i < chartPoints.length; i++)
                              Expanded(
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 4,
                                  ),
                                  child: Column(
                                    mainAxisAlignment: MainAxisAlignment.end,
                                    children: [
                                      Text(
                                        '${(chartPoints[i] * 100).round()}%',
                                        style: AppTypography.mono(
                                          color: p.textMid,
                                          size: 9.5,
                                        ),
                                      ),
                                      const SizedBox(height: 4),
                                      Flexible(
                                        child: AnimatedContainer(
                                          duration: reduced
                                              ? Duration.zero
                                              : AppMotion.medium,
                                          curve: AppMotion.easeOutExpo,
                                          height: 82 * chartPoints[i],
                                          decoration: BoxDecoration(
                                            gradient: LinearGradient(
                                              begin: Alignment.topCenter,
                                              end: Alignment.bottomCenter,
                                              colors: [p.accent2, p.accent],
                                            ),
                                            borderRadius:
                                                const BorderRadius.vertical(
                                                  top: Radius.circular(6),
                                                ),
                                          ),
                                        ),
                                      ),
                                      const SizedBox(height: 6),
                                      Text(
                                        chartLabels[i],
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: Theme.of(
                                          context,
                                        ).textTheme.labelSmall,
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.sm),

            // ── Coordinated Status Donut Card (Harvee 1410946995) ──────
            GlassSurface(
              radius: AppRadius.md,
              child: AttendanceDonutBreakdown(
                present: snapshot.presentCount,
                late: snapshot.lateCount,
                absent: snapshot.absentCount,
              ),
            ),
            const SizedBox(height: AppSpacing.md),

            // ── Nexa AI Generative Card Composer (OpenUI-inspired) ──────
            GlassSurface(
              borderColor: p.accent.withValues(alpha: 0.3),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.sparkles, size: 18, color: p.accent),
                      const SizedBox(width: AppSpacing.xs),
                      Expanded(
                        child: Text(
                          'Ask Nexa AI',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      FBadge(child: const Text('OPENUI CARDS')),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final q in _quickPrompts)
                        ActionChip(
                          label: Text(q, style: const TextStyle(fontSize: 11.5)),
                          onPressed: _asking ? null : () => _askNexa(q),
                        ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _promptCtrl,
                          onSubmitted: (_) => _askNexa(),
                          style: TextStyle(color: p.textHi, fontSize: 13.5),
                          decoration: InputDecoration(
                            hintText: 'Summarize my attendance…',
                            hintStyle: TextStyle(
                              color: p.textLow,
                              fontSize: 13,
                            ),
                            filled: true,
                            fillColor: p.panel,
                            contentPadding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 12,
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: AppRadius.smAll,
                              borderSide: BorderSide(color: p.hairlineStrong),
                            ),
                            focusedBorder: OutlineInputBorder(
                              borderRadius: AppRadius.smAll,
                              borderSide: BorderSide(
                                color: p.accent,
                                width: 1.4,
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      AnimatedIconAction(
                        icon: _asking ? LucideIcons.loader : LucideIcons.send,
                        tooltip: 'Send prompt to Nexa AI',
                        accentColor: p.accent,
                        onTap: _askNexa,
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.sm),

            for (final msg in _messages) ...[
              GlassSurface(
                elevated: !msg.isUser,
                radius: AppRadius.md,
                borderColor: msg.isUser
                    ? p.hairline
                    : p.accent.withValues(alpha: 0.28),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            msg.title,
                            style: Theme.of(context).textTheme.labelMedium
                                ?.copyWith(
                                  color: msg.isUser ? p.textLow : p.accent,
                                ),
                          ),
                        ),
                        if (msg.metricValue != null)
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: p.accentSoft,
                              borderRadius: AppRadius.pillAll,
                            ),
                            child: Text(
                              '${msg.metricLabel}: ${msg.metricValue}',
                              style: AppTypography.mono(
                                color: p.accent,
                                size: 9.5,
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      msg.body,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: p.textHi,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
            ],
          ],
        ),
      ),
    );
  }
}

class _NexaCardMessage {
  const _NexaCardMessage({
    required this.isUser,
    required this.title,
    required this.body,
    this.metricLabel,
    this.metricValue,
  });

  final bool isUser;
  final String title;
  final String body;
  final String? metricLabel;
  final String? metricValue;
}
