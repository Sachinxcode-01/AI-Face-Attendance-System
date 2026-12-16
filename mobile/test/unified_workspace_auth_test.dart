import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:smartface_attendance/app/constants/app_constants.dart';
import 'package:smartface_attendance/core/network/api_service.dart';
import 'package:smartface_attendance/features/auth/controllers/session_manager.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final Map<String, String> secureStore = {};
  const MethodChannel secureStorageChannel = MethodChannel(
    'plugins.it_nomads.com/flutter_secure_storage',
  );

  setUp(() async {
    secureStore.clear();
    SharedPreferences.setMockInitialValues({});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(secureStorageChannel, (MethodCall call) async {
      final args = (call.arguments as Map?) ?? {};
      final key = args['key']?.toString();
      switch (call.method) {
        case 'read':
          return key != null ? secureStore[key] : null;
        case 'write':
          if (key != null && args['value'] != null) {
            secureStore[key] = args['value'].toString();
          }
          return null;
        case 'delete':
          if (key != null) secureStore.remove(key);
          return null;
        case 'deleteAll':
          secureStore.clear();
          return null;
        case 'containsKey':
          return key != null && secureStore.containsKey(key);
        case 'readAll':
          return Map<String, String>.from(secureStore);
        default:
          return null;
      }
    });
  });

  group('Unified Auth & Role Mapping', () {
    test('UserRoleExt maps all 5 core + institutional roles cleanly', () {
      expect(UserRoleExt.fromString('super_admin'), UserRole.superAdmin);
      expect(UserRoleExt.fromString('admin'), UserRole.admin);
      expect(UserRoleExt.fromString('teacher'), UserRole.teacher);
      expect(UserRoleExt.fromString('faculty'), UserRole.teacher);
      expect(UserRoleExt.fromString('lecturer'), UserRole.teacher);
      expect(UserRoleExt.fromString('student'), UserRole.student);
      expect(UserRoleExt.fromString('staff'), UserRole.student);
      expect(UserRoleExt.fromString('parent'), UserRole.parent);
      expect(UserRoleExt.fromString('hod'), UserRole.hod);
      expect(UserRoleExt.fromString('principal'), UserRole.principal);
      expect(UserRoleExt.fromString('management'), UserRole.management);
      expect(UserRoleExt.fromString('unknown_xyz'), UserRole.unknown);
    });

    test('normalizeAuthResponse preserves workspace and MFA metadata', () {
      final res = normalizeAuthResponse({
        'access_token': 'hdr.pay.sig',
        'refresh_token': 'ref_123',
        'workspace_pending': true,
        'requires_workspace_selection': true,
        'account_state': 'active',
        'mfa_enabled': true,
        'mfa_enrollment_required': false,
        'workspaces': [
          {
            'id': 'inst1::teacher',
            'role': 'teacher',
            'short_label': 'Teacher Workspace',
          },
          {
            'id': 'inst1::parent',
            'role': 'parent',
            'short_label': 'Parent Workspace',
          },
        ],
      });

      expect(res['access_token'], 'hdr.pay.sig');
      expect(res['workspace_pending'], isTrue);
      expect(res['requires_workspace_selection'], isTrue);
      expect((res['workspaces'] as List).length, 2);
      expect(res['mfa_enabled'], isTrue);
    });

    test('SessionManager routes multi-workspace, pending-access, single-workspace, and clears on logout', () async {
      final session = SessionManager();

      // Multi-workspace pre-workspace session -> select-workspace
      await session.applyAuthPayload({
        'access_token': 'a.b.c',
        'email': 'prof@inst.edu',
        'full_name': 'Prof Rao',
        'workspace_pending': true,
        'requires_workspace_selection': true,
        'account_state': 'active',
        'workspaces': [
          {'id': 'inst1::teacher', 'role': 'teacher'},
          {'id': 'inst1::parent', 'role': 'parent'},
        ],
      });
      expect(session.workspacePending, isTrue);
      expect(session.role, isNull);
      expect(session.workspaces.length, 2);
      expect(session.routeForCurrentSession(), '/auth/select-workspace');

      // Zero active workspaces -> pending-access
      await session.applyAuthPayload({
        'access_token': 'a.b.c2',
        'email': 'pending@inst.edu',
        'workspace_pending': true,
        'requires_workspace_selection': false,
        'account_state': 'invitation_required',
        'workspaces': [],
      });
      expect(session.routeForCurrentSession(), '/auth/pending-access');

      // Active single teacher workspace -> teacher home + X-Workspace-Id header
      await session.applyAuthPayload({
        'access_token': 'a.b.c3',
        'email': 'prof@inst.edu',
        'role': 'teacher',
        'workspace_pending': false,
        'requires_workspace_selection': false,
        'account_state': 'active',
        'introCompleted': true,
        'wizardCompleted': true,
        'active_workspace': {
          'id': 'inst1::teacher',
          'role': 'teacher',
          'institution': {'id': 'inst1', 'name': 'SFIT'},
        },
        'workspaces': [
          {'id': 'inst1::teacher', 'role': 'teacher'},
        ],
      });
      expect(session.workspaceId, 'inst1::teacher');
      expect(session.authHeaders['X-Workspace-Id'], 'inst1::teacher');
      expect(session.routeForCurrentSession(), UserRole.teacher.dashboardRoute);

      await session.logout();
      expect(session.isLoggedIn, isFalse);
      expect(session.workspaceId, isNull);
      expect(session.workspaces, isEmpty);
      expect(session.workspacePending, isFalse);
    });
  });
}
