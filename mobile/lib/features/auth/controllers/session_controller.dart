import 'package:flutter/foundation.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';

enum SessionStatus {
  initializing,
  unauthenticated,
  mfaRequired,
  pendingAccess,
  workspaceSelection,
  authenticated,
}

/// Global authentication, MFA, pending-access, and workspace session controller.
class SessionController extends ChangeNotifier {
  SessionController({required AuthRepository authRepository})
    : _repo = authRepository;

  final AuthRepository _repo;

  SessionStatus _status = SessionStatus.unauthenticated;
  SessionStatus get status => _status;

  AuthUser? _user;
  AuthUser? get user => _user;

  AuthWorkspace? _activeWorkspace;
  AuthWorkspace? get activeWorkspace => _activeWorkspace;

  List<AuthWorkspace> _workspaces = const [];
  List<AuthWorkspace> get workspaces => _workspaces;

  String? _mfaToken;
  String? get mfaToken => _mfaToken;

  String? _accountState;
  String? get accountState => _accountState;

  String? _rememberedEmail;
  String? get rememberedEmail => _rememberedEmail;

  bool _isBusy = false;
  bool get isBusy => _isBusy;

  bool _isDemoMode = false;
  bool get isDemoMode => _isDemoMode;

  String? _error;
  String? get error => _error;

  String? _notice;
  String? get notice => _notice;

  AuthConfig? _authConfig;
  AuthConfig? get authConfig => _authConfig;

  Future<void> loadAuthConfig() async {
    final res = await _repo.fetchAuthConfig();
    if (res case Ok(:final value)) {
      _authConfig = value;
      notifyListeners();
    }
  }

  RoleWorkspace get activeRoleWorkspace =>
      _activeWorkspace?.role.workspace ??
      _user?.role.workspace ??
      RoleWorkspace.student;

  bool get isAuthenticated => _status == SessionStatus.authenticated;

  Future<void> restoreSession() async {
    _status = SessionStatus.initializing;
    notifyListeners();

    _rememberedEmail = await _repo.readRememberedEmail();

    final hasToken = await _repo.hasStoredToken();
    if (!hasToken) {
      _status = SessionStatus.unauthenticated;
      notifyListeners();
      return;
    }

    final res = await _repo.fetchCurrentUser();
    switch (res) {
      case Ok(:final value):
        _user = value;
        _isDemoMode = false;
        _status = SessionStatus.authenticated;
        // Hydrate workspace list in background without blocking splash
        final wsRes = await _repo.fetchWorkspaces();
        if (wsRes is Ok<AuthPayload>) {
          _workspaces = wsRes.value.workspaces;
          _activeWorkspace = wsRes.value.activeWorkspace ?? _activeWorkspace;
          _accountState = wsRes.value.accountState;
          if (wsRes.value.workspacePending) {
            _status = SessionStatus.pendingAccess;
          } else if (wsRes.value.requiresWorkspaceSelection) {
            _status = SessionStatus.workspaceSelection;
          }
        }
      case Err():
        _status = SessionStatus.unauthenticated;
    }
    notifyListeners();
  }

  // ── Password Login ────────────────────────────────────────────────────────
  Future<bool> login(
    String email,
    String password, {
    bool rememberMe = true,
    String? turnstileToken,
  }) async {
    _setBusy(true);
    final useLastWs = await _repo.readRememberWorkspacePref();
    final res = await _repo.login(
      email: email,
      password: password,
      rememberMe: rememberMe,
      useLastWorkspace: useLastWs,
      turnstileToken: turnstileToken,
    );
    _rememberedEmail = rememberMe ? email.trim().toLowerCase() : null;
    return _applyAuthResult(res);
  }

  // ── Passwordless Email OTP ────────────────────────────────────────────────
  Future<bool> sendLoginOtp(String email) async {
    _setBusy(true);
    final res = await _repo.sendLoginOtp(email);
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _notice = value;
        notifyListeners();
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }

  Future<bool> verifyLoginOtp(String email, String otp) async {
    _setBusy(true);
    final res = await _repo.verifyLoginOtp(email: email, otp: otp);
    return _applyAuthResult(res);
  }

