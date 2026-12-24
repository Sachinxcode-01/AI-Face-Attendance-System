import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';

/// Two-factor authentication challenge supporting 6-digit TOTP codes or backup
/// recovery codes (`XXXX-XXXX`) against `POST /api/v1/auth/mfa/challenge`.
class MfaChallengeScreen extends StatefulWidget {
  const MfaChallengeScreen({super.key});

  @override
  State<MfaChallengeScreen> createState() => _MfaChallengeScreenState();
}

class _MfaChallengeScreenState extends State<MfaChallengeScreen> {
  final _codeCtrl = TextEditingController();
  String? _localError;

  @override
  void dispose() {
    _codeCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final code = _codeCtrl.text.trim();
    if (code.length < 6) {
      setState(
        () => _localError = 'Enter your 6-digit authenticator or recovery code.',
      );
      return;
    }
    setState(() => _localError = null);
    await context.read<SessionController>().submitMfaCode(code);
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final displayError = _localError ?? session.error;

    return AuthScaffold(
      title: 'Two-factor authentication',
      subtitle:
          'Enter the 6-digit code from your authenticator app or a backup recovery code.',
      badgeLabel: 'MFA STEP-UP',
      onBack: () {
        session.cancelMfa();
        context.go(AppRoutes.login);
      },
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AuthAlertBanner(
            variant: AuthAlertVariant.error,
            message: displayError,
          ),
          AuthField(
            controller: _codeCtrl,
            label: 'Authenticator or recovery code',
            hint: '123456 or XXXX-XXXX',
            icon: LucideIcons.shieldCheck,
            enabled: !session.isBusy,
            autofillHints: const [AutofillHints.oneTimeCode],
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: AppSpacing.lg),
          AuthPrimaryButton(
            label: 'Verify & Sign In',
            icon: LucideIcons.shieldCheck,
            loading: session.isBusy,
            onPressed: _submit,
          ),
        ],
      ),
    );
  }
}
