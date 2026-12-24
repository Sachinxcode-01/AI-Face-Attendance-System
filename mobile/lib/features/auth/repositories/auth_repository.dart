import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';

/// Auth repository wired to backend `/api/v1/auth/*` endpoints.
class AuthRepository {
  AuthRepository({
    required ApiClient apiClient,
    required TokenStorage tokenStorage,
  }) : _api = apiClient,
       _tokens = tokenStorage;

  final ApiClient _api;
  final TokenStorage _tokens;

  Future<Result<AuthPayload>> login({
    required String email,
    required String password,
  }) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/mobile/login-password',
      body: {
        'email': email.trim().toLowerCase(),
        'password': password,
      },
    );
    return _handleAuthResult(res);
  }

  Future<Result<AuthPayload>> register({
    required String fullName,
    required String email,
    required String password,
    required String role,
  }) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/mobile/register',
      body: {
        'full_name': fullName.trim(),
        'name': fullName.trim(),
        'email': email.trim().toLowerCase(),
        'password': password,
        'role': role,
      },
    );
    return _handleAuthResult(res);
  }

  Future<Result<AuthPayload>> selectWorkspace(String workspaceId) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/workspace/select',
      body: {'workspace_id': workspaceId},
    );
    return _handleAuthResult(res);
  }

  Future<Result<AuthUser>> fetchCurrentUser() async {
    final res = await _api.get('${ApiEndpoints.auth}/me');
    return switch (res) {
      Ok(:final value) => Ok(AuthUser.fromJson(value)),
      Err(:final message, :final cause) => Err(message, cause: cause),
    };
  }

  Future<void> logout() async {
    await _api.post('${ApiEndpoints.auth}/logout');
    await _tokens.clear();
  }

  Future<bool> hasStoredToken() async {
    final token = await _tokens.readAccessToken();
    return token != null && token.isNotEmpty;
  }

  Future<Result<AuthPayload>> _handleAuthResult(
    Result<Map<String, dynamic>> res,
  ) async {
    return switch (res) {
      Ok(:final value) => () async {
        final payload = AuthPayload.fromJson(value);
        if (payload.accessToken.isEmpty) {
          return const Err<AuthPayload>('Invalid authentication response.');
        }
        await _tokens.saveTokens(
          accessToken: payload.accessToken,
          refreshToken: payload.refreshToken,
          workspaceId: payload.activeWorkspace?.id,
        );
        return Ok(payload);
      }(),
      Err(:final message, :final cause) => Err(message, cause: cause),
    };
  }
}