  // ── Registration ──────────────────────────────────────────────────────────
  Future<({bool ok, bool hasToken})> register({
    required String fullName,
    required String email,
    required String password,
    required String confirmPassword,
    String? invitationCode,
    bool termsAccepted = true,
    String? turnstileToken,
  }) async {
    _setBusy(true);
    final res = await _repo.register(
      fullName: fullName,
      email: email,
      password: password,
      confirmPassword: confirmPassword,
      invitationCode: invitationCode,
      termsAccepted: termsAccepted,
      turnstileToken: turnstileToken,
    );
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        final hasToken = value.accessToken.isNotEmpty;
        if (hasToken) {
          _applyPayload(value);
        } else {
          _notice =
              value.message ??
              'Account created. Verify your email to activate your workspace.';
          notifyListeners();
        }
        return (ok: true, hasToken: hasToken);
      case Err(:final message):
        _error = message;
        notifyListeners();
        return (ok: false, hasToken: false);
    }
  }

  // ── Email Verification ────────────────────────────────────────────────────
  Future<bool> sendEmailVerification(String email) async {
    _setBusy(true);
    final res = await _repo.sendEmailVerification(email);
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _notice = value;
        notifyListeners();
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }

  Future<bool> verifyEmail(String email, String otp) async {
    _setBusy(true);
    final res = await _repo.verifyEmail(email: email, otp: otp);
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _notice = value;
        notifyListeners();
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }

  // ── Forgot / Reset Password ───────────────────────────────────────────────
  Future<bool> forgotPassword(String email) async {
    _setBusy(true);
    final res = await _repo.forgotPassword(email);
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _notice = value;
        notifyListeners();
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }

  Future<bool> resetPassword({
    required String email,
    required String otp,
    required String newPassword,
  }) async {
    _setBusy(true);
    final res = await _repo.resetPassword(
      email: email,
      otp: otp,
      newPassword: newPassword,
    );
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _notice = value;
        notifyListeners();
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }

  // ── MFA Challenge ─────────────────────────────────────────────────────────
  Future<bool> submitMfaCode(String code) async {
    final token = _mfaToken;
    if (token == null || token.isEmpty) {
      _error = 'MFA session expired. Please sign in again.';
      _status = SessionStatus.unauthenticated;
      notifyListeners();
      return false;
    }
    _setBusy(true);
    final res = await _repo.verifyMfaChallenge(mfaToken: token, code: code);
    return _applyAuthResult(res);
  }

  void cancelMfa() {
    _mfaToken = null;
    _error = null;
    _status = SessionStatus.unauthenticated;
    notifyListeners();
  }

  // ── Institutional Invitations ─────────────────────────────────────────────
  Future<bool> acceptInvitation({
    required String token,
    required String fullName,
    required String password,
  }) async {
    _setBusy(true);
    final res = await _repo.acceptInvitation(
      token: token,
      fullName: fullName,
      password: password,
    );
    return _applyAuthResult(res);
  }

  // ── Workspaces ────────────────────────────────────────────────────────────
  Future<bool> selectWorkspace(
    String workspaceId, {
    bool? rememberWorkspace,
  }) async {
    if (_isDemoMode) {
      final chosen = _workspaces.where((w) => w.id == workspaceId).firstOrNull;
      if (chosen != null) {
        _activeWorkspace = chosen;
        _status = SessionStatus.authenticated;
        notifyListeners();
        return true;
      }
      return false;
    }
    _setBusy(true);
    final res = await _repo.selectWorkspace(
      workspaceId,
      rememberWorkspace: rememberWorkspace,
    );
    return _applyAuthResult(res);
  }

  Future<bool> refreshWorkspaces() async {
    _setBusy(true);
    final res = await _repo.fetchWorkspaces();
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _workspaces = value.workspaces;
        _activeWorkspace = value.activeWorkspace ?? _activeWorkspace;
        _accountState = value.accountState;
        if (value.workspaces.length == 1 && !value.workspacePending) {
          _activeWorkspace = value.workspaces.first;
          _status = SessionStatus.authenticated;
        } else if (value.workspaces.length > 1) {
          _status = SessionStatus.workspaceSelection;
        } else {
          _notice = 'Still awaiting an active institutional workspace.';
        }
        notifyListeners();
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }

  Future<bool> completeOAuthHandoff(String handoffToken) async {
    _setBusy(true);
    final res = await _repo.exchangeOAuthHandoff(handoffToken);
    return _applyAuthResult(res);
  }

  void applyMfaRedirectToken(String mfaToken) {
    _error = null;
    _notice = null;
    _mfaToken = mfaToken;
    _status = SessionStatus.mfaRequired;
    notifyListeners();
  }

  Uri buildOAuthUri(
    OAuthProvider provider, {
    bool mobileClient = false,
    String? redirectOrigin,
  }) => _repo.buildOAuthUri(
    provider,
    mobileClient: mobileClient,
    redirectOrigin: redirectOrigin,
  );

  // ── Active Sessions ───────────────────────────────────────────────────────
  Future<Result<List<ActiveSessionItem>>> fetchActiveSessions() =>
      _repo.fetchActiveSessions();

  Future<Result<String>> revokeSession(String id) => _repo.revokeSession(id);

  Future<void> logoutAllDevices() async {
    if (!_isDemoMode) {
      await _repo.logoutAllDevices();
    }
    _resetLocalSession();
  }

  // ── Demo Preview Mode ─────────────────────────────────────────────────────
  void enterDemoMode({RoleWorkspace workspace = RoleWorkspace.student}) {
    final role = switch (workspace) {
      RoleWorkspace.student => UserRole.student,
      RoleWorkspace.teacher => UserRole.teacher,
      RoleWorkspace.admin => UserRole.admin,
      RoleWorkspace.parent => UserRole.parent,
      RoleWorkspace.management => UserRole.management,
    };

    _isDemoMode = true;
    _error = null;
    _notice = null;
    _mfaToken = null;
    _accountState = 'active';
    _workspaces = const [
      AuthWorkspace(
        id: 'demo-student',
        name: 'Main Campus · Student',
        role: UserRole.student,
        institutionName: 'SmartFace Demo University',
      ),
      AuthWorkspace(
        id: 'demo-teacher',
        name: 'Main Campus · Faculty',
        role: UserRole.teacher,
        institutionName: 'SmartFace Demo University',
      ),
      AuthWorkspace(
        id: 'demo-parent',
        name: 'Main Campus · Guardian',
        role: UserRole.parent,
        institutionName: 'SmartFace Demo University',
      ),
      AuthWorkspace(
        id: 'demo-admin',
        name: 'Main Campus · Admin',
        role: UserRole.admin,
        institutionName: 'SmartFace Demo University',
      ),
      AuthWorkspace(
        id: 'demo-management',
        name: 'Main Campus · Executive',
        role: UserRole.management,
        institutionName: 'SmartFace Demo University',
      ),
    ];
    _activeWorkspace = _workspaces.firstWhere(
      (w) => w.role == role,
      orElse: () => _workspaces.first,
    );
    _user = AuthUser(
      id: 'demo-user',
      name: switch (workspace) {
        RoleWorkspace.student => 'Aarav Sharma',
        RoleWorkspace.teacher => 'Dr. Meera Nair',
        RoleWorkspace.parent => 'Rohan Sharma',
        RoleWorkspace.admin => 'Platform Admin',
        RoleWorkspace.management => 'Principal Office',
      },
      email: 'demo.${role.apiValue}@smartface.local',
      role: role,
      collegeId: 'demo-campus',
      workspaceId: _activeWorkspace!.id,
      emailVerified: true,
      biometricRegistered: true,
    );
    _status = SessionStatus.authenticated;
    notifyListeners();
  }

  void switchDemoWorkspace(RoleWorkspace workspace) {
    if (!_isDemoMode) return;
    enterDemoMode(workspace: workspace);
  }

  Future<void> logout() async {
    if (!_isDemoMode) {
      await _repo.logout();
    }
    _resetLocalSession();
  }

  void clearMessages() {
    if (_error == null && _notice == null) return;
    _error = null;
    _notice = null;
    notifyListeners();
  }

  void clearError() => clearMessages();

  void setNotice(String message) {
    _error = null;
    _notice = message;
    notifyListeners();
  }

  void _resetLocalSession() {
    _isDemoMode = false;
    _user = null;
    _activeWorkspace = null;
    _workspaces = const [];
    _mfaToken = null;
    _accountState = null;
    _error = null;
    _notice = null;
    _status = SessionStatus.unauthenticated;
    notifyListeners();
  }

  void _setBusy(bool busy) {
    _isBusy = busy;
    _error = null;
    _notice = null;
    notifyListeners();
  }

  bool _applyAuthResult(Result<AuthPayload> res) {
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _applyPayload(value);
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }

  void _applyPayload(AuthPayload value) {
    _isDemoMode = false;
    if (value.mfaRequired && (value.mfaToken?.isNotEmpty ?? false)) {
      _mfaToken = value.mfaToken;
      _status = SessionStatus.mfaRequired;
      notifyListeners();
      return;
    }
    _mfaToken = null;
    _user = value.user;
    _workspaces = value.workspaces;
    _activeWorkspace = value.activeWorkspace;
    _accountState = value.accountState;
    if (value.requiresWorkspaceSelection) {
      _status = SessionStatus.workspaceSelection;
    } else if (value.workspacePending) {
      _status = SessionStatus.pendingAccess;
    } else {
      _status = SessionStatus.authenticated;
    }
    notifyListeners();
  }
}
