import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';

/// Complete auth repository mirroring every website auth flow against `/api/v1/auth/*`.
class AuthRepository {
  AuthRepository({
    required ApiClient apiClient,
    required TokenStorage tokenStorage,
  }) : _api = apiClient,
       _tokens = tokenStorage;

  final ApiClient _api;
  final TokenStorage _tokens;

  Future<String?> readRememberedEmail() => _tokens.readRememberedEmail();
  Future<bool> readRememberWorkspacePref() =>
      _tokens.readRememberWorkspacePref();
  Future<void> saveRememberWorkspacePref(bool enabled) =>
      _tokens.saveRememberWorkspacePref(enabled);

  // ── Public Auth Config (Turnstile sitekey & enabled SSO providers) ────────
  Future<Result<AuthConfig>> fetchAuthConfig() async {
    final res = await _api.get('${ApiEndpoints.auth}/config');
    return switch (res) {
      Ok(:final value) => Ok(AuthConfig.fromJson(value)),
      Err(:final message, :final cause) => Err(message, cause: cause),
    };
  }

  // ── Password Login ────────────────────────────────────────────────────────
  Future<Result<AuthPayload>> login({
    required String email,
    required String password,
    bool rememberMe = true,
    bool useLastWorkspace = false,
    String? turnstileToken,
  }) async {
    final cleanEmail = email.trim().toLowerCase();
    await _tokens.saveRememberedEmail(rememberMe ? cleanEmail : null);
    final res = await _api.post(
      '${ApiEndpoints.auth}/mobile/login-password',
      body: {
        'email': cleanEmail,
        'password': password,
        'remember_me': rememberMe,
        if (useLastWorkspace) 'use_last_workspace': true,
        if (turnstileToken != null && turnstileToken.trim().isNotEmpty)
          'cf-turnstile-response': turnstileToken.trim(),
      },
    );
    return _handleAuthResult(res);
  }

