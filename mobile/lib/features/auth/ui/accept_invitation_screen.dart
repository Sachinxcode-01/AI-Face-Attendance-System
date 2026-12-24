import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';

/// Accept institutional invitation screen wired to `POST /api/v1/auth/invitations/accept`.
class AcceptInvitationScreen extends StatefulWidget {
  const AcceptInvitationScreen({super.key, this.initialToken = ''});

  final String initialToken;

  @override
  State<AcceptInvitationScreen> createState() => _AcceptInvitationScreenState();
}

class _AcceptInvitationScreenState extends State<AcceptInvitationScreen> {
  final _tokenCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  String? _localError;

  @override
  void initState() {
    super.initState();
    if (widget.initialToken.isNotEmpty) {
      _tokenCtrl.text = widget.initialToken;
    }
  }

  @override
  void dispose() {
    _tokenCtrl.dispose();
    _nameCtrl.dispose();
    _passwordCtrl.dispose();
    _confirmCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final token = _tokenCtrl.text.trim();
    final name = _nameCtrl.text.trim();
    if (token.length < 8) {
      setState(() => _localError = 'Paste a valid invitation token.');
      return;
    }
    if (name.length < 2) {
      setState(() => _localError = 'Enter your full name.');
      return;
    }
    if (!PasswordPolicyResult.evaluate(_passwordCtrl.text).isValid) {
      setState(
        () => _localError =
            'Use 8+ chars with upper, lower, number & symbol (or 12+ passphrase).',
      );
      return;
    }
    if (_passwordCtrl.text != _confirmCtrl.text) {
      setState(() => _localError = 'Passwords do not match.');
      return;
    }
    setState(() => _localError = null);

    await context.read<SessionController>().acceptInvitation(
      token: token,
      fullName: name,
      password: _passwordCtrl.text,
    );
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionController>();
    final displayError = _localError ?? session.error;

    return AuthScaffold(
      title: 'Accept invitation',
      subtitle:
          'Complete your profile and set a strong password to activate your institutional role.',
      badgeLabel: 'INVITE ACTIVATION',
      onBack: () {
        session.clearMessages();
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
            controller: _tokenCtrl,
            label: 'Invitation token',
            hint: 'Paste invitation token',
            icon: LucideIcons.ticket,
            enabled: !session.isBusy,
          ),
          const SizedBox(height: AppSpacing.sm),
          AuthField(
            controller: _nameCtrl,
            label: 'Full name',
            hint: 'Your full name',
            icon: LucideIcons.user,
            enabled: !session.isBusy,
            autofillHints: const [AutofillHints.name],
          ),
          const SizedBox(height: AppSpacing.sm),
          AuthField(
            controller: _passwordCtrl,
            label: 'Password',
            hint: 'Min. 8 chars or 12+ passphrase',
            icon: LucideIcons.lock,
            isPassword: true,
            enabled: !session.isBusy,
            onChanged: (_) => setState(() {}),
          ),
          PasswordStrengthMeter(password: _passwordCtrl.text),
          const SizedBox(height: AppSpacing.sm),
          AuthField(
            controller: _confirmCtrl,
            label: 'Confirm password',
            hint: 'Repeat password',
            icon: LucideIcons.shieldCheck,
            isPassword: true,
            enabled: !session.isBusy,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _submit(),
          ),
          const SizedBox(height: AppSpacing.lg),
          AuthPrimaryButton(
            label: 'Activate Account',
            icon: LucideIcons.userCheck,
            loading: session.isBusy,
            onPressed: _submit,
          ),
        ],
      ),
    );
  }
}
