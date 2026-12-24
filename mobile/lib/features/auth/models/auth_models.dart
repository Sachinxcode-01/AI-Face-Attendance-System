import 'package:smartface_attendance/core/constants/user_role.dart';

/// Supported OAuth SSO providers matching backend/api/src/routes/auth.js.
enum OAuthProvider { google, github, linkedin }

extension OAuthProviderX on OAuthProvider {
  String get id => name;

  String get label => switch (this) {
    OAuthProvider.google => 'Continue with Google',
    OAuthProvider.github => 'Continue with GitHub',
    OAuthProvider.linkedin => 'Continue with LinkedIn',
  };

  String get shortLabel => switch (this) {
    OAuthProvider.google => 'Google',
    OAuthProvider.github => 'GitHub',
    OAuthProvider.linkedin => 'LinkedIn',
  };
}

/// Immutable authenticated user model mapped from backend auth responses.
class AuthUser {
  const AuthUser({
    required this.id,
    required this.name,
    required this.email,
    required this.role,
    this.collegeId,
    this.workspaceId,
    this.avatarUrl,
    this.emailVerified = false,
    this.mfaEnabled = false,
    this.biometricRegistered = false,
  });

  final String id;
  final String name;
  final String email;
  final UserRole role;
  final String? collegeId;
  final String? workspaceId;
  final String? avatarUrl;
  final bool emailVerified;
  final bool mfaEnabled;
  final bool biometricRegistered;

  String get initials {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty);
    final list = parts.toList();
    if (list.isEmpty) return 'SF';
    if (list.length == 1) return list.first.substring(0, 1).toUpperCase();
    return (list.first[0] + list.last[0]).toUpperCase();
  }

  factory AuthUser.fromJson(
    Map<String, dynamic> json, {
    String? fallbackRole,
  }) {
    final data = json['data'] is Map<String, dynamic>
        ? json['data'] as Map<String, dynamic>
        : const <String, dynamic>{};
    final userMap = data['user'] is Map<String, dynamic>
        ? data['user'] as Map<String, dynamic>
        : (json['user'] is Map<String, dynamic>
              ? json['user'] as Map<String, dynamic>
              : json);

    return AuthUser(
      id: (userMap['id'] ?? userMap['_id'] ?? '').toString(),
      name: (userMap['full_name'] ?? userMap['name'] ?? json['name'] ?? 'User')
          .toString(),
      email: (userMap['email'] ?? json['email'] ?? '').toString(),
      role: UserRoleX.fromApi(
        (userMap['role'] ?? json['role'] ?? fallbackRole)?.toString(),
      ),
      collegeId: (userMap['college_id'] ?? json['college_id'])?.toString(),
      workspaceId: (userMap['workspace_id'])?.toString(),
      avatarUrl:
          (userMap['avatar_url'] ??
                  userMap['profilePhotoUrl'] ??
                  json['avatar_url'])
              ?.toString(),
      emailVerified:
          (userMap['email_verified'] ?? json['email_verified']) == true,
      mfaEnabled: (userMap['mfa_enabled'] ?? json['mfa_enabled']) == true,
      biometricRegistered:
          (userMap['biometric_registered'] ?? json['biometric_registered']) ==
          true,
    );
  }
}

/// Multi-tenant workspace option returned by backend access-control services.
class AuthWorkspace {
  const AuthWorkspace({
    required this.id,
    required this.name,
    required this.role,
    this.institutionName,
  });

  final String id;
  final String name;
  final UserRole role;
  final String? institutionName;

  factory AuthWorkspace.fromJson(Map<String, dynamic> json) {
    final inst = json['institution'];
    final instName = inst is Map<String, dynamic>
        ? inst['name']?.toString()
        : json['institution_name']?.toString();
    return AuthWorkspace(
      id: (json['id'] ?? json['workspace_id'] ?? '').toString(),
      name: (json['name'] ?? instName ?? 'Campus Workspace').toString(),
      role: UserRoleX.fromApi(json['role']?.toString()),
      institutionName: instName,
    );
  }
}

/// Active device session returned by `GET /api/v1/auth/sessions/active`.
class ActiveSessionItem {
  const ActiveSessionItem({
    required this.id,
    required this.deviceLabel,
    this.ipAddress,
    this.authMethod,
    this.lastActive,
    this.isCurrent = false,
  });

  final String id;
  final String deviceLabel;
  final String? ipAddress;
  final String? authMethod;
  final DateTime? lastActive;
  final bool isCurrent;

  factory ActiveSessionItem.fromJson(Map<String, dynamic> json) {
    final ua = (json['user_agent'] ?? json['device'] ?? 'Active Device')
        .toString();
    final shortDevice = ua.length > 42 ? '${ua.substring(0, 42)}…' : ua;
    return ActiveSessionItem(
      id: (json['id'] ?? json['_id'] ?? '').toString(),
      deviceLabel: shortDevice,
      ipAddress: json['ip_address']?.toString(),
      authMethod: json['auth_method']?.toString(),
      lastActive: DateTime.tryParse(
        (json['last_active'] ?? json['updated_at'] ?? json['created_at'] ?? '')
            .toString(),
      ),
      isCurrent: json['is_current'] == true || json['current'] == true,
    );
  }
}

/// Unified response payload across password, OTP, MFA, invite, and workspace flows.
class AuthPayload {
  const AuthPayload({
    required this.accessToken,
    required this.user,
    required this.workspaces,
    this.refreshToken,
    this.activeWorkspace,
    this.requiresWorkspaceSelection = false,
    this.workspacePending = false,
    this.mfaRequired = false,
    this.mfaToken,
    this.accountState,
    this.message,
  });

