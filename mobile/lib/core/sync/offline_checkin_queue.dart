import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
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

  Map<String, dynamic> toJson() => {
    'token': token,
    'queued_at': queuedAt.toIso8601String(),
  };

  static QueuedCheckIn? fromJson(Object? raw) {
    if (raw is! Map<String, dynamic>) return null;
    final token = (raw['token'] ?? '').toString().trim();
    final ts = DateTime.tryParse((raw['queued_at'] ?? '').toString());
    if (token.isEmpty || ts == null) return null;
    return QueuedCheckIn(token: token, queuedAt: ts);
  }
}

/// Durable encrypted offline check-in queue so QR attendance scans survive
/// app restarts on flaky campus Wi-Fi.
class OfflineCheckInQueue extends ChangeNotifier {
  OfflineCheckInQueue({FlutterSecureStorage? storage}) : _storage = storage;

  final FlutterSecureStorage? _storage;
  static const String _storageKey = 'smartface_offline_checkin_queue_v1';

  final List<QueuedCheckIn> _pending = [];
  bool _flushing = false;

  List<QueuedCheckIn> get pending => List.unmodifiable(_pending);
  int get count => _pending.length;
  bool get isFlushing => _flushing;

  Future<void> restore() async {
    final storage = _storage;
    if (storage == null) return;
    try {
      final raw = await storage.read(key: _storageKey);
      if (raw == null || raw.isEmpty) return;
      final decoded = jsonDecode(raw);
      if (decoded is! List) return;
      _pending
        ..clear()
        ..addAll(decoded.map(QueuedCheckIn.fromJson).whereType<QueuedCheckIn>());
      notifyListeners();
    } catch (e) {
      debugPrint('[OfflineCheckInQueue] restore skipped: $e');
    }
  }

  void enqueue(String token) {
    final trimmed = token.trim();
    if (trimmed.isEmpty) return;
    _pending.add(QueuedCheckIn(token: trimmed, queuedAt: DateTime.now()));
    _persist();
    notifyListeners();
  }

  /// Attempts to flush queued check-ins sequentially. Keeps failed items and
  /// any items enqueued concurrently while the flush is in flight.
  Future<int> flush(ApiClient api) async {
    if (_flushing || _pending.isEmpty) return 0;
    _flushing = true;
    notifyListeners();

    final snapshot = List<QueuedCheckIn>.from(_pending);
    final syncedItems = <QueuedCheckIn>{};
    for (final item in snapshot) {
      final res = await api.post(
        '${ApiEndpoints.attendance}/mark-qr',
        body: item.toJson()..['qr_code'] = item.token,
      );
      if (res is Ok) {
        syncedItems.add(item);
      }
    }

    _pending.removeWhere(syncedItems.contains);
    _flushing = false;
    await _persist();
    notifyListeners();
    return syncedItems.length;
  }

  void clear() {
    if (_pending.isEmpty) return;
    _pending.clear();
    _persist();
    notifyListeners();
  }

  Future<void> _persist() async {
    final storage = _storage;
    if (storage == null) return;
    try {
      if (_pending.isEmpty) {
        await storage.delete(key: _storageKey);
      } else {
        final encoded = jsonEncode(_pending.map((e) => e.toJson()).toList());
        await storage.write(key: _storageKey, value: encoded);
      }
    } catch (e) {
      debugPrint('[OfflineCheckInQueue] persist failed: $e');
    }
  }
}
