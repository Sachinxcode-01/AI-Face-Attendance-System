import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';

/// Handles `smartface://auth/oauth/callback?provider=...#handoff=...`
/// (and web callback URLs) by exchanging the single-use handoff token via
/// `POST /api/v1/auth/oauth/exchange`.
class OAuthCallbackScreen extends StatefulWidget {
  const OAuthCallbackScreen({
    super.key,
    this.provider = '',
    this.handoffToken = '',
    this.errorCode = '',
  });

  final String provider;
  final String handoffToken;
  final String errorCode;

  @override
  State<OAuthCallbackScreen> createState() => _OAuthCallbackScreenState();
}

class _OAuthCallbackScreenState extends State<OAuthCallbackScreen> {
  String? _error;
  bool _ran = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _finalize());
  }

  Future<void> _finalize() async {
    if (_ran || !mounted) return;
    _ran = true;

    if (widget.errorCode.isNotEmpty) {
      setState(() {
        _error = _friendlyError(widget.errorCode, widget.provider);
      });
      return;
    }

    if (widget.handoffToken.isEmpty) {
      setState(() {
        _error = 'Missing OAuth sign-in token. Please try signing in again.';
      });
      return;
    }

    final ok = await context.read<SessionController>().completeOAuthHandoff(
      widget.handoffToken,
    );
    if (!mounted || ok) return;
    setState(() {
      _error =
          context.read<SessionController>().error ??
          'Unable to complete ${widget.provider.isEmpty ? 'SSO' : widget.provider} sign-in.';
    });
  }

  String _friendlyError(String code, String provider) {
    final name = provider.isEmpty
        ? 'SSO'
        : '${provider[0].toUpperCase()}${provider.substring(1)}';
    return switch (code) {
      'oauth_cancelled' => '$name sign-in was cancelled.',
      'oauth_unconfigured' =>
        '$name sign-in is not configured on the server yet.',
      'invalid_oauth_state' =>
        'Sign-in session expired. Please start again.',
      'unverified_email' =>
        '$name did not return a verified email address.',
      _ => 'Unable to complete $name sign-in ($code).',
    };
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return AuthScaffold(
      title: _error == null ? 'Completing sign-in' : 'Sign-in interrupted',
      subtitle: _error == null
          ? 'Exchanging your verified SSO session securely…'
          : 'Your account was not modified.',
      badgeLabel: widget.provider.isEmpty
          ? 'SSO CALLBACK'
          : '${widget.provider.toUpperCase()} SSO',
      child: _error == null
          ? Padding(
              padding: const EdgeInsets.symmetric(vertical: AppSpacing.lg),
              child: Column(
                children: [
                  CircularProgressIndicator(color: p.accent, strokeWidth: 2.5),
                  const SizedBox(height: AppSpacing.md),
                  Text(
                    'Verifying workspace access…',
                    style: Theme.of(context).textTheme.bodyMedium,
                  ),
                ],
              ),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                AuthAlertBanner(
                  variant: AuthAlertVariant.error,
                  message: _error,
                ),
                const SizedBox(height: AppSpacing.sm),
                AuthPrimaryButton(
                  label: 'Back to Sign In',
                  icon: LucideIcons.arrowLeft,
                  onPressed: () {
                    context.read<SessionController>().clearMessages();
                    context.go(AppRoutes.login);
                  },
                ),
              ],
            ),
    );
  }
}
