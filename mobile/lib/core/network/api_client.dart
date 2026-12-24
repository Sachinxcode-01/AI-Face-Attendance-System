import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:smartface_attendance/app/config/app_env.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/state/result.dart';

/// Stateless HTTP JSON client for `/api/v1/*`.
/// - Attaches Bearer JWT + `X-Workspace-Id`
/// - Performs single-flight `401` refresh-token rotation transparently
/// - Normalizes errors without leaking raw server internals
class ApiClient {
  ApiClient({
    required TokenStorage tokenStorage,
    http.Client? httpClient,
    String? baseUrl,
  }) : _tokenStorage = tokenStorage,
       _http = httpClient ?? http.Client(),
       _baseUrl = (baseUrl ?? AppEnv.apiBaseUrl).replaceAll(RegExp(r'/+$'), '');

  final TokenStorage _tokenStorage;
  final http.Client _http;
  final String _baseUrl;

  String get baseUrl => _baseUrl;

  static const Duration _timeout = Duration(seconds: 15);
  Future<bool>? _refreshFuture;

  Future<Result<Map<String, dynamic>>> get(String path) => _send('GET', path);

  Future<Result<Map<String, dynamic>>> post(
    String path, {
    Map<String, dynamic>? body,
    String? bearerOverride,
  }) => _send('POST', path, body: body, bearerOverride: bearerOverride);

  Future<Result<Map<String, dynamic>>> patch(
    String path, {
    Map<String, dynamic>? body,
    String? bearerOverride,
  }) => _send('PATCH', path, body: body, bearerOverride: bearerOverride);

  Future<Result<Map<String, dynamic>>> delete(String path) =>
      _send('DELETE', path);

  Future<Result<Map<String, dynamic>>> _send(
    String method,
    String path, {
    Map<String, dynamic>? body,
    String? bearerOverride,
    bool retried = false,
  }) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final uri = Uri.parse('$_baseUrl$normalizedPath');

    final headers = <String, String>{
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    };

    final token = bearerOverride ?? await _tokenStorage.readAccessToken();
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    if (!normalizedPath.startsWith('${ApiEndpoints.auth}/')) {
      final workspaceId = await _tokenStorage.readWorkspaceId();
      if (workspaceId != null && workspaceId.isNotEmpty) {
        headers['X-Workspace-Id'] = workspaceId;
      }
    }

    try {
      final response = await switch (method) {
        'GET' => _http.get(uri, headers: headers).timeout(_timeout),
        'POST' =>
          _http
              .post(
                uri,
                headers: headers,
                body: body == null ? null : jsonEncode(body),
              )
              .timeout(_timeout),
        'PATCH' =>
          _http
              .patch(
                uri,
                headers: headers,
                body: body == null ? null : jsonEncode(body),
              )
              .timeout(_timeout),
        'DELETE' => _http.delete(uri, headers: headers).timeout(_timeout),
        _ => throw UnsupportedError('HTTP method $method not supported'),
      };

      // Transparent single-flight refresh rotation on 401 for protected routes
      final isAuthCredentialCall =
          normalizedPath.contains('/login') ||
          normalizedPath.contains('/register') ||
          normalizedPath.contains('/token/refresh') ||
          normalizedPath.contains('/mfa/challenge');
      if (response.statusCode == 401 &&
          !retried &&
          bearerOverride == null &&
          !isAuthCredentialCall) {
        final refreshed = await _refreshAccessToken();
        if (refreshed) {
          return _send(method, path, body: body, retried: true);
        }
      }

      final decoded = _tryDecode(response.body);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return Ok(decoded);
      }

      if (response.statusCode == 429) {
        return Err(
          _extractMessage(decoded) ??
              'Too many requests. Please wait a moment and retry.',
          cause: 429,
        );
      }
      if (response.statusCode == 423) {
        return Err(
          _extractMessage(decoded) ??
              'Account temporarily locked due to repeated failed attempts.',
          cause: 423,
        );
      }
      if (response.statusCode == 401) {
        return Err(
          _extractMessage(decoded) ?? 'Session expired. Please sign in again.',
          cause: 401,
        );
      }
      return Err(
        _extractMessage(decoded) ??
            'Request failed (${response.statusCode}). Please try again.',
        cause: response.statusCode,
      );
    } on TimeoutException {
      return const Err('Server timed out. Check your connection and retry.');
    } on SocketException {
      return const Err('Unable to reach server. Check your network.');
    } catch (e) {
      return Err('Unexpected network error.', cause: e);
    }
  }

  Future<bool> _refreshAccessToken() {
    return _refreshFuture ??= () async {
      try {
        final refreshToken = await _tokenStorage.readRefreshToken();
        if (refreshToken == null || refreshToken.isEmpty) return false;
        final uri = Uri.parse('$_baseUrl${ApiEndpoints.auth}/token/refresh');
        final res = await _http
            .post(
              uri,
              headers: const {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
              },
              body: jsonEncode({'refresh_token': refreshToken}),
            )
            .timeout(_timeout);
        if (res.statusCode < 200 || res.statusCode >= 300) return false;
        final decoded = _tryDecode(res.body);
        final nextAccess = decoded['access_token']?.toString() ?? '';
        if (nextAccess.isEmpty) return false;
        final nextRefresh = decoded['refresh_token']?.toString();
        final wsId = decoded['workspace_id']?.toString();
        await _tokenStorage.saveTokens(
          accessToken: nextAccess,
          refreshToken: nextRefresh,
          workspaceId: wsId,
        );
        return true;
      } catch (_) {
        return false;
      } finally {
        _refreshFuture = null;
      }
    }();
  }

  Map<String, dynamic> _tryDecode(String raw) {
    if (raw.trim().isEmpty) return const {};
    try {
      final parsed = jsonDecode(raw);
      if (parsed is Map<String, dynamic>) return parsed;
      return {'items': parsed};
    } catch (_) {
      return const {};
    }
  }

  String? _extractMessage(Map<String, dynamic> json) {
    final msg = json['detail'] ?? json['message'] ?? json['error'];
    if (msg is String && msg.trim().isNotEmpty && msg.length < 240) {
      return msg.trim();
    }
    return null;
  }

  void dispose() => _http.close();
}
