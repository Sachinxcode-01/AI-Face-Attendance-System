/*
|--------------------------------------------------------------------------
| File: session_manager.dart
|--------------------------------------------------------------------------
| Project: Nexa AI
|
| Purpose:
| Manages user authentication state, session persistence, and secure token storage.
|
| Responsibilities:
| - Persists authentication JWT token, name, email, avatar, and user role.
| - Reads session state from secure storage during application bootstrap.
| - Configures authorization headers for network requests.
| - Manages login/logout flows and local session clearance.
|
| Dependencies:
| - package:flutter_secure_storage/flutter_secure_storage.dart
| - package:smartface_attendance/core/constants.dart
|--------------------------------------------------------------------------
*/

import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:smartface_attendance/app/constants/app_constants.dart';
import 'package:smartface_attendance/app/config/cache_service.dart';

import 'package:smartface_attendance/core/network/api_service.dart';
import 'package:smartface_attendance/core/network/secure_token_storage.dart';

// ======================================================
// State Management: Session Manager
// ======================================================

/// Session Manager Service
///
/// Handles:
/// - Persisted user login sessions
/// - JWT secure token storage and verification
/// - App-wide user profile caching
/// - Secure credential auto-fill/remember logic
class SessionManager extends ChangeNotifier {
  static const _storage = FlutterSecureStorage(
    aOptions: AndroidOptions(),
    iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
  );

  static const _keyToken = 'sf_auth_token';
  static const _keyRefreshToken = 'sf_refresh_token';
  static const _keyEmail = 'sf_auth_email';
  static const _keyRole = 'sf_auth_role';
  static const _keyName = 'sf_auth_name';
  static const _keyAvatarUrl = 'sf_avatar_url';
  static const _keyRememberEmail = 'sf_remember_email';
  static const _keyBiometric = 'sf_biometric_registered';
  static const _keyWorkspaceId = 'sf_workspace_id';
  static const _keyCollegeId = 'sf_college_id';
  static const _keyWorkspaces = 'sf_workspaces_json';
  static const _keyWorkspacePending = 'sf_workspace_pending';
  static const _keyRequiresSelection = 'sf_requires_workspace_selection';
  static const _keyAccountState = 'sf_account_state';
  static const _keyLastWorkspaceId = 'sf_last_workspace_id';
  static const _keyMfaEnabled = 'sf_mfa_enabled';
  static const _keyMfaEnrollmentRequired = 'sf_mfa_enrollment_required';

  String? _token;
  String? _refreshToken;
  String? _email;
  String? _role;
  String? _name;
  String? _avatarUrl;
  bool _biometricRegistered = false;
  bool _isLoggedIn = false;
  Map<String, dynamic>? _selectedWard;
  String? _workspaceId;
  String? _collegeId;
  List<Map<String, dynamic>> _workspaces = [];
  bool _workspacePending = false;
  bool _requiresWorkspaceSelection = false;
  String? _accountState;
  String? _lastWorkspaceId;
  bool _mfaEnabled = false;
  bool _mfaEnrollmentRequired = false;

  bool _onboardingCompleted = false;
  bool _introImagesCompleted = false;
  bool _introCompleted = false;
  bool _wizardCompleted = false;

  int _sessionEpoch = 0;
  Future<void> _storageLock = Future.value();

  Future<T> _synchronizedStorage<T>(Future<T> Function() action) {
    final completer = Completer<T>();
    _storageLock = _storageLock.whenComplete(() async {
      try {
        final result = await action();
        completer.complete(result);
      } catch (e, st) {
        completer.completeError(e, st);
      }
    });
    return completer.future;
  }

  // ======================================================
  // Getters
  // ======================================================

  /// Gets the currently active JWT token.
  String? get token => _token;

  /// Gets the active refresh token.
  String? get refreshToken => _refreshToken;

  /// Gets the currently authenticated user's email address.
  String? get email => _email;

  /// Gets the active user's role string.
  String? get role => _role;

