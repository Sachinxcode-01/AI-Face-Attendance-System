import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Encrypted credential storage using Keychain (iOS) / EncryptedSharedPreferences (Android).
class TokenStorage {
  TokenStorage({FlutterSecureStorage? storage})
    : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  static const _accessKey = 'smartface_access_token';
  static const _refreshKey = 'smartface_refresh_token';
  static const _workspaceKey = 'smartface_workspace_id';
  static const _rememberEmailKey = 'smartface_remember_login_email';
  static const _rememberWorkspaceKey = 'smartface_remember_workspace_pref';

  Future<String?> readAccessToken() => _storage.read(key: _accessKey);
  Future<String?> readRefreshToken() => _storage.read(key: _refreshKey);
  Future<String?> readWorkspaceId() => _storage.read(key: _workspaceKey);
  Future<String?> readRememberedEmail() => _storage.read(key: _rememberEmailKey);
  Future<bool> readRememberWorkspacePref() async =>
      (await _storage.read(key: _rememberWorkspaceKey)) == '1';

  Future<void> saveTokens({
    required String accessToken,
    String? refreshToken,
    String? workspaceId,
  }) async {
    await _storage.write(key: _accessKey, value: accessToken);
    if (refreshToken != null && refreshToken.isNotEmpty) {
      await _storage.write(key: _refreshKey, value: refreshToken);
    }
    if (workspaceId != null && workspaceId.isNotEmpty) {
      await _storage.write(key: _workspaceKey, value: workspaceId);
    }
  }

  Future<void> saveRememberedEmail(String? email) async {
    final clean = email?.trim().toLowerCase() ?? '';
    if (clean.isEmpty) {
      await _storage.delete(key: _rememberEmailKey);
    } else {
      await _storage.write(key: _rememberEmailKey, value: clean);
    }
  }

  Future<void> saveRememberWorkspacePref(bool enabled) async {
    await _storage.write(key: _rememberWorkspaceKey, value: enabled ? '1' : '0');
  }

  Future<void> clear() async {
    await Future.wait([
      _storage.delete(key: _accessKey),
      _storage.delete(key: _refreshKey),
      _storage.delete(key: _workspaceKey),
    ]);
  }
}
