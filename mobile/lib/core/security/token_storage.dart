import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Encrypted credential storage using Keychain (iOS) / EncryptedSharedPreferences (Android).
class TokenStorage {
  TokenStorage({FlutterSecureStorage? storage})
    : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  static const _accessKey = 'smartface_access_token';
  static const _refreshKey = 'smartface_refresh_token';
  static const _workspaceKey = 'smartface_workspace_id';

  Future<String?> readAccessToken() => _storage.read(key: _accessKey);
  Future<String?> readRefreshToken() => _storage.read(key: _refreshKey);
  Future<String?> readWorkspaceId() => _storage.read(key: _workspaceKey);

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

  Future<void> clear() async {
    await Future.wait([
      _storage.delete(key: _accessKey),
      _storage.delete(key: _refreshKey),
      _storage.delete(key: _workspaceKey),
    ]);
  }
}
