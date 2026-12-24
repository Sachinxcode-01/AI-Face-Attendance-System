import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/config/app_env.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/turnstile_widget.dart';
import 'package:url_launcher/url_launcher.dart';

/// Production Sign-In screen with full website feature parity:
/// - Segmented **Password** / **Email OTP** sign-in modes
/// - Remember me (encrypted email persistence) & last-workspace preference
/// - Forgot Password, Verify Email, and Accept Invitation links
/// - Real **Google, GitHub & LinkedIn OAuth SSO** launch
/// - Collapsible Offline Preview chip drawer for instant role exploration
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _turnstileCtrl = TurnstileController();

  bool _otpMode = false;
  bool _rememberMe = true;
  bool _succeeded = false;
  bool _showDemo = false;
  String _turnstileToken = '';
  String? _localError;

  @override
  void initState() {
    super.initState();
    final session = context.read<SessionController>();
    final remembered = session.rememberedEmail;
    if (remembered != null && remembered.isNotEmpty) {
      _emailCtrl.text = remembered;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !session.isDemoMode) {
        session.loadAuthConfig();
      }
    });
  }

  @override
  void dispose() {
    _turnstileCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  String _activeSitekey(SessionController session) {
    final serverKey = session.authConfig?.turnstileSitekey ?? '';
    if (serverKey.isNotEmpty) return serverKey;
    return AppEnv.turnstileSitekey;
  }

  bool _turnstileRequired(SessionController session) =>
      _activeSitekey(session).isNotEmpty &&
      (session.authConfig?.turnstileEnabled ?? AppEnv.turnstileSitekey.isNotEmpty);

  Future<void> _submit() async {
    if (_succeeded || !(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _localError = null);

    final session = context.read<SessionController>();
    final email = _emailCtrl.text.trim().toLowerCase();

    if (_otpMode) {
      final ok = await session.sendLoginOtp(email);
      if (!mounted) return;
      if (ok) {
        context.push(
          '${AppRoutes.verify}?email=${Uri.encodeQueryComponent(email)}&mode=login',
        );
      }
      return;
    }

    if (_turnstileRequired(session) && _turnstileToken.isEmpty) {
      setState(
        () => _localError = 'Please complete the security verification check.',
      );
      return;
    }

    final ok = await session.login(
      email,
      _passwordCtrl.text,
      rememberMe: _rememberMe,
      turnstileToken: _turnstileToken.isEmpty ? null : _turnstileToken,
    );
    if (!mounted) return;
    if (!ok) {
      if (_turnstileRequired(session)) _turnstileCtrl.reset();
      return;
    }

    if (session.status == SessionStatus.authenticated ||
        session.status == SessionStatus.workspaceSelection ||
        session.status == SessionStatus.pendingAccess) {
      setState(() => _succeeded = true);
    }
  }

  Future<void> _launchOAuth(OAuthProvider provider) async {
    final session = context.read<SessionController>();
    session.clearMessages();
    setState(() => _localError = null);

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
          () => _localError =
              'Could not open ${provider.shortLabel} sign-in. Check backend URL.',
        );
      }
    } catch (_) {
      if (mounted) {
        setState(
          () => _localError =
              'Unable to launch ${provider.shortLabel} sign-in on this device.',
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final busy = session.isBusy || _succeeded;
    final displayError = _localError ?? session.error;

    return AuthScaffold(
      title: 'Welcome back to SmartFace',
      subtitle: 'Sign in to securely access your academic workspace.',
      badgeLabel: _otpMode ? 'PASSWORDLESS OTP' : 'ZERO-TRUST AUTH',
      footer: Column(
        children: [
          Wrap(
            alignment: WrapAlignment.center,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 4,
            children: [
              Text(
                'New to SmartFace?',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              InkWell(
                borderRadius: AppRadius.smAll,
                onTap: () {
                  session.clearMessages();
                  context.go(AppRoutes.register);
                },
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 4,
                    vertical: 2,
                  ),
                  child: Text(
                    'Create account',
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
          const SizedBox(height: AppSpacing.xs),
          Wrap(
            alignment: WrapAlignment.center,
            spacing: 14,
            runSpacing: 6,
            children: [
              _FooterLink(
                icon: LucideIcons.ticket,
                label: 'Accept Invite',
                onTap: () {
                  session.clearMessages();
                  context.push(AppRoutes.acceptInvitation);
                },
              ),
              _FooterLink(
                icon: LucideIcons.mailCheck,
                label: 'Verify Email',
                onTap: () {
                  session.clearMessages();
                  final e = _emailCtrl.text.trim();
                  final q = e.isNotEmpty
                      ? '?email=${Uri.encodeQueryComponent(e)}&mode=email'
                      : '?mode=email';
                  context.push('${AppRoutes.verify}$q');
                },
              ),
            ],
          ),
        ],
      ),
      child: AutofillGroup(
        child: Form(
          key: _formKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // ── Password / Email OTP Segmented Switcher ──────────────
              Container(
                padding: const EdgeInsets.all(3),
                decoration: BoxDecoration(
                  color: p.bg1,
                  borderRadius: AppRadius.smAll,
                  border: Border.all(color: p.hairline),
                ),
                child: Row(
                  children: [
                    _SegmentButton(
                      icon: LucideIcons.keyRound,
                      label: 'Password',
                      active: !_otpMode,
                      onTap: busy
                          ? null
                          : () {
                              session.clearMessages();
                              setState(() {
                                _otpMode = false;
                                _localError = null;
                              });
                            },
                    ),
                    _SegmentButton(
                      icon: LucideIcons.mail,
                      label: 'Email OTP',
                      active: _otpMode,
                      onTap: busy
                          ? null
                          : () {
                              session.clearMessages();
                              setState(() {
                                _otpMode = true;
                                _localError = null;
                              });
                            },
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),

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
                label: 'Email address',
                hint: 'you@institution.edu',
                icon: LucideIcons.mail,
                enabled: !busy,
                keyboardType: TextInputType.emailAddress,
                autofillHints: const [AutofillHints.email],
                textInputAction: _otpMode
                    ? TextInputAction.done
                    : TextInputAction.next,
                onSubmitted: _otpMode ? (_) => _submit() : null,
                validator: (v) {
                  final val = v?.trim() ?? '';
                  if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch(val)) {
                    return 'Enter a valid email address';
                  }
                  return null;
                },
              ),

              Builder(
                builder: (context) {
                  final body = _otpMode
                      ? Padding(
                          padding: const EdgeInsets.only(top: AppSpacing.xs),
                          child: Text(
                            'We will email a 6-digit one-time passcode to sign you in without a password.',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        )
                      : Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const SizedBox(height: AppSpacing.sm),
                            AuthField(
                              controller: _passwordCtrl,
                              label: 'Password',
                              hint: 'Enter your password',
                              icon: LucideIcons.lock,
                              isPassword: true,
                              enabled: !busy,
                              autofillHints: const [AutofillHints.password],
                              textInputAction: TextInputAction.done,
                              onSubmitted: (_) => _submit(),
                              trailingLabel: InkWell(
                                borderRadius: AppRadius.smAll,
                                onTap: () {
                                  session.clearMessages();
                                  context.push(AppRoutes.forgotPassword);
                                },
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 4,
                                    vertical: 2,
                                  ),
                                  child: Text(
                                    'Forgot?',
                                    style: AppTypography.mono(
                                      color: p.accent,
                                      size: 10.5,
                                      weight: FontWeight.w600,
                                    ),
                                  ),
                                ),
                              ),
                              validator: (v) => (v ?? '').isEmpty
                                  ? 'Enter your password'
                                  : null,
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            Row(
                              children: [
                                SizedBox(
                                  width: 22,
                                  height: 22,
                                  child: Checkbox(
                                    value: _rememberMe,
                                    activeColor: p.accent,
                                    checkColor: p.onAccent,
                                    side: BorderSide(color: p.hairlineStrong),
                                    onChanged: busy
                                        ? null
                                        : (v) => setState(
                                            () => _rememberMe = v ?? true,
                                          ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: GestureDetector(
                                    onTap: busy
                                        ? null
                                        : () => setState(
                                            () => _rememberMe = !_rememberMe,
                                          ),
                                    child: Text(
                                      'Remember email on this device',
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: p.textMid,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        );
                  if (AppMotion.isReducedMotion(context)) return body;
                  return AnimatedSize(
                    duration: AppMotion.normal,
                    curve: AppMotion.easeOutExpo,
                    child: body,
                  );
                },
              ),
              const SizedBox(height: AppSpacing.md),

              if (!_otpMode && _turnstileRequired(session)) ...[
                TurnstileWidget(
                  sitekey: _activeSitekey(session),
                  action: 'login',
                  controller: _turnstileCtrl,
                  onToken: (token) {
                    if (mounted) setState(() => _turnstileToken = token);
                  },
                ),
                const SizedBox(height: AppSpacing.sm),
              ],

              AuthPrimaryButton(
                label: _succeeded
                    ? 'Signed in'
                    : (_otpMode ? 'Send One-Time Code' : 'Sign In'),
                icon: _otpMode ? LucideIcons.send : LucideIcons.logIn,
                loading: session.isBusy,
                success: _succeeded,
                enabled: !busy,
                onPressed: _submit,
              ),

              const SizedBox(height: AppSpacing.md),
              const AuthDivider(label: 'or continue with'),
              const SizedBox(height: AppSpacing.sm),

              // ── Official SSO Providers (Google / GitHub / LinkedIn) ──
              OAuthProviderButton(
                provider: OAuthProvider.google,
                enabled: !busy &&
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
                      enabled: !busy &&
                          (session.authConfig?.githubEnabled ?? true),
                      onTap: () => _launchOAuth(OAuthProvider.github),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: OAuthProviderButton(
                      provider: OAuthProvider.linkedin,
                      compact: true,
                      enabled: !busy &&
                          (session.authConfig?.linkedinEnabled ?? true),
                      onTap: () => _launchOAuth(OAuthProvider.linkedin),
                    ),
                  ),
                ],
              ),

              const SizedBox(height: AppSpacing.md),
              // ── Collapsible Offline Preview Drawer ───────────────────
              InkWell(
                borderRadius: AppRadius.smAll,
                onTap: () => setState(() => _showDemo = !_showDemo),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      LivePulseDot(color: p.accent2, size: 5.5),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(
                          'OFFLINE PREVIEW MODE',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppTypography.mono(
                            color: p.accent2,
                            size: 10,
                            weight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const SizedBox(width: 4),
                      Icon(
                        _showDemo
                            ? LucideIcons.chevronUp
                            : LucideIcons.chevronDown,
                        size: 14,
                        color: p.accent2,
                      ),
                    ],
                  ),
                ),
              ),
              if (_showDemo)
                Padding(
                  padding: const EdgeInsets.only(top: AppSpacing.xs),
                  child: Wrap(
                    alignment: WrapAlignment.center,
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final ws in RoleWorkspace.values)
                        InkWell(
                          borderRadius: AppRadius.pillAll,
                          onTap: () {
                            HapticFeedback.selectionClick();
                            session.enterDemoMode(workspace: ws);
                          },
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 6,
                            ),
                            decoration: BoxDecoration(
                              color: p.bg1,
                              borderRadius: AppRadius.pillAll,
                              border: Border.all(
                                color: p.hairlineStrong,
                              ),
                            ),
                            child: Text(
                              ws.label,
                              style: TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w600,
                                color: p.textHi,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SegmentButton extends StatelessWidget {
  const _SegmentButton({
    required this.icon,
    required this.label,
    required this.active,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Expanded(
      child: Semantics(
        selected: active,
        button: true,
        label: label,
        child: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: onTap == null
              ? null
              : () {
                  HapticFeedback.selectionClick();
                  onTap!();
                },
          child: AnimatedContainer(
            duration: AppMotion.resolve(context, AppMotion.fast),
            height: 36,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: active ? p.panel : Colors.transparent,
              borderRadius: BorderRadius.circular(8),
              border: active ? Border.all(color: p.hairlineStrong) : null,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  icon,
                  size: 14,
                  color: active ? p.accent : p.textLow,
                ),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(
                    label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: active ? FontWeight.w700 : FontWeight.w500,
                      color: active ? p.textHi : p.textLow,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _FooterLink extends StatelessWidget {
  const _FooterLink({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return InkWell(
      borderRadius: AppRadius.smAll,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 12.5, color: p.textLow),
            const SizedBox(width: 4),
            Text(
              label,
              style: AppTypography.mono(color: p.textMid, size: 10.5),
            ),
          ],
        ),
      ),
    );
  }
}
