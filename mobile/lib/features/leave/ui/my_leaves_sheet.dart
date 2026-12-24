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
import 'package:smartface_attendance/features/leave/ui/leave_apply_sheet.dart';

/// Displays submitted leave requests (`GET /api/v1/leave/student/:email`)
/// and supports withdrawing pending requests (`PATCH /api/v1/leave/:id/withdraw`).
Future<void> showMyLeavesSheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _MyLeavesSheet(),
  );
}

class _MyLeavesSheet extends StatefulWidget {
  const _MyLeavesSheet();

  @override
  State<_MyLeavesSheet> createState() => _MyLeavesSheetState();
}

class _MyLeavesSheetState extends State<_MyLeavesSheet> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _leaves = [];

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
        _leaves = [
          {
            'id': 'demo-lv-1',
            'type': 'medical',
            'reason': 'Dental checkup',
            'start_date': '2026-12-26',
            'status': 'Pending',
          },
          {
            'id': 'demo-lv-2',
            'type': 'academic',
            'reason': 'IEEE Workshop',
            'start_date': '2026-12-18',
            'status': 'Approved',
          },
        ];
      });
      return;
    }

    final email = session.user?.email ?? '';
    if (email.isEmpty) {
      setState(() => _loading = false);
      return;
    }
    final res = await context.read<ApiClient>().get(
      '${ApiEndpoints.leave}/student/${Uri.encodeComponent(email)}',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final raw =
            (value['leaves'] ?? value['items'] ?? const []) as List<dynamic>;
        setState(() {
          _leaves = raw
              .whereType<Map<String, dynamic>>()
              .map(Map<String, dynamic>.from)
              .toList();
          _loading = false;
        });
      case Err(:final message):
        setState(() {
          _error = message;
          _loading = false;
        });
    }
  }

  Future<void> _withdraw(String id) async {
    HapticFeedback.lightImpact();
    if (!context.read<SessionController>().isDemoMode) {
      final res = await context.read<ApiClient>().patch(
        '${ApiEndpoints.leave}/$id/withdraw',
      );
      if (!mounted) return;
      if (res case Err(:final message)) {
        setState(() => _error = message);
        return;
      }
    }
    if (!mounted) return;
    setState(() {
      _leaves = _leaves.map((item) {
        if ((item['_id'] ?? item['id'])?.toString() == id) {
          return {...item, 'status': 'Withdrawn'};
        }
        return item;
      }).toList();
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
                Text(
                  'My Leave Requests',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const Spacer(),
                TextButton.icon(
                  onPressed: () {
                    Navigator.pop(context);
                    showLeaveApplySheet(context);
                  },
                  icon: const Icon(LucideIcons.plus, size: 15),
                  label: const Text('New'),
                ),
              ],
            ),
            if (_error != null) ...[
              const SizedBox(height: AppSpacing.xs),
              Text(_error!, style: TextStyle(fontSize: 12, color: p.danger)),
            ],
            const SizedBox(height: AppSpacing.sm),
            if (_loading)
              const AppSkeletonBox(height: 68, radius: AppRadius.sm)
            else if (_leaves.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
                child: Text(
                  'No leave requests submitted yet.',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
              )
            else
              for (final lv in _leaves.take(6)) ...[
                Builder(
                  builder: (context) {
                    final id = (lv['_id'] ?? lv['id'] ?? '').toString();
                    final status = (lv['status'] ?? 'Pending').toString();
                    final isPending = status.toLowerCase() == 'pending';
                    final badgeColor = switch (status.toLowerCase()) {
                      'approved' => p.success,
                      'rejected' || 'withdrawn' => p.danger,
                      _ => p.warning,
                    };
                    return GlassSurface(
                      radius: AppRadius.md,
                      padding: const EdgeInsets.all(AppSpacing.sm),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  (lv['reason'] ?? 'Leave request').toString(),
                                  style: Theme.of(context).textTheme.labelLarge,
                                ),
                                Text(
                                  '${(lv['type'] ?? 'general').toString().toUpperCase()} · ${lv['start_date'] ?? ''}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 4,
                                ),
                                decoration: BoxDecoration(
                                  color: badgeColor.withValues(alpha: 0.16),
                                  borderRadius: AppRadius.pillAll,
                                ),
                                child: Text(
                                  status.toUpperCase(),
                                  style: AppTypography.mono(
                                    color: badgeColor,
                                    size: 10,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              if (isPending)
                                TextButton(
                                  onPressed: () => _withdraw(id),
                                  style: TextButton.styleFrom(
                                    padding: EdgeInsets.zero,
                                    minimumSize: const Size(0, 28),
                                    tapTargetSize:
                                        MaterialTapTargetSize.shrinkWrap,
                                  ),
                                  child: Text(
                                    'Withdraw',
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      color: p.danger,
                                    ),
                                  ),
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
            const SizedBox(height: AppSpacing.xs),
            FButton(
              variant: FButtonVariant.secondary,
              onPress: () => Navigator.pop(context),
              child: const Text('Close'),
            ),
          ],
        ),
      ),
    );
  }
}
