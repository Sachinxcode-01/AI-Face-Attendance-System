import 'package:flutter/foundation.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/state/result.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';

enum SessionStatus {
  initializing,
  unauthenticated,
  workspaceSelection,
  authenticated,
}

/// Global authentication & workspace session ViewModel consumed by GoRouter.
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

  bool _isBusy = false;
  bool get isBusy => _isBusy;

  bool _isDemoMode = false;
  bool get isDemoMode => _isDemoMode;

  String? _error;
  String? get error => _error;

  RoleWorkspace get activeRoleWorkspace =>
      _activeWorkspace?.role.workspace ??
      _user?.role.workspace ??
      RoleWorkspace.student;

  bool get isAuthenticated => _status == SessionStatus.authenticated;

  Future<void> restoreSession() async {
    _status = SessionStatus.initializing;
    notifyListeners();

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
      case Err():
        _status = SessionStatus.unauthenticated;
    }
    notifyListeners();
  }

  Future<bool> login(String email, String password) async {
    _setBusy(true);
    final res = await _repo.login(email: email, password: password);
    return _applyAuthResult(res);
  }

  Future<bool> register({
    required String fullName,
    required String email,
    required String password,
    required UserRole role,
  }) async {
    _setBusy(true);
    final res = await _repo.register(
      fullName: fullName,
      email: email,
      password: password,
      role: role.apiValue,
    );
    return _applyAuthResult(res);
  }

  Future<bool> selectWorkspace(String workspaceId) async {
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
    final res = await _repo.selectWorkspace(workspaceId);
    return _applyAuthResult(res);
  }

  /// Launches an offline preview session so every role UI can be explored
  /// even when the backend API is unreachable.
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
    _isDemoMode = false;
    _user = null;
    _activeWorkspace = null;
    _workspaces = const [];
    _error = null;
    _status = SessionStatus.unauthenticated;
    notifyListeners();
  }

  void clearError() {
    if (_error == null) return;
    _error = null;
    notifyListeners();
  }

  void _setBusy(bool busy) {
    _isBusy = busy;
    _error = null;
    notifyListeners();
  }

  bool _applyAuthResult(Result<AuthPayload> res) {
    _isBusy = false;
    switch (res) {
      case Ok(:final value):
        _isDemoMode = false;
        _user = value.user;
        _workspaces = value.workspaces;
        _activeWorkspace = value.activeWorkspace;
        _status = value.requiresWorkspaceSelection
            ? SessionStatus.workspaceSelection
            : SessionStatus.authenticated;
        notifyListeners();
        return true;
      case Err(:final message):
        _error = message;
        notifyListeners();
        return false;
    }
  }
}
