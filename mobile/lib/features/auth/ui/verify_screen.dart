import 'dart:async';

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';

/// Dual-mode 6-digit OTP verification screen:
/// - `mode == 'email'`: account email verification (`POST /auth/verify-email`)
/// - `mode == 'login'`: passwordless OTP login (`POST /auth/login-otp/verify`)
class VerifyScreen extends StatefulWidget {
  const VerifyScreen({
    super.key,
    this.initialEmail = '',
    this.mode = 'login',
  });

  final String initialEmail;
  final String mode;

  @override
  State<VerifyScreen> createState() => _VerifyScreenState();
}

class _VerifyScreenState extends State<VerifyScreen> {
  late final TextEditingController _emailCtrl;
  String _code = '';
  bool _done = false;
  int _cooldown = 0;
  Timer? _timer;
  String? _localError;

  bool get _isEmailVerify => widget.mode == 'email';

  @override
  void initState() {
    super.initState();
    _emailCtrl = TextEditingController(text: widget.initialEmail);
  }

  @override
  void dispose() {
    _timer?.cancel();
    _emailCtrl.dispose();
    super.dispose();
  }

  void _startCooldown() {
    _timer?.cancel();
    setState(() => _cooldown = 60);
    _timer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      if (_cooldown <= 1) {
        t.cancel();
        setState(() => _cooldown = 0);
      } else {
        setState(() => _cooldown--);
      }
    });
  }

  Future<void> _verify([String? overrideCode]) async {
    final otp = (overrideCode ?? _code).trim();
    final email = _emailCtrl.text.trim().toLowerCase();
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      setState(() => _localError = 'Enter a valid email address.');
      return;
    }
    if (!RegExp(r'^\d{6}$').hasMatch(otp)) {
      setState(() => _localError = 'Enter the full 6-digit numeric code.');
      return;
    }
    setState(() => _localError = null);

    final session = context.read<SessionController>();
    if (_isEmailVerify) {
      final ok = await session.verifyEmail(email, otp);
      if (mounted && ok) setState(() => _done = true);
    } else {
      await session.verifyLoginOtp(email, otp);
      // GoRouter redirect handles authenticated / mfa / workspaceSelection / pendingAccess.
    }
  }

  Future<void> _resend() async {
    if (_cooldown > 0) return;
    final email = _emailCtrl.text.trim().toLowerCase();
    if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(email)) {
      setState(() => _localError = 'Enter your email address first.');
      return;
    }
    setState(() => _localError = null);
    final session = context.read<SessionController>();
    final ok = _isEmailVerify
        ? await session.sendEmailVerification(email)
        : await session.sendLoginOtp(email);
    if (mounted && ok) _startCooldown();
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final displayError = _localError ?? session.error;

    return AuthScaffold(
      title: _isEmailVerify ? 'Verify your email' : 'Enter login code',
      subtitle: 'Enter the 6-digit confirmation code sent to your inbox.',
      badgeLabel: _isEmailVerify ? 'EMAIL VERIFICATION' : 'OTP SIGN-IN',
      onBack: () {
        session.clearMessages();
        context.go(AppRoutes.login);
      },
      footer: _done
          ? null
          : Center(
              child: TextButton(
                onPressed: (session.isBusy || _cooldown > 0) ? null : _resend,
                child: Text(
                  _cooldown > 0
                      ? 'Resend code in ${_cooldown}s'
                      : 'Didn\'t receive it? Resend code',
                  style: AppTypography.mono(
                    color: _cooldown > 0 ? p.textLow : p.accent,
                    size: 11,
                    weight: FontWeight.w600,
                  ),
                ),
              ),
            ),
      child: _done
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  width: 52,
                  height: 52,
                  margin: const EdgeInsets.only(bottom: AppSpacing.md),
                  decoration: BoxDecoration(
                    color: p.success.withValues(alpha: 0.14),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: p.success.withValues(alpha: 0.4),
                    ),
                  ),
                  child: Icon(
                    LucideIcons.shieldCheck,
                    size: 26,
                    color: p.success,
                  ),
                ),
                Text(
                  'Email verified',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 6),
                Text(
                  'Your campus email is now verified. Sign in to access your workspace.',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: AppSpacing.lg),
                AuthPrimaryButton(
                  label: 'Go to Sign In',
                  icon: LucideIcons.logIn,
                  success: true,
                  onPressed: () {
                    session.setNotice('Email verified. Sign in to continue.');
                    context.go(AppRoutes.login);
                  },
                ),
              ],
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AuthAlertBanner(
                  variant: AuthAlertVariant.error,
                  message: displayError,
                ),
                AuthAlertBanner(
                  variant: AuthAlertVariant.success,
                  message: displayError == null ? session.notice : null,
                ),
                if (widget.initialEmail.isEmpty) ...[
                  AuthField(
                    controller: _emailCtrl,
                    label: 'Account email',
                    hint: 'you@institution.edu',
                    icon: LucideIcons.mail,
                    keyboardType: TextInputType.emailAddress,
                    enabled: !session.isBusy,
                  ),
                  const SizedBox(height: AppSpacing.md),
                ] else ...[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    margin: const EdgeInsets.only(bottom: AppSpacing.md),
                    decoration: BoxDecoration(
                      color: p.bg1,
                      borderRadius: AppRadius.smAll,
                      border: Border.all(color: p.hairline),
                    ),
                    child: Row(
                      children: [
                        Icon(LucideIcons.mail, size: 15, color: p.accent),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            widget.initialEmail,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.mono(
                              color: p.textHi,
                              size: 12,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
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
                  onChanged: (v) => setState(() => _code = v),
                  onCompleted: (v) {
                    setState(() => _code = v);
                    _verify(v);
                  },
                ),
                const SizedBox(height: AppSpacing.lg),
                AuthPrimaryButton(
                  label: 'Verify Code',
                  icon: LucideIcons.shieldCheck,
                  loading: session.isBusy,
                  enabled: _code.length == 6,
                  onPressed: _verify,
                ),
              ],
            ),
    );
  }
}
