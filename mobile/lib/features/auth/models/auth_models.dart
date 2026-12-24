import 'package:smartface_attendance/core/constants/user_role.dart';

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
        : json;

    return AuthUser(
      id: (userMap['id'] ?? userMap['_id'] ?? '').toString(),
      name: (userMap['full_name'] ?? userMap['name'] ?? json['name'] ?? 'User')
          .toString(),
      email: (userMap['email'] ?? '').toString(),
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
      emailVerified: (userMap['email_verified'] ?? json['email_verified']) == true,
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

class AuthPayload {
  const AuthPayload({
    required this.accessToken,
    required this.user,
    required this.workspaces,
    this.refreshToken,
    this.activeWorkspace,
    this.requiresWorkspaceSelection = false,
  });

  final String accessToken;
  final String? refreshToken;
  final AuthUser user;
  final AuthWorkspace? activeWorkspace;
  final List<AuthWorkspace> workspaces;
  final bool requiresWorkspaceSelection;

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
        : (workspaces.isNotEmpty ? workspaces.first : null);

    return AuthPayload(
      accessToken: (json['access_token'] ?? data['accessToken'] ?? '').toString(),
      refreshToken: (json['refresh_token'] ?? data['refreshToken'])?.toString(),
      user: AuthUser.fromJson(json, fallbackRole: active?.role.apiValue),
      activeWorkspace: active,
      workspaces: workspaces,
      requiresWorkspaceSelection:
          json['requires_workspace_selection'] == true ||
          json['requiresWorkspaceSelection'] == true ||
          data['requiresWorkspaceSelection'] == true,
    );
  }
}