  // ── Passwordless Email OTP Login ──────────────────────────────────────────
  Future<Result<String>> sendLoginOtp(String email) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/login-otp/send',
      body: {'email': email.trim().toLowerCase()},
    );
    return _messageResult(res, 'One-time passcode sent to your email.');
  }

  Future<Result<AuthPayload>> verifyLoginOtp({
    required String email,
    required String otp,
  }) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/login-otp/verify',
      body: {
        'email': email.trim().toLowerCase(),
        'otp': otp.trim(),
      },
    );
    return _handleAuthResult(res);
  }

  // ── Registration ──────────────────────────────────────────────────────────
  Future<Result<AuthPayload>> register({
    required String fullName,
    required String email,
    required String password,
    required String confirmPassword,
    String? invitationCode,
    bool termsAccepted = true,
    String? turnstileToken,
  }) async {
    final invite = invitationCode?.trim() ?? '';
    final res = await _api.post(
      '${ApiEndpoints.auth}/mobile/register',
      body: {
        'full_name': fullName.trim(),
        'email': email.trim().toLowerCase(),
        'password': password,
        'confirm_password': confirmPassword,
        if (invite.isNotEmpty) 'invitation_code': invite,
        'terms_accepted': termsAccepted,
        'privacy_acknowledged': termsAccepted,
        if (turnstileToken != null && turnstileToken.trim().isNotEmpty)
          'cf-turnstile-response': turnstileToken.trim(),
      },
    );
    return switch (res) {
      Ok(:final value) => () async {
        final payload = AuthPayload.fromJson(value);
        if (payload.accessToken.isNotEmpty) {
          await _tokens.saveTokens(
            accessToken: payload.accessToken,
            refreshToken: payload.refreshToken,
            workspaceId: payload.activeWorkspace?.id,
          );
        }
        return Ok(payload);
      }(),
      Err(:final message, :final cause) => Err(message, cause: cause),
    };
  }

  // ── Email Verification ────────────────────────────────────────────────────
  Future<Result<String>> sendEmailVerification(String email) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/send-verification',
      body: {'email': email.trim().toLowerCase()},
    );
    return _messageResult(res, 'Verification code dispatched to your email.');
  }

  Future<Result<String>> verifyEmail({
    required String email,
    required String otp,
  }) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/verify-email',
      body: {
        'email': email.trim().toLowerCase(),
        'otp': otp.trim(),
      },
    );
    return _messageResult(res, 'Email verified successfully.');
  }

  // ── Forgot & Reset Password ───────────────────────────────────────────────
  Future<Result<String>> forgotPassword(String email) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/forgot-password',
      body: {'email': email.trim().toLowerCase()},
    );
    return _messageResult(res, 'Reset passcode sent. Check your inbox.');
  }

  Future<Result<String>> resetPassword({
    required String email,
    required String otp,
    required String newPassword,
  }) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/reset-password',
      body: {
        'email': email.trim().toLowerCase(),
        'otp': otp.trim(),
        'new_password': newPassword,
      },
    );
    return _messageResult(res, 'Password updated. Sign in with your new password.');
  }

  // ── Two-Factor Authentication (MFA Challenge) ─────────────────────────────
  Future<Result<AuthPayload>> verifyMfaChallenge({
    required String mfaToken,
    required String code,
  }) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/mfa/challenge',
      body: {
        'mfa_token': mfaToken,
        'code': code.trim(),
      },
    );
    return _handleAuthResult(res);
  }

  // ── Institutional Invitations ─────────────────────────────────────────────
  Future<Result<AuthPayload>> acceptInvitation({
    required String token,
    required String fullName,
    required String password,
  }) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/invitations/accept',
      body: {
        'token': token.trim(),
        'full_name': fullName.trim(),
        'password': password,
      },
    );
    return _handleAuthResult(res);
  }

  // ── Multi-Tenant Workspaces ───────────────────────────────────────────────
  Future<Result<AuthPayload>> fetchWorkspaces() async {
    final res = await _api.get('${ApiEndpoints.auth}/workspaces');
    return switch (res) {
      Ok(:final value) => Ok(AuthPayload.fromJson(value)),
      Err(:final message, :final cause) => Err(message, cause: cause),
    };
  }

  Future<Result<AuthPayload>> selectWorkspace(
    String workspaceId, {
    bool? rememberWorkspace,
    String? mfaCode,
  }) async {
    if (rememberWorkspace != null) {
      await _tokens.saveRememberWorkspacePref(rememberWorkspace);
    }
    final res = await _api.post(
      '${ApiEndpoints.auth}/workspaces/select',
      body: {
        'workspace_id': workspaceId,
        if (rememberWorkspace != null) 'remember_workspace': rememberWorkspace,
        if (mfaCode != null && mfaCode.trim().isNotEmpty)
          'mfa_code': mfaCode.trim(),
      },
    );
    return _handleAuthResult(res);
  }

  // ── Active Sessions & Security ────────────────────────────────────────────
  Future<Result<List<ActiveSessionItem>>> fetchActiveSessions() async {
    final res = await _api.get('${ApiEndpoints.auth}/sessions/active');
    return switch (res) {
      Ok(:final value) => Ok(
        ((value['sessions'] ?? value['items'] ?? const []) as List<dynamic>)
            .whereType<Map<String, dynamic>>()
            .map(ActiveSessionItem.fromJson)
            .toList(growable: false),
      ),
      Err(:final message, :final cause) => Err(message, cause: cause),
    };
  }

  Future<Result<String>> revokeSession(String sessionId) async {
    final res = await _api.delete(
      '${ApiEndpoints.auth}/sessions/${Uri.encodeComponent(sessionId)}',
    );
    return _messageResult(res, 'Session revoked.');
  }

  Future<Result<String>> logoutAllDevices() async {
    final res = await _api.post('${ApiEndpoints.auth}/logout-all');
    await _tokens.clear();
    return _messageResult(res, 'Signed out from all devices.');
  }

  // ── Single-Use OAuth Handoff Exchange ─────────────────────────────────────
  Future<Result<AuthPayload>> exchangeOAuthHandoff(String handoffToken) async {
    final res = await _api.post(
      '${ApiEndpoints.auth}/oauth/exchange',
      body: {'handoff_token': handoffToken.trim()},
    );
    return _handleAuthResult(res);
  }

  // ── OAuth SSO URL Builder ─────────────────────────────────────────────────
  Uri buildOAuthUri(
    OAuthProvider provider, {
    bool mobileClient = false,
    String? redirectOrigin,
  }) {
    final qp = <String, String>{};
    if (mobileClient) {
      qp['client'] = 'mobile';
    } else if (redirectOrigin != null && redirectOrigin.isNotEmpty) {
      qp['redirect_origin'] = redirectOrigin;
    }
    return Uri.parse(
      '${_api.baseUrl}${ApiEndpoints.auth}/${provider.id}',
    ).replace(queryParameters: qp.isEmpty ? null : qp);
  }

  // ── Session Restore & Logout ──────────────────────────────────────────────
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

  // ── Helpers ───────────────────────────────────────────────────────────────
  Result<String> _messageResult(
    Result<Map<String, dynamic>> res,
    String fallback,
  ) {
    return switch (res) {
      Ok(:final value) => Ok((value['message'] ?? fallback).toString()),
      Err(:final message, :final cause) => Err(message, cause: cause),
    };
  }

  Future<Result<AuthPayload>> _handleAuthResult(
    Result<Map<String, dynamic>> res,
  ) async {
    return switch (res) {
      Ok(:final value) => () async {
        final payload = AuthPayload.fromJson(value);
        if (payload.mfaRequired && (payload.mfaToken?.isNotEmpty ?? false)) {
          return Ok(payload);
        }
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
