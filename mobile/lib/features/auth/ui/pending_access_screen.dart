import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_ui_kit.dart';

/// Displays all 7 backend `account_state` pending/restricted access screens
/// with live workspace refresh, email verification, invite activation, and sign out.
class PendingAccessScreen extends StatelessWidget {
  const PendingAccessScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();
    final stateKey = session.accountState ?? 'institutional_approval_pending';
    final info = _StateInfo.resolve(stateKey);
    final toneColor = info.restricted ? p.danger : p.warning;

    return AuthScaffold(
      title: info.title,
      subtitle: 'SmartFace separates your identity from institutional access.',
      badgeLabel: info.restricted ? 'ACCESS RESTRICTED' : 'ACCESS PENDING',
      footer: Row(
        children: [
          Expanded(
            child: Text(
              session.user?.email ?? 'Signed-in identity',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AppTypography.mono(color: p.textLow, size: 11),
            ),
          ),
          TextButton.icon(
            onPressed: () async {
              await session.logout();
              if (context.mounted) context.go(AppRoutes.login);
            },
            icon: Icon(LucideIcons.logOut, size: 14, color: p.danger),
            label: Text(
              'Sign out',
              style: TextStyle(
                color: p.danger,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          AuthAlertBanner(
            variant: AuthAlertVariant.error,
            message: session.error,
          ),
          AuthAlertBanner(
            variant: AuthAlertVariant.notice,
            message: session.error == null ? session.notice : null,
          ),
          Container(
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: toneColor.withValues(alpha: 0.12),
              borderRadius: AppRadius.smAll,
              border: Border.all(color: toneColor.withValues(alpha: 0.4)),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(info.icon, size: 20, color: toneColor),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        info.message,
                        style: TextStyle(
                          fontSize: 13,
                          color: p.textHi,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'State: ${stateKey.replaceAll('_', ' ')}',
                        style: AppTypography.mono(
                          color: toneColor,
                          size: 10.5,
                          weight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          AuthPrimaryButton(
            label: 'Refresh Access Status',
            icon: LucideIcons.refreshCw,
            loading: session.isBusy,
            onPressed: session.refreshWorkspaces,
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              if (session.user?.emailVerified != true) ...[
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () {
                      final email = session.user?.email ?? '';
                      final q = email.isNotEmpty
                          ? '?email=${Uri.encodeQueryComponent(email)}&mode=email'
                          : '?mode=email';
                      context.push('${AppRoutes.verify}$q');
                    },
                    icon: const Icon(LucideIcons.mailCheck, size: 15),
                    label: const Text('Verify Email'),
                  ),
                ),
                const SizedBox(width: AppSpacing.xs),
              ],
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => context.push(AppRoutes.acceptInvitation),
                  icon: const Icon(LucideIcons.ticket, size: 15),
                  label: const Text('Use Invite'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _StateInfo {
  const _StateInfo(this.title, this.message, this.icon, this.restricted);
  final String title;
  final String message;
  final IconData icon;
  final bool restricted;

  static _StateInfo resolve(String key) => switch (key) {
    'email_verification_required' => const _StateInfo(
      'Verify your email',
      'Your account is ready, but email verification is required before workspaces unlock.',
      LucideIcons.mailCheck,
      false,
    ),
    'invitation_required' => const _StateInfo(
      'Invitation required',
      'No active institutional role is assigned yet. Enter your invitation code to continue.',
      LucideIcons.ticket,
      false,
    ),
    'membership_suspended' => const _StateInfo(
      'Membership suspended',
      'Your membership for this institution is currently suspended. Contact your admin.',
      LucideIcons.shieldAlert,
      true,
    ),
    'institution_suspended' => const _StateInfo(
      'Institution suspended',
      'This institution is temporarily inactive. Contact your institutional coordinator.',
      LucideIcons.triangleAlert,
      true,
    ),
    'membership_revoked' => const _StateInfo(
      'Access revoked',
      'Your institutional workspace membership has been revoked.',
      LucideIcons.shieldAlert,
      true,
    ),
    'account_restricted' => const _StateInfo(
      'Account restricted',
      'This account is restricted or archived. Contact your administrator for review.',
      LucideIcons.shieldAlert,
      true,
    ),
    _ => const _StateInfo(
      'Access pending approval',
      'An institution administrator must approve your enrolment before your workspace activates.',
      LucideIcons.clock,
      false,
    ),
  };
}
