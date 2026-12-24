import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/core/sync/offline_checkin_queue.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';

/// Phase 2 Check-In Hub supporting QR token entry & Face Check-In preview.
/// Live camera stream (`camera`/`mobile_scanner`) lands in Phase 3.
class AttendanceScanScreen extends StatefulWidget {
  const AttendanceScanScreen({super.key});

  @override
  State<AttendanceScanScreen> createState() => _AttendanceScanScreenState();
}

class _AttendanceScanScreenState extends State<AttendanceScanScreen> {
  final _codeCtrl = TextEditingController();
  bool _submitting = false;
  String? _statusMessage;
  bool _isError = false;

  @override
  void dispose() {
    _codeCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitQrCode() async {
    final code = _codeCtrl.text.trim();
    if (code.length < 4) {
      setState(() {
        _statusMessage = 'Enter a valid session QR token (at least 4 chars).';
        _isError = true;
      });
      return;
    }
    HapticFeedback.lightImpact();
    final session = context.read<SessionController>();
    if (session.isDemoMode) {
      setState(() {
        _statusMessage = 'Demo check-in recorded for token "$code".';
        _isError = false;
      });
      _codeCtrl.clear();
      return;
    }

    setState(() {
      _submitting = true;
      _statusMessage = null;
    });
    final api = context.read<ApiClient>();
    final queue = context.read<OfflineCheckInQueue>();
    final res = await api.post(
      '${ApiEndpoints.attendance}/mark-qr',
      body: {'token': code, 'qr_code': code},
    );
    if (!mounted) return;
    setState(() {
      _submitting = false;
      switch (res) {
        case Ok():
          _statusMessage = 'Attendance marked successfully.';
          _isError = false;
          _codeCtrl.clear();
        case Err(:final message):
          queue.enqueue(code);
          _statusMessage = '$message Queued offline (${queue.count} pending).';
          _isError = true;
          _codeCtrl.clear();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Scaffold(
      backgroundColor: p.bg0,
      appBar: AppBar(title: const Text('Attendance Check-In')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.xs,
            AppSpacing.md,
            112,
          ),
          children: [
            GlassSurface(
              elevated: true,
              borderColor: p.accent.withValues(alpha: 0.3),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          color: p.accentSoft,
                          borderRadius: AppRadius.smAll,
                        ),
                        child: Icon(
                          LucideIcons.scanFace,
                          size: 22,
                          color: p.accent,
                        ),
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'Biometric Face Scan',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            Text(
                              'Anti-spoof liveness camera connects in Phase 3.',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      FBadge(child: const Text('PHASE 3')),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: AppSpacing.md),
            GlassSurface(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(LucideIcons.qrCode, size: 18, color: p.accent2),
                      const SizedBox(width: AppSpacing.xs),
                      Text(
                        'Rotating QR Code Check-In',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    'Enter the active code shown on the faculty projector.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  TextField(
                    controller: _codeCtrl,
                    style: AppTypography.mono(color: p.textHi, size: 15),
                    decoration: InputDecoration(
                      hintText: 'e.g. SF-2026-AB12',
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
                  const SizedBox(height: AppSpacing.sm),
                  FButton(
                    onPress: _submitting ? null : _submitQrCode,
                    prefix: const Icon(LucideIcons.check, size: 16),
                    child: Text(_submitting ? 'Verifying…' : 'Mark Present'),
                  ),
                  if (_statusMessage != null) ...[
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      _statusMessage!,
                      style: TextStyle(
                        fontSize: 12.5,
                        color: _isError ? p.danger : p.success,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