  final String accessToken;
  final String? refreshToken;
  final AuthUser user;
  final AuthWorkspace? activeWorkspace;
  final List<AuthWorkspace> workspaces;
  final bool requiresWorkspaceSelection;
  final bool workspacePending;
  final bool mfaRequired;
  final String? mfaToken;
  final String? accountState;
  final String? message;

  factory AuthPayload.fromJson(Map<String, dynamic> json) {
    final data = json['data'] is Map<String, dynamic>
        ? json['data'] as Map<String, dynamic>
        : const <String, dynamic>{};

    final rawWorkspaces =
        (json['workspaces'] ?? data['workspaces']) as List<dynamic>? ??
        const [];
    final workspaces = rawWorkspaces
        .whereType<Map<String, dynamic>>()
        .map(AuthWorkspace.fromJson)
        .toList(growable: false);

    final rawActive = json['active_workspace'] ?? data['activeWorkspace'];
    final active = rawActive is Map<String, dynamic>
        ? AuthWorkspace.fromJson(rawActive)
        : (workspaces.length == 1 ? workspaces.first : null);

    final mfaRequired =
        json['mfa_required'] == true || data['mfa_required'] == true;
    final mfaToken = (json['mfa_token'] ?? data['mfa_token'])?.toString();

    final requiresWs =
        json['requires_workspace_selection'] == true ||
        json['requiresWorkspaceSelection'] == true ||
        data['requiresWorkspaceSelection'] == true;

    final pending =
        json['workspace_pending'] == true || data['workspacePending'] == true;

    return AuthPayload(
      accessToken: (json['access_token'] ?? data['accessToken'] ?? '').toString(),
      refreshToken: (json['refresh_token'] ?? data['refreshToken'])?.toString(),
      user: AuthUser.fromJson(json, fallbackRole: active?.role.apiValue),
      activeWorkspace: active,
      workspaces: workspaces,
      requiresWorkspaceSelection: requiresWs,
      workspacePending: pending,
      mfaRequired: mfaRequired,
      mfaToken: mfaToken,
      accountState: (json['account_state'] ?? data['account_state'])?.toString(),
      message: json['message']?.toString(),
    );
  }
}

/// Real-time password strength evaluator matching backend/portal policy:
/// 8–11 chars require upper + lower + number + symbol; 12+ chars accepted as passphrase.
class PasswordPolicyResult {
  const PasswordPolicyResult({
    required this.score,
    required this.label,
    required this.hasMinLength,
    required this.hasCaseMix,
    required this.hasNumSymbol,
  });

  final int score; // 0..4
  final String label;
  final bool hasMinLength;
  final bool hasCaseMix;
  final bool hasNumSymbol;

  bool get isValid => hasMinLength && hasCaseMix && hasNumSymbol;

  static PasswordPolicyResult evaluate(String password) {
    final isPassphrase = password.length >= 12;
    final minLen = password.length >= 8;
    final upper = RegExp(r'[A-Z]').hasMatch(password);
    final lower = RegExp(r'[a-z]').hasMatch(password);
    final num = RegExp(r'[0-9]').hasMatch(password);
    final special = RegExp(r'[^A-Za-z0-9]').hasMatch(password);

    var score = 0;
    if (minLen) score++;
    if (isPassphrase) score++;
    if (upper && lower) score++;
    if (num && special) score++;

    final label = switch (password.isEmpty ? 0 : score.clamp(1, 4)) {
      0 => 'Enter password',
      1 => 'Weak',
      2 => 'Fair',
      3 => 'Strong',
      _ => 'Very strong',
    };

    return PasswordPolicyResult(
      score: password.isEmpty ? 0 : score,
      label: label,
      hasMinLength: minLen,
      hasCaseMix: isPassphrase || (upper && lower),
      hasNumSymbol: isPassphrase || (num && special),
    );
  }
}

/// Public server auth capabilities from `GET /api/v1/auth/config` (zero secrets).
class AuthConfig {
  const AuthConfig({
    this.turnstileEnabled = false,
    this.turnstileSitekey = '',
    this.googleEnabled = true,
    this.githubEnabled = true,
    this.linkedinEnabled = true,
  });

  final bool turnstileEnabled;
  final String turnstileSitekey;
  final bool googleEnabled;
  final bool githubEnabled;
  final bool linkedinEnabled;

  bool isProviderEnabled(OAuthProvider provider) => switch (provider) {
    OAuthProvider.google => googleEnabled,
    OAuthProvider.github => githubEnabled,
    OAuthProvider.linkedin => linkedinEnabled,
  };

  factory AuthConfig.fromJson(Map<String, dynamic> json) {
    final turnstile = json['turnstile'] is Map<String, dynamic>
        ? json['turnstile'] as Map<String, dynamic>
        : const <String, dynamic>{};
    final providers = json['providers'] is Map<String, dynamic>
        ? json['providers'] as Map<String, dynamic>
        : const <String, dynamic>{};

    return AuthConfig(
      turnstileEnabled: turnstile['enabled'] == true,
      turnstileSitekey: (turnstile['sitekey'] ?? '').toString().trim(),
      googleEnabled: providers['google'] != false,
      githubEnabled: providers['github'] != false,
      linkedinEnabled: providers['linkedin'] != false,
    );
  }
}
