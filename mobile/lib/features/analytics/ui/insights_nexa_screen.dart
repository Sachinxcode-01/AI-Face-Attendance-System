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

/// Phase 3 Insights & Nexa AI screen featuring:
/// - 120 FPS RepaintBoundary-isolated attendance trend bars (`GET /api/v1/analytics/trends`)
/// - OpenUI-inspired structured generative AI cards (`POST /api/v1/ai/ask`)
class InsightsNexaScreen extends StatefulWidget {
  const InsightsNexaScreen({super.key});

  @override
  State<InsightsNexaScreen> createState() => _InsightsNexaScreenState();
}

class _InsightsNexaScreenState extends State<InsightsNexaScreen> {
  final _promptCtrl = TextEditingController();
  bool _loadingTrends = true;
  bool _asking = false;
  List<({String label, double value})> _trends = const [];
  final List<_NexaCardMessage> _messages = [];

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

    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.analytics}/trends',
    );
    if (!mounted) return;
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
          _loadingTrends = false;
        });
      case Err():
        setState(() => _loadingTrends = false);
    }
  }

  Future<void> _askNexa() async {
    final prompt = _promptCtrl.text.trim();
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

    if (context.read<SessionController>().isDemoMode) {
      await Future<void>.delayed(const Duration(milliseconds: 220));
      if (!mounted) return;
      setState(() {
        _asking = false;
        _messages.insert(
          0,
          _NexaCardMessage(
            isUser: false,
            title: 'Nexa AI · Preview',
            body:
                'Attendance averaged 89.0% over the last 6 months. Peak month was November at 93.0%.',
            metricLabel: '6-MO AVG',
            metricValue: '89.0%',
          ),
        );
      });
      return;
    }

    final res = await context.read<ApiClient>().post(
      '${ApiEndpoints.v1}/ai/ask',
      body: {'question': prompt, 'prompt': prompt},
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

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);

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
                    ],
                  ),
                  const SizedBox(height: AppSpacing.md),
                  if (_loadingTrends)
                    const AppSkeletonBox(height: 112, radius: AppRadius.sm)
                  else if (_trends.isEmpty)
                    Text(
                      'No trend data available yet.',
                      style: Theme.of(context).textTheme.bodySmall,
                    )
                  else
                    RepaintBoundary(
                      child: SizedBox(
                        height: 120,
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            for (final point in _trends)
                              Expanded(
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 4,
                                  ),
                                  child: Column(
                                    mainAxisAlignment: MainAxisAlignment.end,
                                    children: [
                                      Text(
                                        '${(point.value * 100).round()}%',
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
                                          height: 82 * point.value,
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
                                        point.label,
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
