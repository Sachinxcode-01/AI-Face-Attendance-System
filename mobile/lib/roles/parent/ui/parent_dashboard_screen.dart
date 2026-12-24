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

/// Live Parent Dashboard wired to `GET /api/v1/parent/children`.
class ParentDashboardView extends StatefulWidget {
  const ParentDashboardView({super.key});

  @override
  State<ParentDashboardView> createState() => _ParentDashboardViewState();
}

class _ParentDashboardViewState extends State<ParentDashboardView> {
  bool _loading = true;
  List<Map<String, dynamic>> _wards = const [];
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
        _wards = const [
          {
            'name': 'Aarav Sharma',
            'email': 'aarav.sharma@smartface.local',
            'status': 'Present today · 09:02 AM',
            'attendance_percentage': 96.0,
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
      '${ApiEndpoints.parent}/children',
    );
    if (!mounted) return;
    switch (res) {
      case Ok(:final value):
        final list =
            (value['children'] ?? value['items'] ?? const []) as List<dynamic>;
        setState(() {
          _wards = list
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
        if (_wards.isEmpty)
          GlassSurface(
            child: Text(
              'No wards linked yet. Use your student invite code to link an account.',
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          )
        else
          for (final ward in _wards) ...[
            GlassSurface(
              elevated: true,
              borderColor: p.success.withValues(alpha: 0.3),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      GFAvatar(
                        size: GFSize.SMALL,
                        backgroundColor: p.success.withValues(alpha: 0.16),
                        child: Icon(
                          LucideIcons.graduationCap,
                          size: 18,
                          color: p.success,
                        ),
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (ward['name'] ?? ward['full_name'] ?? 'Ward')
                                  .toString(),
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            Text(
                              (ward['status'] ?? ward['email'] ?? '')
                                  .toString(),
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      FBadge(child: const Text('LINKED')),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    '${((ward['attendance_percentage'] ?? 90) as num).toStringAsFixed(1)}%',
                    style: AppTypography.mono(color: p.textHi, size: 28),
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  GFProgressBar(
                    percentage:
                        (((ward['attendance_percentage'] ?? 90) as num)
                                    .toDouble() /
                                100)
                            .clamp(0.0, 1.0),
                    lineHeight: 8,
                    radius: 99,
                    backgroundColor: p.hairline,
                    progressBarColor: p.success,
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
          ],
        const SizedBox(height: AppSpacing.xs),
        FButton(
          variant: FButtonVariant.secondary,
          prefix: const Icon(LucideIcons.link2, size: 16),
          onPress: () => _showLinkWardDialog(context),
          child: const Flexible(
            child: Text(
              'Link Ward Invite Code',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _showLinkWardDialog(BuildContext context) async {
    final codeCtrl = TextEditingController();
    final p = AppPalette.of(context);
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => Padding(
        padding: EdgeInsets.fromLTRB(
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.md,
          AppSpacing.lg + MediaQuery.viewInsetsOf(ctx).bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Link Student Ward',
              style: Theme.of(ctx).textTheme.titleLarge,
            ),
            const SizedBox(height: 6),
            Text(
              'Enter the invite code shared from your ward’s student portal.',
              style: Theme.of(ctx).textTheme.bodySmall,
            ),
            const SizedBox(height: AppSpacing.sm),
            TextField(
              controller: codeCtrl,
              style: AppTypography.mono(color: p.textHi, size: 14),
              decoration: InputDecoration(
                hintText: 'e.g. WARD-8492',
                hintStyle: TextStyle(color: p.textLow),
                filled: true,
                fillColor: p.panel,
                enabledBorder: OutlineInputBorder(
                  borderRadius: AppRadius.smAll,
                  borderSide: BorderSide(color: p.hairlineStrong),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: AppRadius.smAll,
                  borderSide: BorderSide(color: p.accent, width: 1.4),
                ),
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            FButton(
              onPress: () {
                final code = codeCtrl.text.trim();
                if (code.length < 4) return;
                HapticFeedback.lightImpact();
                Navigator.pop(ctx);
                if (context.read<SessionController>().isDemoMode) {
                  setState(() {
                    _wards = [
                      ..._wards,
                      {
                        'name': 'Linked Ward ($code)',
                        'status': 'Pending verification · Demo preview',
                        'attendance_percentage': 91.5,
                      },
                    ];
                  });
                }
              },
              child: const Text('Link Ward'),
            ),
          ],
        ),
      ),
    );
    codeCtrl.dispose();
  }
}
