import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';

/// Phase 4 Timetable screen wired to `GET /api/v1/academic/timetable`.
class TimetableScreen extends StatefulWidget {
  const TimetableScreen({super.key});

  @override
  State<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends State<TimetableScreen> {
  static const _days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  static const _fullDays = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];

  int _dayIndex = 0;
  bool _loading = true;
  List<Map<String, dynamic>> _slots = const [];
  String? _error;

  @override
  void initState() {
    super.initState();
    final weekday = DateTime.now().weekday;
    if (weekday >= 1 && weekday <= 6) _dayIndex = weekday - 1;
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _loading = false;
        _slots = const [
          {
            'day': 'Monday',
            'subject': 'Operating Systems',
            'subject_code': 'CS301',
            'start_time': '09:00',
            'end_time': '10:00',
            'room': 'Block A · 204',
            'faculty': 'Dr. Meera Nair',
          },
          {
            'day': 'Monday',
            'subject': 'Computer Networks',
            'subject_code': 'CS304',
            'start_time': '10:15',
            'end_time': '11:15',
            'room': 'Lab 3',
            'faculty': 'Prof. Arun Rao',
          },
          {
            'day': 'Tuesday',
            'subject': 'Database Systems',
            'subject_code': 'CS302',
            'start_time': '09:30',
            'end_time': '10:30',
            'room': 'Block B · 102',
            'faculty': 'Dr. Kavita Iyer',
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
      '${ApiEndpoints.academic}/timetable',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final raw =
            (value['timetable'] ?? value['slots'] ?? value['items'] ?? const [])
                as List<dynamic>;
        setState(() {
          _slots = raw
              .whereType<Map<String, dynamic>>()
              .toList(growable: false);
          _loading = false;
        });
      case Err(:final message):
        setState(() {
          _error = message;
          _loading = false;
        });
    }
  }

  List<Map<String, dynamic>> get _filteredSlots {
    final target = _fullDays[_dayIndex].toLowerCase();
    return _slots
        .where(
          (s) => (s['day'] ?? '').toString().toLowerCase().startsWith(
            target.substring(0, 3),
          ),
        )
        .toList(growable: false);
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final items = _filteredSlots;

    return Scaffold(
      backgroundColor: p.bg0,
      appBar: AppBar(title: const Text('Timetable')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.xs,
            AppSpacing.md,
            AppSpacing.xl,
          ),
          children: [
            SizedBox(
              height: 44,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: _days.length,
                separatorBuilder: (_, _) => const SizedBox(width: AppSpacing.xs),
                itemBuilder: (context, i) {
                  final active = i == _dayIndex;
                  return Semantics(
                    selected: active,
                    button: true,
                    label: _fullDays[i],
                    child: InkWell(
                      borderRadius: AppRadius.pillAll,
                      onTap: () {
                        HapticFeedback.selectionClick();
                        setState(() => _dayIndex = i);
                      },
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: active ? p.textHi : p.surface,
                          borderRadius: AppRadius.pillAll,
                          border: Border.all(
                            color: active ? p.textHi : p.hairline,
                          ),
                        ),
                        child: Text(
                          _days[i],
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: active
                                ? FontWeight.w700
                                : FontWeight.w500,
                            color: active ? p.bg0 : p.textMid,
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: AppSpacing.md),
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
            if (_loading)
              const DashboardSkeletonView()
            else if (items.isEmpty)
              GlassSurface(
                padding: const EdgeInsets.all(AppSpacing.xl),
                child: Column(
                  children: [
                    Icon(LucideIcons.calendarOff, size: 28, color: p.textLow),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'No classes scheduled for ${_fullDays[_dayIndex]}.',
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium,
                    ),
                  ],
                ),
              )
            else
              for (final slot in items) ...[
                GlassSurface(
                  elevated: true,
                  radius: AppRadius.md,
                  child: Row(
                    children: [
                      SizedBox(
                        width: 58,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (slot['start_time'] ?? '—').toString(),
                              style: AppTypography.mono(
                                color: p.accent,
                                size: 12.5,
                              ),
                            ),
                            Text(
                              (slot['end_time'] ?? '').toString(),
                              style: AppTypography.mono(
                                color: p.textLow,
                                size: 10.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Container(
                        width: 2,
                        height: 44,
                        margin: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.xs,
                        ),
                        color: p.accent.withValues(alpha: 0.45),
                      ),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (slot['subject'] ?? 'Class').toString(),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            const SizedBox(height: 2),
                            Text(
                              '${slot['room'] ?? 'TBA'} · ${slot['faculty'] ?? ''}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      FBadge(
                        child: Text(
                          (slot['subject_code'] ?? 'LEC').toString(),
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