  /// Gets the active user's full name.
  String? get name => _name;

  /// Gets the active user's profile picture URL.
  String? get avatarUrl => _avatarUrl;

  /// Indicates if biometric authentication registration is complete.
  bool get biometricRegistered => _biometricRegistered;

  /// Indicates whether a user is currently logged in.
  bool get isLoggedIn => _isLoggedIn;

  String? get workspaceId => _workspaceId;
  String? get collegeId => _collegeId;
  List<Map<String, dynamic>> get workspaces => List.unmodifiable(_workspaces);
  bool get workspacePending => _workspacePending;
  bool get requiresWorkspaceSelection => _requiresWorkspaceSelection;
  String? get accountState => _accountState;
  String? get lastWorkspaceId => _lastWorkspaceId;
  bool get mfaEnabled => _mfaEnabled;
  bool get mfaEnrollmentRequired => _mfaEnrollmentRequired;

  Map<String, dynamic>? get activeWorkspace {
    if (_workspaceId == null) return null;
    for (final ws in _workspaces) {
      if (ws['id']?.toString() == _workspaceId) return ws;
    }
    return null;
  }

  /// Resolves the authoritative landing route for the current session state.
  String routeForCurrentSession() {
    if (!_isLoggedIn) return '/auth/login';
    if (_accountState != null &&
        _accountState != 'active' &&
        _workspaces.isEmpty) {
      return '/auth/pending-access';
    }
    if (_workspacePending || _requiresWorkspaceSelection || _role == null || _role!.isEmpty) {
      return _workspaces.isNotEmpty ? '/auth/select-workspace' : '/auth/pending-access';
    }
    if (!_introCompleted) return '/auth/intro';
    final roleLower = _role!.toLowerCase();
    if (!_wizardCompleted && roleLower != 'super_admin' && roleLower != 'admin') {
      return '/setup/$roleLower';
    }
    return userRole.dashboardRoute;
  }

  /// Gets the currently active selected ward details (Parent scope).
  Map<String, dynamic>? get selectedWard => _selectedWard;

  /// Sets the active selected ward details and notifies UI.
  void setSelectedWard(Map<String, dynamic>? ward) {
    _selectedWard = ward;
    notifyListeners();
  }

  bool get onboardingCompleted => _onboardingCompleted;
  bool get introImagesCompleted => _introImagesCompleted;
  bool get introCompleted => _introCompleted;
  bool get wizardCompleted => _wizardCompleted;

  /// Converts the string role to the typed [UserRole] enum.
  UserRole get userRole => UserRoleExt.fromString(_role);

  /// Helper indicating if the user has an Admin role.
  bool get isAdmin => userRole == UserRole.admin;

  /// Helper indicating if the user has a Student role.
  bool get isStudent => userRole == UserRole.student;

  /// Helper indicating if the user has a Teacher role.
  bool get isTeacher => userRole == UserRole.teacher;

  /// Helper indicating if the user has a Parent role.
  bool get isParent => userRole == UserRole.parent;

  /// Helper indicating if the user has an HOD role.
  bool get isHOD => userRole == UserRole.hod;

  /// Helper indicating if the user has a Principal role.
  bool get isPrincipal => userRole == UserRole.principal;

  /// Helper indicating if the user has a Management role.
  bool get isManagement => userRole == UserRole.management;

  // ======================================================
  // Session Lifecycle Methods
  // ======================================================

