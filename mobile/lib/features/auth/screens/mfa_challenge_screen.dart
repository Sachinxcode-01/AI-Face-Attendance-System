import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/core/network/api_service.dart';
import 'package:smartface_attendance/design_system/design_system.dart'
    hide PrimaryButton;
import 'package:smartface_attendance/features/auth/controllers/session_manager.dart';
import 'package:smartface_attendance/features/auth/widgets/auth_shared_widgets.dart';
import 'package:smartface_attendance/shared/widgets/toast_system.dart';

class MfaChallengeScreen extends StatefulWidget {
  final String? mfaToken;
  const MfaChallengeScreen({super.key, this.mfaToken});

  @override
  State<MfaChallengeScreen> createState() => _MfaChallengeScreenState();
}

class _MfaChallengeScreenState extends State<MfaChallengeScreen> {
  final _codeController = TextEditingController();
  bool _isLoading = false;

  @override
  void dispose() {
    _codeController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_isLoading) return;
    final token = widget.mfaToken?.trim() ?? '';
    final code = _codeController.text.trim();
    if (token.isEmpty) {
      AppToast.show(
        context,
        message: 'Verification session expired. Please sign in again.',
        type: ToastType.error,
      );
      context.go('/auth/login');
      return;
    }
    if (code.length < 6) {
      AppToast.show(
        context,
        message: 'Enter a valid 6-digit authenticator code or recovery code.',
        type: ToastType.warning,
      );
      return;
    }

    setState(() => _isLoading = true);
    try {
      final result = await ApiService.verifyMfaChallenge(token, code);
      if (!mounted) return;
      final accessToken = result['access_token'] ?? result['token'];
      if (accessToken != null && accessToken.toString().isNotEmpty) {
        HapticFeedback.mediumImpact();
        final session = context.read<SessionManager>();
        await session.applyAuthPayload(result);
        if (!mounted) return;
        context.go(session.routeForCurrentSession());
        return;
      }
      final err =
          result['detail'] ??
          result['message'] ??
          'Verification failed. Check your authenticator code.';
      AppToast.show(context, message: err.toString(), type: ToastType.error);
    } catch (_) {
      if (mounted) {
        AppToast.show(
          context,
          message: 'Unable to verify MFA right now. Try again.',
          type: ToastType.error,
        );
      }
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return AuthScreenLayout(
      title: 'Two-Factor Verification',
      subtitle:
          'Enter the 6-digit code from your authenticator app or a one-time recovery code.',
      onBackTap: () => context.go('/auth/login'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          UnderlineTextField(
            label: 'Verification Code',
            placeholder: '123456 or XXXX-XXXX',
            controller: _codeController,
            keyboardType: TextInputType.text,
          ),
          const SizedBox(height: 12),
          Text(
            'Privileged and MFA-enabled accounts require verified second-factor assurance before unlocking workspaces.',
            style: AppTextStyles.caption(
              context,
              color: isDark ? AppColors.textMutedDark : AppColors.textMuted,
            ),
          ),
          const SizedBox(height: 24),
          PrimaryButton(
            text: 'Verify & Continue',
            isLoading: _isLoading,
            onPressed: _submit,
          ),
        ],
      ),
    );
  }
}
