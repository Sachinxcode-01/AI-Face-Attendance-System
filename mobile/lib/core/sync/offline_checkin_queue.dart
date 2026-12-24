import 'package:flutter/foundation.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/state/result.dart';

class QueuedCheckIn {
  const QueuedCheckIn({
    required this.token,
    required this.queuedAt,
  });

  final String token;
  final DateTime queuedAt;
}

/// Lightweight offline check-in queue so attendance scans aren't lost on flaky
/// campus Wi-Fi.
/// shortcut: in-memory queue resets on app kill, upgrade to Hive/SQLite when adding background sync worker.
class OfflineCheckInQueue extends ChangeNotifier {
  final List<QueuedCheckIn> _pending = [];
  bool _flushing = false;

  List<QueuedCheckIn> get pending => List.unmodifiable(_pending);
  int get count => _pending.length;
  bool get isFlushing => _flushing;

  void enqueue(String token) {
    final trimmed = token.trim();
    if (trimmed.isEmpty) return;
    _pending.add(QueuedCheckIn(token: trimmed, queuedAt: DateTime.now()));
    notifyListeners();
  }

  /// Attempts to flush queued check-ins sequentially. Keeps failed items queued.
  Future<int> flush(ApiClient api) async {
    if (_flushing || _pending.isEmpty) return 0;
    _flushing = true;
    notifyListeners();

    var synced = 0;
    final remaining = <QueuedCheckIn>[];
    for (final item in _pending) {
      final res = await api.post(
        '${ApiEndpoints.attendance}/mark-qr',
        body: {
          'token': item.token,
          'qr_code': item.token,
          'queued_at': item.queuedAt.toIso8601String(),
        },
      );
      if (res is Ok) {
        synced++;
      } else {
        remaining.add(item);
      }
    }

    _pending
      ..clear()
      ..addAll(remaining);
    _flushing = false;
    notifyListeners();
    return synced;
  }

  void clear() {
    if (_pending.isEmpty) return;
    _pending.clear();
    notifyListeners();
  }
}
