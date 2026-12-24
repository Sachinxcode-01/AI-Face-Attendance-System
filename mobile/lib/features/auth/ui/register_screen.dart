import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/config/app_env.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';
import 'package:smartface_attendance/shared/widgets/legal_policies_sheet.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/turnstile_widget.dart';
import 'package:url_launcher/url_launcher.dart';

/// Production registration screen with exact website & backend policy parity:
/// - Full name, Email, Password + live 4-segment `PasswordStrengthMeter`
/// - Confirm password validation & optional institutional invitation code
/// - Terms & Privacy acknowledgement checkbox
/// - Google & GitHub SSO quick registration
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  final _inviteCtrl = TextEditingController();
  final _turnstileCtrl = TurnstileController();

  bool _showInvite = false;
  bool _acceptedTerms = false;
  String _turnstileToken = '';
  String? _localError;

  @override
  void initState() {
    super.initState();
    final session = context.read<SessionController>();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !session.isDemoMode) {
        session.loadAuthConfig();
      }
    });
  }

  @override
  void dispose() {
    _turnstileCtrl.dispose();
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _confirmCtrl.dispose();
    _inviteCtrl.dispose();
    super.dispose();
  }

  String _activeSitekey(SessionController session) {
    final serverKey = session.authConfig?.turnstileSitekey ?? '';
    if (serverKey.isNotEmpty) return serverKey;
    return AppEnv.turnstileSitekey;
  }

  bool _turnstileRequired(SessionController session) =>
      _activeSitekey(session).isNotEmpty &&
      (session.authConfig?.turnstileEnabled ??
          AppEnv.turnstileSitekey.isNotEmpty);

  Future<void> _submit() async {
    setState(() => _localError = null);
    if (!(_formKey.currentState?.validate() ?? false)) return;

    final policy = PasswordPolicyResult.evaluate(_passwordCtrl.text);
    if (!policy.isValid) {
      setState(
        () => _localError =
            'Use 8+ chars with upper, lower, number & symbol (or a 12+ char passphrase).',
      );
      return;
    }
    if (!_acceptedTerms) {
      setState(
        () => _localError =
            'Please agree to the Terms of Service and Privacy Policy.',
      );
      return;
    }

    final session = context.read<SessionController>();
    final email = _emailCtrl.text.trim().toLowerCase();
    final invite = _inviteCtrl.text.trim();

    if (_turnstileRequired(session) && _turnstileToken.isEmpty) {
      setState(
        () => _localError = 'Please complete the security verification check.',
      );
      return;
    }

    final res = await session.register(
      fullName: _nameCtrl.text,
      email: email,
      password: _passwordCtrl.text,
      confirmPassword: _confirmCtrl.text,
      invitationCode: invite.isEmpty ? null : invite,
      termsAccepted: _acceptedTerms,
      turnstileToken: _turnstileToken.isEmpty ? null : _turnstileToken,
    );
    if (!mounted) return;
    if (!res.ok) {
      if (_turnstileRequired(session)) _turnstileCtrl.reset();
      return;
    }

    if (res.hasToken) {
      // GoRouter redirect handles authenticated / pending / workspace states.
      return;
    }

    if (invite.isNotEmpty) {
      session.setNotice(
        'Account created. Verify your email, then sign in with your credentials.',
      );
      context.go(AppRoutes.login);
    } else {
      context.go(
        '${AppRoutes.verify}?email=${Uri.encodeQueryComponent(email)}&mode=email',
      );
    }
  }

  Future<void> _launchOAuth(OAuthProvider provider) async {
    final session = context.read<SessionController>();
    if (session.authConfig != null &&
        !session.authConfig!.isProviderEnabled(provider)) {
      setState(
        () => _localError =
            '${provider.shortLabel} sign-in is not configured on this server yet.',
      );
      return;
    }

    final target = session.buildOAuthUri(
      provider,
      mobileClient: !kIsWeb,
      redirectOrigin: kIsWeb ? Uri.base.origin : null,
    );
    try {
      final launched = await launchUrl(
        target,
        mode: kIsWeb
            ? LaunchMode.platformDefault
            : LaunchMode.externalApplication,
      );
      if (!launched && mounted) {
        setState(
          () => _localError = 'Could not launch ${provider.shortLabel} SSO.',
        );
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _localError = 'Could not launch ${provider.shortLabel} SSO.',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final displayError = _localError ?? session.error;

    return AuthScaffold(
      title: 'Create your account',
      subtitle:
          'Unified academic identity. Institutional roles are provisioned by enrolment or invite.',
      badgeLabel: 'IDENTITY ONBOARDING',
      onBack: () {
        session.clearMessages();
        context.go(AppRoutes.login);
      },
      footer: Wrap(
        alignment: WrapAlignment.center,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 4,
        children: [
          Text(
            'Already have an account?',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          InkWell(
            borderRadius: AppRadius.smAll,
            onTap: () {
              session.clearMessages();
              context.go(AppRoutes.login);
            },
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 2),
              child: Text(
                'Sign in',
                style: TextStyle(
                  fontSize: 12.5,
                  color: p.accent,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
        ],
      ),
      child: AutofillGroup(
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AuthAlertBanner(
                variant: AuthAlertVariant.error,
                message: displayError,
              ),
              AuthField(
                controller: _nameCtrl,
                label: 'Full name',
                hint: 'e.g. Aarav Sharma',
                icon: LucideIcons.user,
                enabled: !session.isBusy,
                autofillHints: const [AutofillHints.name],
                validator: (v) =>
                    (v?.trim().length ?? 0) < 2 ? 'Enter your full name' : null,
              ),
              const SizedBox(height: AppSpacing.sm),
              AuthField(
                controller: _emailCtrl,
                label: 'Email address',
                hint: 'you@institution.edu',
                icon: LucideIcons.mail,
                enabled: !session.isBusy,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                validator: (v) =>
                    !RegExp(
                      r'^[^\s@]+@[^\s@]+\.[^\s@]+$',
                    ).hasMatch(v?.trim() ?? '')
                    ? 'Enter a valid email address'
                    : null,
              ),
              const SizedBox(height: AppSpacing.sm),
              AuthField(
                controller: _passwordCtrl,
                label: 'Password',
                hint: 'Min. 8 chars or 12+ passphrase',
                icon: LucideIcons.lock,
                isPassword: true,
                enabled: !session.isBusy,
                autofillHints: const [AutofillHints.newPassword],
                onChanged: (_) => setState(() {}),
                validator: (v) =>
                    (v?.length ?? 0) < 8 ? 'Minimum 8 characters' : null,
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
                autofillHints: const [AutofillHints.newPassword],
                textInputAction: TextInputAction.done,
                validator: (v) =>
                    v != _passwordCtrl.text ? 'Passwords do not match' : null,
              ),
              const SizedBox(height: AppSpacing.xs),
              if (_showInvite) ...[
                const SizedBox(height: 6),
                AuthField(
                  controller: _inviteCtrl,
                  label: 'Invitation code (optional)',
                  hint: 'Paste institutional invite code',
                  icon: LucideIcons.ticket,
                  enabled: !session.isBusy,
                ),
              ] else
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    onPressed: () => setState(() => _showInvite = true),
                    icon: Icon(LucideIcons.ticket, size: 14, color: p.accent),
                    label: Text(
                      'Have an invitation code?',
                      style: AppTypography.mono(color: p.accent, size: 11),
                    ),
                  ),
                ),
              const SizedBox(height: AppSpacing.xs),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 24,
                    height: 24,
                    child: Checkbox(
                      value: _acceptedTerms,
                      activeColor: p.accent,
                      checkColor: p.onAccent,
                      side: BorderSide(color: p.hairlineStrong),
                      onChanged: session.isBusy
                          ? null
                          : (v) => setState(() => _acceptedTerms = v ?? false),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(top: 3),
                      child: Wrap(
                        spacing: 4,
                        runSpacing: 2,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            'I agree to the',
                            style: TextStyle(fontSize: 12, color: p.textMid),
                          ),
                          GestureDetector(
                            onTap: () => showLegalPoliciesSheet(
                              context,
                              initialTab: LegalTab.terms,
                            ),
                            child: Text(
                              'Terms of Service',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.accent,
                                fontWeight: FontWeight.w600,
                                decoration: TextDecoration.underline,
                                decorationColor: p.accent,
                              ),
                            ),
                          ),
                          Text(
                            'and',
                            style: TextStyle(fontSize: 12, color: p.textMid),
                          ),
                          GestureDetector(
                            onTap: () => showLegalPoliciesSheet(
                              context,
                              initialTab: LegalTab.privacy,
                            ),
                            child: Text(
                              'Privacy Policy.',
                              style: TextStyle(
                                fontSize: 12,
                                color: p.accent,
                                fontWeight: FontWeight.w600,
                                decoration: TextDecoration.underline,
                                decorationColor: p.accent,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              if (_turnstileRequired(session)) ...[
                TurnstileWidget(
                  sitekey: _activeSitekey(session),
                  action: 'signup',
                  controller: _turnstileCtrl,
                  onToken: (token) {
                    if (mounted) setState(() => _turnstileToken = token);
                  },
                ),
                const SizedBox(height: AppSpacing.sm),
              ],
              AuthPrimaryButton(
                label: 'Create Account',
                icon: LucideIcons.userPlus,
                loading: session.isBusy,
                onPressed: _submit,
              ),
              const SizedBox(height: AppSpacing.md),
              const AuthDivider(label: 'or register with'),
              const SizedBox(height: AppSpacing.sm),
              OAuthProviderButton(
                provider: OAuthProvider.google,
                enabled:
                    !session.isBusy &&
                    (session.authConfig?.googleEnabled ?? true),
                onTap: () => _launchOAuth(OAuthProvider.google),
              ),
              const SizedBox(height: AppSpacing.xs),
              Row(
                children: [
                  Expanded(
                    child: OAuthProviderButton(
                      provider: OAuthProvider.github,
                      compact: true,
                      enabled:
                          !session.isBusy &&
                          (session.authConfig?.githubEnabled ?? true),
                      onTap: () => _launchOAuth(OAuthProvider.github),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: OAuthProviderButton(
                      provider: OAuthProvider.linkedin,
                      compact: true,
                      enabled:
                          !session.isBusy &&
                          (session.authConfig?.linkedinEnabled ?? true),
                      onTap: () => _launchOAuth(OAuthProvider.linkedin),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
