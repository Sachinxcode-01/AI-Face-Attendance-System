import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';

/// Unified 2-step Forgot Password & OTP Password Reset screen.
class ForgotResetPasswordScreen extends StatefulWidget {
  const ForgotResetPasswordScreen({
    super.key,
    this.startAtReset = false,
    this.initialEmail = '',
  });

  final bool startAtReset;
  final String initialEmail;

  @override
  State<ForgotResetPasswordScreen> createState() =>
      _ForgotResetPasswordScreenState();
}

class _ForgotResetPasswordScreenState extends State<ForgotResetPasswordScreen> {
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();

  late bool _otpStep;
  String _otp = '';
  String? _localError;

  @override
  void initState() {
    super.initState();
    _otpStep = widget.startAtReset;
    if (widget.initialEmail.isNotEmpty) {
      _emailCtrl.text = widget.initialEmail;
    }
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _confirmCtrl.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    final email = _emailCtrl.text.trim().toLowerCase();
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      setState(() => _localError = 'Enter a valid registered email address.');
      return;
    }
    setState(() => _localError = null);
    final ok = await context.read<SessionController>().forgotPassword(email);
    if (mounted && ok) {
      setState(() => _otpStep = true);
    }
  }

  Future<void> _resetPassword() async {
    final email = _emailCtrl.text.trim().toLowerCase();
    if (!RegExp(r'^\d{6}$').hasMatch(_otp)) {
      setState(() => _localError = 'Enter the 6-digit numeric passcode.');
      return;
    }
    final policy = PasswordPolicyResult.evaluate(_passwordCtrl.text);
    if (!policy.isValid) {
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

    final session = context.read<SessionController>();
    final ok = await session.resetPassword(
      email: email,
      otp: _otp,
      newPassword: _passwordCtrl.text,
    );
    if (mounted && ok) {
      session.setNotice('Password updated. Sign in with your new password.');
      context.go(AppRoutes.login);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final displayError = _localError ?? session.error;

    return AuthScaffold(
      title: _otpStep ? 'Set new password' : 'Reset your password',
      subtitle: _otpStep
          ? 'Enter the 6-digit OTP from your email and choose a strong password.'
          : 'We will send a one-time passcode to your registered campus email.',
      badgeLabel: 'ACCOUNT RECOVERY',
      onBack: () {
        session.clearMessages();
        context.go(AppRoutes.login);
      },
      footer: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          if (_otpStep)
            TextButton(
              onPressed: session.isBusy
                  ? null
                  : () {
                      session.clearMessages();
                      setState(() => _otpStep = false);
                    },
              child: Text(
                'Request new code',
                style: AppTypography.mono(color: p.accent, size: 11),
              ),
            )
          else
            TextButton(
              onPressed: () {
                session.clearMessages();
                context.go(AppRoutes.login);
              },
              child: Text(
                'Back to sign in',
                style: AppTypography.mono(color: p.textMid, size: 11),
              ),
            ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AuthAlertBanner(
            variant: AuthAlertVariant.error,
            message: displayError,
          ),
          AuthAlertBanner(
            variant: AuthAlertVariant.notice,
            message: displayError == null ? session.notice : null,
          ),
          AuthField(
            controller: _emailCtrl,
            label: 'Registered email',
            hint: 'you@institution.edu',
            icon: LucideIcons.mail,
            enabled: !session.isBusy && !_otpStep,
            keyboardType: TextInputType.emailAddress,
            autofillHints: const [AutofillHints.email],
          ),
          if (!_otpStep) ...[
            const SizedBox(height: AppSpacing.lg),
            AuthPrimaryButton(
              label: 'Send Reset Code',
              icon: LucideIcons.send,
              loading: session.isBusy,
              onPressed: _sendOtp,
            ),
          ] else ...[
            const SizedBox(height: AppSpacing.md),
            Text(
              '6-DIGIT PASSCODE',
              style: AppTypography.mono(
                color: p.textMid,
                size: 10.5,
                weight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            OtpCodeInput(
              enabled: !session.isBusy,
              onChanged: (v) => setState(() => _otp = v),
              onCompleted: (v) => setState(() => _otp = v),
            ),
            const SizedBox(height: AppSpacing.md),
            AuthField(
              controller: _passwordCtrl,
              label: 'New password',
              hint: 'Min. 8 chars or 12+ passphrase',
              icon: LucideIcons.lock,
              isPassword: true,
              enabled: !session.isBusy,
              autofillHints: const [AutofillHints.newPassword],
              onChanged: (_) => setState(() {}),
            ),
            PasswordStrengthMeter(password: _passwordCtrl.text),
            const SizedBox(height: AppSpacing.sm),
            AuthField(
              controller: _confirmCtrl,
              label: 'Confirm password',
              hint: 'Repeat new password',
              icon: LucideIcons.shieldCheck,
              isPassword: true,
              enabled: !session.isBusy,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => _resetPassword(),
            ),
            const SizedBox(height: AppSpacing.lg),
            AuthPrimaryButton(
              label: 'Reset Password',
              icon: LucideIcons.keyRound,
              loading: session.isBusy,
              onPressed: _resetPassword,
            ),
          ],
        ],
      ),
    );
  }
}
