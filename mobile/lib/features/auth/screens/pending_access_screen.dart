import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/features/auth/controllers/session_manager.dart';
import 'package:smartface_attendance/features/auth/widgets/auth_shared_widgets.dart';
import 'package:smartface_attendance/design_system/design_system.dart'
    hide PrimaryButton;
import 'package:smartface_attendance/shared/widgets/toast_system.dart';

class PendingAccessScreen extends StatefulWidget {
  const PendingAccessScreen({super.key});

  @override
  State<PendingAccessScreen> createState() => _PendingAccessScreenState();
}

class _PendingAccessScreenState extends State<PendingAccessScreen> {
  bool _checking = false;

  Future<void> _recheckStatus() async {
    if (_checking) return;
    setState(() => _checking = true);
    try {
      final session = context.read<SessionManager>();
      await session.refreshUserProfile();
      if (!mounted) return;
      if (session.workspaces.isNotEmpty) {
        context.go(session.routeForCurrentSession());
      } else {
        AppToast.show(
          context,
          message: 'No active institutional membership activated yet.',
          type: ToastType.info,
        );
      }
    } finally {
      if (mounted) setState(() => _checking = false);
    }
  }

  String _describeState(String? state) {
    switch (state) {
      case 'email_verification_required':
        return 'Your email address must be verified before institutional workspaces can unlock.';
      case 'invitation_required':
        return 'Your account is authenticated, but you do not yet have an accepted institutional invitation or enrolment.';
      case 'institutional_approval_pending':
        return 'Your institutional membership or admission verification is awaiting administrator approval.';
      case 'membership_suspended':
      case 'institution_suspended':
        return 'Your institutional membership or campus workspace is currently suspended. Contact your institution administrator.';
      case 'membership_revoked':
        return 'Your prior institutional membership was revoked. Use an authorized invitation or another active membership to regain access.';
      case 'account_restricted':
        return 'This account has been restricted by security policy.';
      default:
        return 'Your SmartFace identity is ready, but no authorised institutional workspace is currently active.';
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionManager>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return AuthScreenLayout(
      title: 'Access Pending Activation',
      subtitle: 'Institutional verification protects student and faculty data.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              color: isDark
                  ? Colors.amber.withValues(alpha: 0.08)
                  : Colors.amber.withValues(alpha: 0.12),
              border: Border.all(color: Colors.amber.withValues(alpha: 0.35)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  session.email ?? 'Signed in user',
                  style: AppTextStyles.body(context, weight: FontWeight.w700),
                ),
                const SizedBox(height: 6),
                Text(
                  _describeState(session.accountState),
                  style: AppTextStyles.caption(context),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          PrimaryButton(
            text: 'Check Activation Status',
            isLoading: _checking,
            onPressed: _recheckStatus,
          ),
          if (session.accountState == 'email_verification_required') ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: () => context.go('/auth/otp', extra: session.email),
              icon: const Icon(Icons.mark_email_read_outlined),
              label: const Text('Verify Email with OTP'),
            ),
          ],
          const SizedBox(height: 12),
          TextButton.icon(
            onPressed: () async {
              await session.logout();
              if (context.mounted) context.go('/auth/login');
            },
            icon: const Icon(Icons.logout_rounded, size: 18),
            label: const Text('Sign Out & Switch Account'),
          ),
        ],
      ),
    );
  }
}