  /// Initializes the session manager by reading credentials from secure storage.
  ///
  /// Returns:
  /// A boolean indicating whether a valid active session is recovered.
  Future<bool> init() async {
    return _synchronizedStorage(() async {
      try {
        _token = await _storage.read(key: _keyToken);
        _refreshToken = await _storage.read(key: _keyRefreshToken);
        _email = await _storage.read(key: _keyEmail);
        _role = await _storage.read(key: _keyRole);
        _name = await _storage.read(key: _keyName);
        _avatarUrl = await _storage.read(key: _keyAvatarUrl);
        final bio = await _storage.read(key: _keyBiometric);
        _biometricRegistered = bio == 'true';
        _workspaceId = await _storage.read(key: _keyWorkspaceId);
        _collegeId = await _storage.read(key: _keyCollegeId);
        _workspacePending = (await _storage.read(key: _keyWorkspacePending)) == 'true';
        _requiresWorkspaceSelection = (await _storage.read(key: _keyRequiresSelection)) == 'true';
        _accountState = await _storage.read(key: _keyAccountState);
        _lastWorkspaceId = await _storage.read(key: _keyLastWorkspaceId);
        _mfaEnabled = (await _storage.read(key: _keyMfaEnabled)) == 'true';
        _mfaEnrollmentRequired = (await _storage.read(key: _keyMfaEnrollmentRequired)) == 'true';
        final rawWorkspaces = await _storage.read(key: _keyWorkspaces);
        if (rawWorkspaces != null && rawWorkspaces.isNotEmpty) {
          try {
            final decoded = jsonDecode(rawWorkspaces);
            if (decoded is List) {
              _workspaces = decoded
                  .whereType<Map>()
                  .map((e) => Map<String, dynamic>.from(e))
                  .toList();
            }
          } catch (_) {
            _workspaces = [];
          }
        }
        await SecureTokenStorage.saveWorkspaceId(_workspaceId);
        _isLoggedIn = _token != null && _token!.isNotEmpty;

        _onboardingCompleted =
            await CacheService.get<bool>('sf_onboarding_completed') ?? false;
        _introImagesCompleted =
            await CacheService.get<bool>('sf_intro_images_completed') ?? false;
        _introCompleted =
            await CacheService.get<bool>('sf_intro_completed') ?? false;
        _wizardCompleted =
            await CacheService.get<bool>('sf_wizard_completed') ?? false;

        notifyListeners();
        if (_isLoggedIn && _token != null && _token!.isNotEmpty) {
          unawaited(refreshUserProfile());
        }
        return _isLoggedIn;
      } catch (e) {
        debugPrint('[SessionManager] init error: $e');
        return false;
      }
    });
  }

