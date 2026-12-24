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

/// Check-In Hub supporting:
/// - Guided Biometric Face Scan preview + Demo verification
/// - Rotating QR token entry wired to `POST /api/v1/attendance/mark-qr`
/// - Offline queue sync + recent check-in activity list
class AttendanceScanScreen extends StatefulWidget {
  const AttendanceScanScreen({super.key});

  @override
  State<AttendanceScanScreen> createState() => _AttendanceScanScreenState();
}

class _AttendanceScanScreenState extends State<AttendanceScanScreen> {
  final _codeCtrl = TextEditingController();
  bool _submitting = false;
  bool _scanningFace = false;
  String? _statusMessage;
  bool _isError = false;
  final List<({String label, String time, String method})> _recentLogs = [
    (label: 'Operating Systems · CS301', time: '09:02 AM', method: 'FACE'),
    (label: 'Computer Networks · CS304', time: 'Yesterday', method: 'QR'),
  ];

  @override
  void dispose() {
    _codeCtrl.dispose();
    super.dispose();
  }

  Future<void> _simulateFaceCheckIn() async {
    HapticFeedback.lightImpact();
    final session = context.read<SessionController>();
    if (!session.isDemoMode) {
      setState(() {
        _statusMessage =
            'Live camera plugin is not bundled in this build yet. Use the rotating QR code below.';
        _isError = false;
      });
      return;
    }

    setState(() {
      _scanningFace = true;
      _statusMessage = 'Checking liveness…';
      _isError = false;
    });
    await Future<void>.delayed(const Duration(milliseconds: 550));
    if (!mounted) return;
    setState(() {
      _scanningFace = false;
      _statusMessage = 'Face verified (liveness passed). Attendance marked.';
      _isError = false;
      _recentLogs.insert(
        0,
        (label: 'Demo Live Class', time: 'Just now', method: 'FACE'),
      );
    });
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
        _recentLogs.insert(
          0,
          (label: 'Token $code', time: 'Just now', method: 'QR'),
        );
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
          _recentLogs.insert(
            0,
            (label: 'Token $code', time: 'Just now', method: 'QR'),
          );
          _codeCtrl.clear();
        case Err(:final message):
          queue.enqueue(code);
          _statusMessage = '$message Queued offline (${queue.count} pending).';
          _isError = true;
          _codeCtrl.clear();
      }
    });
  }

  Future<void> _syncQueue() async {
    final queue = context.read<OfflineCheckInQueue>();
    final api = context.read<ApiClient>();
    final synced = await queue.flush(api);
    if (!mounted) return;
    setState(() {
      if (synced > 0) {
        _statusMessage = 'Synced $synced queued check-in(s).';
        _isError = false;
      } else {
        _statusMessage =
            'Sync failed. ${queue.count} check-in(s) still queued offline.';
        _isError = true;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final queue = context.watch<OfflineCheckInQueue>();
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
            if (queue.count > 0) ...[
              GlassSurface(
                borderColor: p.warning.withValues(alpha: 0.45),
                child: Row(
                  children: [
                    Icon(LucideIcons.cloudOff, size: 18, color: p.warning),
                    const SizedBox(width: AppSpacing.xs),
                    Expanded(
                      child: Text(
                        '${queue.count} check-in(s) queued offline',
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: p.textHi,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: queue.isFlushing ? null : _syncQueue,
                      child: Text(queue.isFlushing ? 'Syncing…' : 'Sync Now'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),
            ],
            // Guided biometric face scan card
            GlassSurface(
              elevated: true,
              borderColor: p.accent.withValues(alpha: 0.32),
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
                              'Anti-spoof liveness check-in preview.',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                      FBadge(child: Text(_scanningFace ? 'SCAN' : 'READY')),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.md),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    children: [
                      for (final tip in const [
                        (LucideIcons.sun, 'Good lighting'),
                        (LucideIcons.focus, 'Center face'),
                        (LucideIcons.eye, 'Blink check'),
                      ])
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: p.panel,
                            borderRadius: AppRadius.pillAll,
                            border: Border.all(color: p.hairline),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(tip.$1, size: 12, color: p.accent2),
                              const SizedBox(width: 5),
                              Text(
                                tip.$2,
                                style: TextStyle(
                                  fontSize: 11.5,
                                  color: p.textMid,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  FButton(
                    onPress: _scanningFace ? null : _simulateFaceCheckIn,
                    prefix: _scanningFace
                        ? const SizedBox(
                            width: 15,
                            height: 15,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(LucideIcons.scanFace, size: 16),
                    child: Flexible(
                      child: Text(
                        _scanningFace ? 'Verifying…' : 'Face Check-In',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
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
                      Expanded(
                        child: Text(
                          'Rotating QR Code Check-In',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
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
            const SizedBox(height: AppSpacing.md),
            Text(
              'Recent Activity',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: AppSpacing.xs),
            for (final log in _recentLogs.take(4)) ...[
              GlassSurface(
                radius: AppRadius.md,
                padding: const EdgeInsets.all(AppSpacing.sm),
                child: Row(
                  children: [
                    Icon(
                      log.method == 'FACE'
                          ? LucideIcons.scanFace
                          : LucideIcons.qrCode,
                      size: 16,
                      color: log.method == 'FACE' ? p.accent : p.accent2,
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            log.label,
                            style: Theme.of(context).textTheme.labelLarge,
                          ),
                          Text(
                            log.time,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                    FBadge(
                      variant: FBadgeVariant.secondary,
                      child: Text(log.method),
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
