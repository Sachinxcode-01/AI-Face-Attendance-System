import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

/// Opens an interactive rotating QR session projector for faculty.
Future<void> showQrProjectorSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _QrProjectorSheet(),
  );
}

/// Opens the pending student leave approval queue wired to `GET /api/v1/leave/teacher`
/// and `PATCH /api/v1/leave/action`.
Future<void> showTeacherLeaveQueueSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _LeaveQueueSheet(),
  );
}

/// Opens a quick manual roster override sheet for live attendance adjustments.
Future<void> showRosterOverrideSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _RosterOverrideSheet(),
  );
}

class _QrProjectorSheet extends StatefulWidget {
  const _QrProjectorSheet();

  @override
  State<_QrProjectorSheet> createState() => _QrProjectorSheetState();
}

class _QrProjectorSheetState extends State<_QrProjectorSheet> {
  final _rng = Random();
  Timer? _timer;
  int _rotationSeconds = 30;
  int _secondsLeft = 30;
  String _token = '';
  bool _active = false;
  bool _busy = false;
  String? _sessionId;
  String? _status;

  @override
  void initState() {
    super.initState();
    _token = _generateToken();
    final prefs = context.read<OnboardingController>().preferencesFor(
      RoleWorkspace.teacher,
    );
    final rawInterval = (prefs['qr_interval'] ?? '30s').toString();
    final parsed = int.tryParse(rawInterval.replaceAll(RegExp(r'[^0-9]'), ''));
    if (parsed != null && parsed >= 5 && parsed <= 120) {
      _rotationSeconds = parsed;
      _secondsLeft = parsed;
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  String _generateToken() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    final code = List.generate(
      4,
      (_) => chars[_rng.nextInt(chars.length)],
    ).join();
    return 'SF-${DateTime.now().year}-$code';
  }

  Future<void> _startSession() async {
    HapticFeedback.lightImpact();
    setState(() => _busy = true);
    final isDemo = context.read<SessionController>().isDemoMode;
    if (!isDemo) {
      final res = await context.read<ApiClient>().post(
        '${ApiEndpoints.sessions}/start',
        body: {
          'subject': 'Live Lecture',
          'qr_ttl_seconds': _rotationSeconds,
        },
      );
      if (!mounted) return;
      switch (res) {
        case Ok(:final value):
          _sessionId = (value['session_id'] ?? value['id'])?.toString();
          _token = (value['qr_token'] ?? value['token'] ?? _generateToken())
              .toString();
          _status = 'Live session started.';
        case Err(:final message):
          setState(() {
            _busy = false;
            _status = message;
          });
          return;
      }
    } else {
      _status = 'Demo QR session active — auto-rotates every ${_rotationSeconds}s.';
    }

    setState(() {
      _busy = false;
      _active = true;
      _secondsLeft = _rotationSeconds;
    });
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {
        _secondsLeft--;
        if (_secondsLeft <= 0) {
          _secondsLeft = _rotationSeconds;
          if (isDemo) {
            _token = _generateToken();
          } else {
            unawaited(_rotateNow());
          }
        }
      });
    });
  }

  Future<void> _stopSession() async {
    HapticFeedback.lightImpact();
    _timer?.cancel();
    final isDemo = context.read<SessionController>().isDemoMode;
    if (!isDemo && _sessionId != null) {
      await context.read<ApiClient>().post(
        '${ApiEndpoints.sessions}/stop',
        body: {'session_id': _sessionId},
      );
    }
    if (!mounted) return;
    setState(() {
      _active = false;
      _status = 'Session stopped.';
    });
  }

  Future<void> _rotateNow() async {
    HapticFeedback.selectionClick();
    final isDemo = context.read<SessionController>().isDemoMode;
    if (!isDemo && _sessionId != null) {
      final res = await context.read<ApiClient>().post(
        '${ApiEndpoints.sessions}/$_sessionId/qr-regenerate',
        body: {'rotation_seconds': _rotationSeconds},
      );
      if (!mounted) return;
      switch (res) {
        case Ok(:final value):
          setState(() {
            _token = (value['qr_token'] ?? value['token'] ?? _generateToken())
                .toString();
            _secondsLeft = _rotationSeconds;
            _status = 'QR token rotated.';
          });
        case Err(:final message):
          setState(() => _status = message);
      }
      return;
    }

    setState(() {
      _token = _generateToken();
      _secondsLeft = _rotationSeconds;
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.lg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(LucideIcons.qrCode, color: p.accent2, size: 20),
                const SizedBox(width: 8),
                Text(
                  'Dynamic QR Projector',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const Spacer(),
                if (_active) FBadge(child: Text('${_secondsLeft}s')),
              ],
            ),
            const SizedBox(height: AppSpacing.md),
            GlassSurface(
              elevated: true,
              borderColor: (_active ? p.success : p.hairlineStrong).withValues(
                alpha: 0.45,
              ),
              padding: const EdgeInsets.all(AppSpacing.lg),
              child: Column(
                children: [
                  Icon(
                    LucideIcons.scanLine,
                    size: 46,
                    color: _active ? p.accent2 : p.textLow,
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    _token,
                    style: AppTypography.mono(
                      color: p.textHi,
                      size: 26,
                      weight: FontWeight.w700,
                    ).copyWith(letterSpacing: 2.2),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _active
                        ? 'Project this code · rotates every ${_rotationSeconds}s'
                        : 'Start a session to activate live rotation',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            if (_status != null) ...[
              const SizedBox(height: AppSpacing.xs),
              Text(
                _status!,
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, color: p.textMid),
              ),
            ],
            const SizedBox(height: AppSpacing.md),
            Row(
              children: [
                Expanded(
                  child: FButton(
                    onPress: _busy
                        ? null
                        : (_active ? _stopSession : _startSession),
                    variant: _active
                        ? FButtonVariant.destructive
                        : FButtonVariant.primary,
                    child: Text(_active ? 'Stop Session' : 'Start Session'),
                  ),
                ),
                if (_active) ...[
                  const SizedBox(width: AppSpacing.sm),
                  FButton(
                    variant: FButtonVariant.secondary,
                    onPress: _rotateNow,
                    child: const Text('Rotate'),
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _LeaveQueueSheet extends StatefulWidget {
  const _LeaveQueueSheet();

  @override
  State<_LeaveQueueSheet> createState() => _LeaveQueueSheetState();
}

class _LeaveQueueSheetState extends State<_LeaveQueueSheet> {
  bool _loading = true;
  String? _busyId;
  String? _feedback;
  List<Map<String, dynamic>> _requests = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    if (context.read<SessionController>().isDemoMode) {
      setState(() {
        _loading = false;
        _requests = [
          {
            'id': 'lv-1',
            'student_name': 'Priya Menon',
            'type': 'medical',
            'reason': 'Fever & clinic visit',
            'date': 'Today',
          },
          {
            'id': 'lv-2',
            'student_name': 'Rohan Verma',
            'type': 'academic',
            'reason': 'Hackathon representation',
            'date': 'Tomorrow',
          },
        ];
      });
      return;
    }

    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.leave}/teacher',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final list =
            (value['leaves'] ?? value['requests'] ?? value['items'] ?? const [])
                as List<dynamic>;
        setState(() {
          _requests = list
              .whereType<Map<String, dynamic>>()
              .map(Map<String, dynamic>.from)
              .toList();
          _loading = false;
        });
      case Err(:final message):
        setState(() {
          _feedback = message;
          _loading = false;
        });
    }
  }

  /// Sends `PATCH /api/v1/leave/action` matching backend `routes/leave.js`.
  Future<void> _act(String id, String status) async {
    HapticFeedback.selectionClick();
    setState(() {
      _busyId = id;
      _feedback = null;
    });
    if (!context.read<SessionController>().isDemoMode) {
      final res = await context.read<ApiClient>().patch(
        '${ApiEndpoints.leave}/action',
        body: {'leave_id': id, 'status': status},
      );
      if (!mounted) return;
      if (res case Err(:final message)) {
        setState(() {
          _busyId = null;
          _feedback = message;
        });
        return;
      }
    }
    if (!mounted) return;
    setState(() {
      _busyId = null;
      _requests.removeWhere(
        (r) => (r['_id'] ?? r['id'])?.toString() == id,
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.lg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Pending Leave Requests',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            if (_feedback != null) ...[
              const SizedBox(height: AppSpacing.xs),
              Text(
                _feedback!,
                style: TextStyle(fontSize: 12, color: p.danger),
              ),
            ],
            const SizedBox(height: AppSpacing.sm),
            if (_loading)
              const AppSkeletonBox(height: 68, radius: AppRadius.sm)
            else if (_requests.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
                child: Text(
                  'All leave requests have been reviewed.',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
              )
            else
              for (final req in _requests.take(5)) ...[
                Builder(
                  builder: (context) {
                    final id = (req['_id'] ?? req['id'] ?? '').toString();
                    final isBusy = _busyId == id;
                    return GlassSurface(
                      radius: AppRadius.md,
                      padding: const EdgeInsets.all(AppSpacing.sm),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  (req['student_name'] ??
                                          req['student_email'] ??
                                          'Student')
                                      .toString(),
                                  style: Theme.of(context).textTheme.labelLarge,
                                ),
                              ),
                              FBadge(
                                variant: FBadgeVariant.secondary,
                                child: Text(
                                  (req['type'] ?? 'leave')
                                      .toString()
                                      .toUpperCase(),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${req['reason'] ?? ''} · ${req['date'] ?? req['start_date'] ?? ''}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: AppSpacing.xs),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.end,
                            children: [
                              TextButton(
                                onPressed: isBusy
                                    ? null
                                    : () => _act(id, 'Rejected'),
                                child: Text(
                                  'Decline',
                                  style: TextStyle(color: p.danger),
                                ),
                              ),
                              const SizedBox(width: 6),
                              FButton(
                                onPress: isBusy
                                    ? null
                                    : () => _act(id, 'Approved'),
                                child: const Text('Approve'),
                              ),
                            ],
                          ),
                        ],
                      ),
                    );
                  },
                ),
                const SizedBox(height: AppSpacing.xs),
              ],
          ],
        ),
      ),
    );
  }
}

class _RosterOverrideSheet extends StatefulWidget {
  const _RosterOverrideSheet();

  @override
  State<_RosterOverrideSheet> createState() => _RosterOverrideSheetState();
}

class _RosterOverrideSheetState extends State<_RosterOverrideSheet> {
  final _students = <({String id, String name, String status})>[
    (id: 'CS301-01', name: 'Aarav Sharma', status: 'Present'),
    (id: 'CS301-02', name: 'Priya Menon', status: 'Absent'),
    (id: 'CS301-03', name: 'Rohan Verma', status: 'Late'),
    (id: 'CS301-04', name: 'Ananya Gupta', status: 'Present'),
  ];

  void _cycle(int index) {
    HapticFeedback.selectionClick();
    final current = _students[index];
    final next = switch (current.status) {
      'Present' => 'Late',
      'Late' => 'Absent',
      _ => 'Present',
    };
    setState(() {
      _students[index] = (id: current.id, name: current.name, status: next);
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.lg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Roster Override',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 4),
            Text(
              'Tap a status badge to cycle Present / Late / Absent.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            for (int i = 0; i < _students.length; i++) ...[
              GlassSurface(
                radius: AppRadius.md,
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.sm,
                  vertical: 10,
                ),
                onTap: () => _cycle(i),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _students[i].name,
                            style: Theme.of(context).textTheme.labelLarge,
                          ),
                          Text(
                            _students[i].id,
                            style: AppTypography.mono(
                              color: p.textLow,
                              size: 11,
                            ),
                          ),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: switch (_students[i].status) {
                          'Present' => p.success,
                          'Late' => p.warning,
                          _ => p.danger,
                        }.withValues(alpha: 0.16),
                        borderRadius: AppRadius.pillAll,
                      ),
                      child: Text(
                        _students[i].status.toUpperCase(),
                        style: AppTypography.mono(
                          color: switch (_students[i].status) {
                            'Present' => p.success,
                            'Late' => p.warning,
                            _ => p.danger,
                          },
                          size: 10.5,
                          weight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
            ],
            const SizedBox(height: AppSpacing.xs),
            FButton(
              onPress: () => Navigator.pop(context),
              child: const Text('Done'),
            ),
          ],
        ),
      ),
    );
  }
}
