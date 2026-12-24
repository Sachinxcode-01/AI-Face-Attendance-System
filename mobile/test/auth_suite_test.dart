import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:forui/forui.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/security/token_storage.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/repositories/auth_repository.dart';
import 'package:smartface_attendance/features/auth/ui/accept_invitation_screen.dart';
import 'package:smartface_attendance/features/auth/ui/forgot_reset_password_screen.dart';
import 'package:smartface_attendance/features/auth/ui/login_screen.dart';
import 'package:smartface_attendance/features/auth/ui/mfa_challenge_screen.dart';
import 'package:smartface_attendance/features/auth/ui/pending_access_screen.dart';
import 'package:smartface_attendance/features/auth/ui/register_screen.dart';
import 'package:smartface_attendance/features/auth/ui/verify_screen.dart';

Widget _wrapAuth(Widget screen, SessionController session) {
  return MultiProvider(
    providers: [
      ChangeNotifierProvider<ThemeController>(create: (_) => ThemeController()),
      ChangeNotifierProvider<SessionController>.value(value: session),
    ],
    child: MediaQuery(
      data: const MediaQueryData(
        size: Size(375, 812),
        disableAnimations: true,
      ),
      child: MaterialApp(
        theme: AppTheme.dark,
        builder: (context, child) =>
            FTheme(data: AppTheme.foruiDark, child: child!),
        home: screen,
      ),
    ),
  );
}

SessionController _makeSession() {
  final tokens = TokenStorage();
  final api = ApiClient(tokenStorage: tokens);
  return SessionController(
    authRepository: AuthRepository(apiClient: api, tokenStorage: tokens),
  );
}

void main() {
  test('PasswordPolicyResult matches backend/portal complexity rules', () {
    expect(PasswordPolicyResult.evaluate('short').isValid, isFalse);
    expect(PasswordPolicyResult.evaluate('onlylower1').isValid, isFalse);
    expect(PasswordPolicyResult.evaluate('Valid123!').isValid, isTrue);
    expect(
      PasswordPolicyResult.evaluate('correct horse battery').isValid,
      isTrue,
    );
  });

  test('AuthPayload parses MFA challenge and pending access states', () {
    final mfa = AuthPayload.fromJson({
      'success': true,
      'mfa_required': true,
      'mfa_token': 'tmp-mfa-jwt',
    });
    expect(mfa.mfaRequired, isTrue);
    expect(mfa.mfaToken, 'tmp-mfa-jwt');

    final pending = AuthPayload.fromJson({
      'access_token': 'pre-ws-jwt',
      'workspace_pending': true,
      'account_state': 'institutional_approval_pending',
      'data': {
        'user': {'id': 'u1', 'email': 'a@b.edu', 'name': 'Alice'},
      },
    });
    expect(pending.workspacePending, isTrue);
    expect(pending.accountState, 'institutional_approval_pending');
  });

  testWidgets('All auth screens render cleanly at 375px with zero overflow', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(375, 812);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final session = _makeSession();

    // 1. Login (Password <-> Email OTP toggle + SSO buttons)
    await tester.pumpWidget(_wrapAuth(const LoginScreen(), session));
    await tester.pump();
    expect(find.text('Continue with Google'), findsOneWidget);
    expect(find.text('GitHub'), findsOneWidget);
    expect(find.text('LinkedIn'), findsOneWidget);
    await tester.tap(find.text('Email OTP'));
    await tester.pump(const Duration(milliseconds: 250));
    expect(find.text('Send One-Time Code'), findsOneWidget);

    // 2. Register + live PasswordStrengthMeter
    await tester.pumpWidget(_wrapAuth(const RegisterScreen(), session));
    await tester.pump();
    expect(find.text('Create your account'), findsOneWidget);
    await tester.enterText(find.byType(TextFormField).at(2), 'Strong1!');
    await tester.pump();
    expect(find.text('Password strength'), findsOneWidget);

    // 3. Verify Email / OTP
    await tester.pumpWidget(
      _wrapAuth(
        const VerifyScreen(initialEmail: 'alice@campus.edu', mode: 'email'),
        session,
      ),
    );
    await tester.pump();
    expect(find.text('Verify your email'), findsOneWidget);
    expect(find.text('alice@campus.edu'), findsOneWidget);

    // 4. Forgot / Reset Password
    await tester.pumpWidget(
      _wrapAuth(const ForgotResetPasswordScreen(), session),
    );
    await tester.pump();
    expect(find.text('Reset your password'), findsOneWidget);

    // 5. MFA Challenge
    await tester.pumpWidget(_wrapAuth(const MfaChallengeScreen(), session));
    await tester.pump();
    expect(find.text('Two-factor authentication'), findsOneWidget);

    // 6. Accept Invitation
    await tester.pumpWidget(_wrapAuth(const AcceptInvitationScreen(), session));
    await tester.pump();
    expect(find.text('Accept invitation'), findsOneWidget);

    // 7. Pending Access Status
    await tester.pumpWidget(_wrapAuth(const PendingAccessScreen(), session));
    await tester.pump();
    expect(find.text('Access pending approval'), findsOneWidget);
    expect(find.text('Refresh Access Status'), findsOneWidget);
  });
}
