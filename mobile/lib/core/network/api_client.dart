import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:smartface_attendance/app/config/app_env.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/core/state/result.dart';

/// Stateless HTTP JSON client for `/api/v1/*`.
/// Automatically attaches Bearer JWT + X-Workspace-Id and normalizes errors
/// without exposing internal server details.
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

  static const Duration _timeout = Duration(seconds: 15);

  Future<Result<Map<String, dynamic>>> get(String path) =>
      _send('GET', path);

  Future<Result<Map<String, dynamic>>> post(
    String path, {
    Map<String, dynamic>? body,
  }) => _send('POST', path, body: body);

  Future<Result<Map<String, dynamic>>> _send(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final uri = Uri.parse('$_baseUrl$normalizedPath');

    final headers = <String, String>{
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    };

    final token = await _tokenStorage.readAccessToken();
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    final workspaceId = await _tokenStorage.readWorkspaceId();
    if (workspaceId != null && workspaceId.isNotEmpty) {
      headers['X-Workspace-Id'] = workspaceId;
    }

    try {
      final response = switch (method) {
        'GET' => await _http.get(uri, headers: headers).timeout(_timeout),
        'POST' =>
          await _http
              .post(
                uri,
                headers: headers,
                body: body == null ? null : jsonEncode(body),
              )
              .timeout(_timeout),
        _ => throw UnsupportedError('HTTP method $method not supported'),
      };

      final decoded = _tryDecode(response.body);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        return Ok(decoded);
      }

      if (response.statusCode == 429) {
        return const Err('Too many requests. Please wait a moment and retry.');
      }
      if (response.statusCode == 401) {
        return Err(
          _extractMessage(decoded) ?? 'Session expired. Please sign in again.',
        );
      }
      return Err(
        _extractMessage(decoded) ??
            'Request failed (${response.statusCode}). Please try again.',
      );
    } on TimeoutException {
      return const Err('Server timed out. Check your connection and retry.');
    } on SocketException {
      return const Err('Unable to reach server. Check your network.');
    } catch (e) {
      return Err('Unexpected network error.', cause: e);
    }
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
    if (msg is String && msg.trim().isNotEmpty && msg.length < 220) {
      return msg.trim();
    }
    return null;
  }

  void dispose() => _http.close();
}