  /// Fetches the latest authenticated profile details from the backend
  /// and synchronizes global session state and local secure storage.
  Future<void> refreshUserProfile() async {
    if (_token == null || _token!.isEmpty) return;
    try {
      final profile = await ApiService.getUserProfile(_token!);
      final String? photoUrl =
          (profile['profilePhotoUrl'] ?? profile['avatar_url']) as String?;
      final String? fullName =
          (profile['full_name'] ?? profile['name']) as String?;
      if (fullName != null && fullName.isNotEmpty) {
        _name = fullName;
        await _storage.write(key: _keyName, value: fullName);
      }
      if (photoUrl != null && photoUrl.isNotEmpty) {
        _avatarUrl = photoUrl;
        await _storage.write(key: _keyAvatarUrl, value: photoUrl);
      }
      if (profile.containsKey('workspaces') && profile['workspaces'] is List) {
        _workspaces = (profile['workspaces'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
        await _storage.write(key: _keyWorkspaces, value: jsonEncode(_workspaces));
      }
      if (profile.containsKey('workspace_pending')) {
        _workspacePending = profile['workspace_pending'] == true;
        await _storage.write(key: _keyWorkspacePending, value: _workspacePending.toString());
      }
      if (profile.containsKey('requires_workspace_selection')) {
        _requiresWorkspaceSelection = profile['requires_workspace_selection'] == true;
        await _storage.write(key: _keyRequiresSelection, value: _requiresWorkspaceSelection.toString());
      }
      if (profile['active_workspace'] is Map) {
        final active = Map<String, dynamic>.from(profile['active_workspace'] as Map);
        _workspaceId = active['id']?.toString();
        _collegeId = active['institution'] is Map ? active['institution']['id']?.toString() : _collegeId;
        final activeRole = active['role']?.toString().toLowerCase();
        if (activeRole != null && activeRole.isNotEmpty && !_workspacePending) {
          _role = activeRole;
          await _storage.write(key: _keyRole, value: _role!);
        }
        await SecureTokenStorage.saveWorkspaceId(_workspaceId);
        if (_collegeId != null) await _storage.write(key: _keyCollegeId, value: _collegeId!);
      }
      if (profile['account_state'] != null) {
        _accountState = profile['account_state'].toString();
        await _storage.write(key: _keyAccountState, value: _accountState!);
      }
      if (profile.containsKey('mfa_enabled')) {
        _mfaEnabled = profile['mfa_enabled'] == true;
        await _storage.write(key: _keyMfaEnabled, value: _mfaEnabled.toString());
      }
      if (profile.containsKey('mfa_enrollment_required')) {
        _mfaEnrollmentRequired = profile['mfa_enrollment_required'] == true;
        await _storage.write(key: _keyMfaEnrollmentRequired, value: _mfaEnrollmentRequired.toString());
      }
      if (profile['last_workspace_id'] != null) {
        _lastWorkspaceId = profile['last_workspace_id'].toString();
        await _storage.write(key: _keyLastWorkspaceId, value: _lastWorkspaceId!);
      }
      notifyListeners();
    } catch (e) {
      debugPrint('[SessionManager] refreshUserProfile error: $e');
    }
  }

  Future<void> setOnboardingCompleted(bool value) async {
    _onboardingCompleted = value;
    await CacheService.set('sf_onboarding_completed', value, persist: true);
    notifyListeners();
  }

  Future<void> setIntroImagesCompleted(bool value) async {
    _introImagesCompleted = value;
    await CacheService.set('sf_intro_images_completed', value, persist: true);
    notifyListeners();
  }

  Future<void> setIntroCompleted(bool value) async {
    _introCompleted = value;
    await CacheService.set('sf_intro_completed', value, persist: true);
    notifyListeners();
  }

  Future<void> setWizardCompleted(bool value) async {
    _wizardCompleted = value;
    await CacheService.set('sf_wizard_completed', value, persist: true);
    notifyListeners();
  }

  /// Saves session credentials to local secure storage upon successful login.
  ///
  /// Parameters:
  /// - [token]: Active JWT token from backend
  /// - [refreshToken]: Active rotatable refresh token from backend
  /// - [email]: Authenticated user email
  /// - [role]: User security role (admin, teacher, student)
  /// - [name]: Optional user display name
  /// - [avatarUrl]: Optional link to avatar profile image
  /// - [biometricRegistered]: Biometric status flag
  /// - [introCompleted]: Option to explicitly set introCompleted state
  /// - [wizardCompleted]: Option to explicitly set wizardCompleted state
  Future<void> applyAuthPayload(
    Map<String, dynamic> result, {
    String? fallbackEmail,
    String? fallbackName,
  }) async {
    final token = (result['access_token'] ?? result['token'])?.toString();
    if (token == null || token.isEmpty) return;

    final bool pending = result['workspace_pending'] == true;
    final bool reqSelection = result['requires_workspace_selection'] == true;
    final Map<String, dynamic>? activeWs = result['active_workspace'] is Map
        ? Map<String, dynamic>.from(result['active_workspace'] as Map)
        : null;
    final List<Map<String, dynamic>> wsList = result['workspaces'] is List
        ? (result['workspaces'] as List)
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList()
        : _workspaces;

    final String effectiveRole = pending
        ? ''
        : (activeWs?['role']?.toString() ??
              result['active_role']?.toString() ??
              result['role']?.toString() ??
              '')
            .toLowerCase();

    final String resolvedEmail =
        (result['email'] ?? fallbackEmail ?? _email ?? '').toString();
    final String? resolvedName =
        (result['full_name'] ?? result['name'] ?? fallbackName)?.toString();
    final String? avatarUrl = (result['profilePhotoUrl'] ??
            result['avatar_url'] ??
            result['data']?['user']?['profilePhotoUrl'] ??
            result['data']?['user']?['avatar_url'])
        ?.toString();

    final String? instId =
        (activeWs?['institution'] is Map ? activeWs!['institution']['id'] : result['college_id'])
            ?.toString();

    await saveSession(
      token: token,
      refreshToken: result['refresh_token']?.toString(),
      email: resolvedEmail,
      role: effectiveRole,
      name: resolvedName,
      avatarUrl: avatarUrl,
      biometricRegistered: result['biometric_registered'] == true,
      introCompleted: result['introCompleted'] as bool?,
      wizardCompleted:
          (result['wizardCompleted'] ?? result['setup_completed']) as bool?,
      workspaceId: activeWs?['id']?.toString() ?? result['workspace_id']?.toString(),
      collegeId: instId,
      workspaces: wsList,
      workspacePending: pending,
      requiresWorkspaceSelection: reqSelection,
      accountState: result['account_state']?.toString(),
      lastWorkspaceId: result['last_workspace_id']?.toString(),
      mfaEnabled: result['mfa_enabled'] as bool?,
      mfaEnrollmentRequired: result['mfa_enrollment_required'] as bool?,
    );
  }

  Future<void> saveSession({
    required String token,
    String? refreshToken,
    required String email,
    required String role,
    String? name,
    String? avatarUrl,
    bool biometricRegistered = false,
    bool? introCompleted,
    bool? wizardCompleted,
    String? workspaceId,
    String? collegeId,
    List<Map<String, dynamic>>? workspaces,
    bool workspacePending = false,
    bool requiresWorkspaceSelection = false,
    String? accountState,
    String? lastWorkspaceId,
    bool? mfaEnabled,
    bool? mfaEnrollmentRequired,
  }) async {
    final epoch = ++_sessionEpoch;

    _token = token;
    if (refreshToken != null) {
      _refreshToken = refreshToken;
    }
    _email = email;
    _role = workspacePending ? null : (role.isEmpty ? null : role.toLowerCase());
    _name = name ?? _name;
    if (avatarUrl != null && avatarUrl.isNotEmpty) {
      _avatarUrl = avatarUrl;
    } else if (_avatarUrl == null || _avatarUrl!.isEmpty) {
      _avatarUrl = await _storage.read(key: _keyAvatarUrl);
    }
    _biometricRegistered = biometricRegistered;
    _workspacePending = workspacePending;
    _requiresWorkspaceSelection = requiresWorkspaceSelection;
    if (workspaceId != null) _workspaceId = workspaceId;
    if (workspacePending) _workspaceId = null;
    if (collegeId != null) _collegeId = collegeId;
    if (workspaces != null) _workspaces = workspaces;
    if (accountState != null) _accountState = accountState;
    if (lastWorkspaceId != null) _lastWorkspaceId = lastWorkspaceId;
    if (mfaEnabled != null) _mfaEnabled = mfaEnabled;
    if (mfaEnrollmentRequired != null) {
      _mfaEnrollmentRequired = mfaEnrollmentRequired;
    }
    _isLoggedIn = true;

    _onboardingCompleted = true; // Logged in implies onboarding is completed
    _introImagesCompleted =
        true; // Logged in implies intro images are completed
    if (introCompleted != null) _introCompleted = introCompleted;
    if (wizardCompleted != null) {
      _wizardCompleted = wizardCompleted;
    } else {
      _wizardCompleted = biometricRegistered;
    }

    await _synchronizedStorage(() async {
      if (_sessionEpoch != epoch) return;

      await Future.wait([
        _storage.write(key: _keyToken, value: token),
        if (refreshToken != null)
          _storage.write(key: _keyRefreshToken, value: refreshToken),
        _storage.write(key: _keyEmail, value: email),
        if (_role != null && _role!.isNotEmpty)
          _storage.write(key: _keyRole, value: _role!)
        else
          _storage.delete(key: _keyRole),
        if (name != null) _storage.write(key: _keyName, value: name),
        if (_avatarUrl != null && _avatarUrl!.isNotEmpty)
          _storage.write(key: _keyAvatarUrl, value: _avatarUrl!),
        _storage.write(
          key: _keyBiometric,
          value: biometricRegistered.toString(),
        ),
        SecureTokenStorage.saveWorkspaceId(_workspaceId),
        if (_collegeId != null && _collegeId!.isNotEmpty)
          _storage.write(key: _keyCollegeId, value: _collegeId!),
        _storage.write(key: _keyWorkspaces, value: jsonEncode(_workspaces)),
        _storage.write(
          key: _keyWorkspacePending,
          value: _workspacePending.toString(),
        ),
        _storage.write(
          key: _keyRequiresSelection,
          value: _requiresWorkspaceSelection.toString(),
        ),
        if (_accountState != null)
          _storage.write(key: _keyAccountState, value: _accountState!),
        if (_lastWorkspaceId != null)
          _storage.write(key: _keyLastWorkspaceId, value: _lastWorkspaceId!),
        _storage.write(key: _keyMfaEnabled, value: _mfaEnabled.toString()),
        _storage.write(
          key: _keyMfaEnrollmentRequired,
          value: _mfaEnrollmentRequired.toString(),
        ),
        CacheService.set(
          'sf_onboarding_completed',
          _onboardingCompleted,
          persist: true,
        ),
        CacheService.set(
          'sf_intro_images_completed',
          _introImagesCompleted,
          persist: true,
        ),
        CacheService.set('sf_intro_completed', _introCompleted, persist: true),
        CacheService.set(
          'sf_wizard_completed',
          _wizardCompleted,
          persist: true,
        ),
      ]);
    });

    notifyListeners();

    // Trigger current-user profile sync in background to ensure profilePhotoUrl is updated from backend
    unawaited(refreshUserProfile());
  }

  /// Updates only the in-memory JWT token (used during interceptor-triggered refreshes).
  void updateTokenOnly(String newToken) {
    _token = newToken;
    notifyListeners();
  }

  /// Updates the user's avatar image URL locally and in secure storage.
  ///
  /// Parameters:
  /// - [url]: New avatar URL or null to remove
  Future<void> updateAvatarUrl(String? url) async {
    _avatarUrl = url;
    if (url != null && url.isNotEmpty) {
      await _storage.write(key: _keyAvatarUrl, value: url);
    } else {
      await _storage.delete(key: _keyAvatarUrl);
    }
    notifyListeners();
  }

  /// Updates the user's full name locally and in secure storage.
  ///
  /// Parameters:
  /// - [name]: New display name
  Future<void> updateName(String name) async {
    _name = name;
    await _storage.write(key: _keyName, value: name);
    notifyListeners();
  }

  // ======================================================
  // Remember Credentials Management
  // ======================================================

  /// Caches the user's email for auto-fill in future login screens.
  ///
  /// Parameters:
  /// - [email]: Email to remember
  Future<void> saveRememberedEmail(String email) async {
    await _storage.write(key: _keyRememberEmail, value: email);
  }

  /// Retrieves the saved email if user selected "Remember Me" previously.
  ///
  /// Returns:
  /// The saved email string, or null if none.
  Future<String?> getRememberedEmail() async {
    return _storage.read(key: _keyRememberEmail);
  }

  /// Deletes the remembered email from secure storage.
  Future<void> clearRememberedEmail() async {
    await _storage.delete(key: _keyRememberEmail);
  }

  // ======================================================
  // Session Clear & Headers
  // ======================================================

  /// Resets the user's session cache and wipes all secure storage variables.
  ///
  /// Clears in-memory session and notifies listeners immediately to guarantee an instant UI transition
  /// to the login screen, while remote backend logout runs asynchronously in the background.
  /// Persistent credential removal completes before logout returns and is serialized so cleanup
  /// for an old token cannot overwrite or invalidate newer sessions.
  Future<void> logout() async {
    final epoch = ++_sessionEpoch;
    final currentToken = _token;

    _token = null;
    _refreshToken = null;
    _email = null;
    _role = null;
    _name = null;
    _avatarUrl = null;
    _biometricRegistered = false;
    _isLoggedIn = false;
    _wizardCompleted = false;
    _selectedWard = null;
    _workspaceId = null;
    _collegeId = null;
    _workspaces = [];
    _workspacePending = false;
    _requiresWorkspaceSelection = false;
    _accountState = null;
    _lastWorkspaceId = null;
    _mfaEnabled = false;
    _mfaEnrollmentRequired = false;

    // Device-level onboarding and intro tours are permanently completed for this device.
    // When a user logs out, they must land cleanly on the login screen.
    _onboardingCompleted = true;
    _introImagesCompleted = true;
    _introCompleted = true;

    // Clear in-memory caches instantly
    CacheService.clearMemory();

    // Single atomic notification to GoRouter and listeners for instant UI update
    notifyListeners();

    // Remote API revocation in background (never blocks UI, timeouts, or local storage cleanup)
    if (currentToken != null && currentToken.isNotEmpty) {
      unawaited(
        ApiService.logout(
          currentToken,
        ).timeout(const Duration(seconds: 4)).catchError((e) {
          debugPrint('[SessionManager] Backend logout failed: $e');
          return <String, dynamic>{};
        }),
      );
    }

    // Persistent credential removal completes before logout returns, serialized with session saves
    await _synchronizedStorage(() async {
      // Guard against race conditions: if a newer session was established, do not delete its state
      if (_sessionEpoch != epoch) return;

      try {
        // Clear user and session cache without destroying device preferences
        await CacheService.clearAll(
          preserveKeys: [
            'sf_onboarding_completed',
            'sf_intro_images_completed',
            'sf_intro_completed',
          ],
        );

        if (_sessionEpoch != epoch) return;

        // Clear only session keys, preserving sf_remember_email
        await Future.wait([
          _storage.delete(key: _keyToken),
          _storage.delete(key: _keyRefreshToken),
          _storage.delete(key: _keyEmail),
          _storage.delete(key: _keyRole),
          _storage.delete(key: _keyName),
          _storage.delete(key: _keyAvatarUrl),
          _storage.delete(key: _keyBiometric),
          _storage.delete(key: _keyWorkspaceId),
          _storage.delete(key: _keyCollegeId),
          _storage.delete(key: _keyWorkspaces),
          _storage.delete(key: _keyWorkspacePending),
          _storage.delete(key: _keyRequiresSelection),
          _storage.delete(key: _keyAccountState),
          _storage.delete(key: _keyLastWorkspaceId),
          _storage.delete(key: _keyMfaEnabled),
          _storage.delete(key: _keyMfaEnrollmentRequired),
          SecureTokenStorage.saveWorkspaceId(null),
          CacheService.set('sf_onboarding_completed', true, persist: true),
          CacheService.set('sf_intro_images_completed', true, persist: true),
          CacheService.set('sf_intro_completed', true, persist: true),
          CacheService.invalidate('sf_wizard_completed'),
        ]);
      } catch (e) {
        debugPrint('[SessionManager] Storage cleanup error: $e');
      }
    });
  }

  /// Performs a basic signature check on JWT structure format.
  bool get hasValidToken {
    if (_token == null || _token!.isEmpty) return false;
    final parts = _token!.split('.');
    return parts.length == 3; // JWT structure: header.payload.signature
  }

  /// Generates the authorization header map required for authenticated API integrations.
  Map<String, String> get authHeaders => {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ${_token ?? ''}',
    if (_workspaceId != null && _workspaceId!.isNotEmpty)
      'X-Workspace-Id': _workspaceId!,
  };

  /// Sets the biometric registration status locally and persists it.
  Future<void> setBiometricRegistered(bool value) async {
    _biometricRegistered = value;
    await _storage.write(key: _keyBiometric, value: value.toString());
    notifyListeners();
  }
}
