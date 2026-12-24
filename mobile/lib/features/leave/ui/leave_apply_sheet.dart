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

/// Opens a compact leave request modal wired to `POST /api/v1/leave/apply`.
Future<void> showLeaveApplySheet(BuildContext context) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => const _LeaveApplySheet(),
  );
}

class _LeaveApplySheet extends StatefulWidget {
  const _LeaveApplySheet();

  @override
  State<_LeaveApplySheet> createState() => _LeaveApplySheetState();
}

class _LeaveApplySheetState extends State<_LeaveApplySheet> {
  final _reasonCtrl = TextEditingController();
  String _type = 'medical';
  bool _submitting = false;
  String? _feedback;
  bool _isError = false;

  static const _types = ['medical', 'personal', 'academic'];

  @override
  void dispose() {
    _reasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final reason = _reasonCtrl.text.trim();
    if (reason.length < 6) {
      setState(() {
        _feedback = 'Provide a brief reason (at least 6 characters).';
        _isError = true;
      });
      return;
    }
    HapticFeedback.lightImpact();
    final session = context.read<SessionController>();
    if (session.isDemoMode) {
      Navigator.pop(context);
      return;
    }

    setState(() {
      _submitting = true;
      _feedback = null;
    });
    final now = DateTime.now().toIso8601String().split('T').first;
    final res = await context.read<ApiClient>().post(
      '${ApiEndpoints.leave}/apply',
      body: {
        'type': _type,
        'reason': reason,
        'start_date': now,
        'end_date': now,
      },
    );
    if (!mounted) return;
    switch (res) {
      case Ok():
        Navigator.pop(context);
      case Err(:final message):
        setState(() {
          _submitting = false;
          _feedback = message;
          _isError = true;
        });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final inset = MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.lg + inset,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Apply for Leave',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              for (final t in _types) ...[
                Expanded(
                  child: InkWell(
                    borderRadius: AppRadius.smAll,
                    onTap: () => setState(() => _type = t),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 9),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: _type == t ? p.accentSoft : p.surface,
                        borderRadius: AppRadius.smAll,
                        border: Border.all(
                          color: _type == t ? p.accent : p.hairline,
                        ),
                      ),
                      child: Text(
                        t[0].toUpperCase() + t.substring(1),
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: _type == t ? p.accent : p.textMid,
                        ),
                      ),
                    ),
                  ),
                ),
                if (t != _types.last) const SizedBox(width: AppSpacing.xs),
              ],
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          TextField(
            controller: _reasonCtrl,
            maxLines: 3,
            style: TextStyle(color: p.textHi),
            decoration: InputDecoration(
              hintText: 'Reason for absence…',
              hintStyle: TextStyle(color: p.textLow),
              filled: true,
              fillColor: p.surface,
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
          if (_feedback != null) ...[
            const SizedBox(height: AppSpacing.xs),
            Text(
              _feedback!,
              style: TextStyle(
                fontSize: 12,
                color: _isError ? p.danger : p.success,
              ),
            ),
          ],
          const SizedBox(height: AppSpacing.md),
          FButton(
            onPress: _submitting ? null : _submit,
            prefix: const Icon(LucideIcons.send, size: 15),
            child: Text(_submitting ? 'Submitting…' : 'Submit Leave Request'),
          ),
        ],
      ),
    );
  }
}
