import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';

/// Persists splash/onboarding completion and per-role setup wizard preferences
/// using the existing `flutter_secure_storage` dependency (no extra package).
class OnboardingController extends ChangeNotifier {
  OnboardingController({
    FlutterSecureStorage? storage,
    bool initialOnboardingComplete = false,
    Set<RoleWorkspace>? initialCompletedSetups,
  }) : _storage = storage,
       _completedOnboarding = initialOnboardingComplete,
       _completedSetups = Set<RoleWorkspace>.from(
         initialCompletedSetups ?? const {},
       );

  final FlutterSecureStorage? _storage;

  static const _onboardingKey = 'smartface_onboarding_done';
  static const _preferredRoleKey = 'smartface_preferred_role';
  static const _roleSetupsKey = 'smartface_role_setups_json';
  static const _notificationsKey = 'smartface_notifications_enabled';

  bool _restored = false;
  bool get isRestored => _restored;

  bool _completedOnboarding;
  bool get hasCompletedOnboarding => _completedOnboarding;

  RoleWorkspace _preferredRole = RoleWorkspace.student;
  RoleWorkspace get preferredRole => _preferredRole;

  bool _notificationsEnabled = true;
  bool get notificationsEnabled => _notificationsEnabled;

  final Set<RoleWorkspace> _completedSetups;
  final Map<RoleWorkspace, Map<String, dynamic>> _rolePreferences = {};

  bool hasCompletedSetup(RoleWorkspace workspace) =>
      _completedSetups.contains(workspace);

  Map<String, dynamic> preferencesFor(RoleWorkspace workspace) =>
      Map.unmodifiable(_rolePreferences[workspace] ?? const {});

  Future<void> restore() async {
    final storage = _storage;
    if (storage == null) {
      _restored = true;
      notifyListeners();
      return;
    }

    try {
      final done = await storage.read(key: _onboardingKey);
      _completedOnboarding = done == '1';

      final roleRaw = await storage.read(key: _preferredRoleKey);
      if (roleRaw != null) {
        _preferredRole = RoleWorkspace.values.firstWhere(
          (r) => r.name == roleRaw,
          orElse: () => RoleWorkspace.student,
        );
      }

      final notifRaw = await storage.read(key: _notificationsKey);
      if (notifRaw != null) _notificationsEnabled = notifRaw != '0';

      final setupsRaw = await storage.read(key: _roleSetupsKey);
      if (setupsRaw != null && setupsRaw.isNotEmpty) {
        final decoded = jsonDecode(setupsRaw);
        if (decoded is Map<String, dynamic>) {
          for (final entry in decoded.entries) {
            final ws = RoleWorkspace.values
                .where((r) => r.name == entry.key)
                .firstOrNull;
            if (ws != null && entry.value is Map<String, dynamic>) {
              _completedSetups.add(ws);
              _rolePreferences[ws] = Map<String, dynamic>.from(
                entry.value as Map<String, dynamic>,
              );
            }
          }
        }
      }
    } catch (_) {
      // Storage unavailable (e.g., restricted test/web context); keep defaults.
    }

    _restored = true;
    notifyListeners();
  }

  void setPreferredRole(RoleWorkspace workspace) {
    if (_preferredRole == workspace) return;
    _preferredRole = workspace;
    _storage?.write(key: _preferredRoleKey, value: workspace.name);
    notifyListeners();
  }

  Future<void> completeOnboarding({RoleWorkspace? preferredRole}) async {
    if (preferredRole != null) _preferredRole = preferredRole;
    _completedOnboarding = true;
    await _persistValue(_onboardingKey, '1');
    await _persistValue(_preferredRoleKey, _preferredRole.name);
    notifyListeners();
  }

  Future<void> completeRoleSetup(
    RoleWorkspace workspace,
    Map<String, dynamic> preferences,
  ) async {
    _completedSetups.add(workspace);
    _rolePreferences[workspace] = Map<String, dynamic>.from(preferences);
    await _persistSetups();
    notifyListeners();
  }

  Future<void> setNotificationsEnabled(bool enabled) async {
    _notificationsEnabled = enabled;
    await _persistValue(_notificationsKey, enabled ? '1' : '0');
    notifyListeners();
  }

  Future<void> resetRoleSetup(RoleWorkspace workspace) async {
    _completedSetups.remove(workspace);
    await _persistSetups();
    notifyListeners();
  }

  Future<void> resetOnboarding() async {
    _completedOnboarding = false;
    await _persistValue(_onboardingKey, '0');
    notifyListeners();
  }

  Future<void> _persistSetups() async {
    final payload = <String, dynamic>{
      for (final ws in _completedSetups) ws.name: _rolePreferences[ws] ?? const {},
    };
    await _persistValue(_roleSetupsKey, jsonEncode(payload));
  }

  Future<void> _persistValue(String key, String value) async {
    final storage = _storage;
    if (storage == null) return;
    try {
      await storage.write(key: key, value: value);
    } catch (_) {
      // Ignore write failures in environments without secure storage.
    }
  }
}
