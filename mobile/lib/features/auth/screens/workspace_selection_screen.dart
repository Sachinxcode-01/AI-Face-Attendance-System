import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/constants/app_constants.dart';
import 'package:smartface_attendance/core/network/api_service.dart';
import 'package:smartface_attendance/design_system/design_system.dart'
    hide PrimaryButton;
import 'package:smartface_attendance/features/auth/controllers/session_manager.dart';
import 'package:smartface_attendance/features/auth/widgets/auth_shared_widgets.dart';
import 'package:smartface_attendance/shared/widgets/toast_system.dart';

class WorkspaceSelectionScreen extends StatefulWidget {
  const WorkspaceSelectionScreen({super.key});

  @override
  State<WorkspaceSelectionScreen> createState() =>
      _WorkspaceSelectionScreenState();
}

class _WorkspaceSelectionScreenState extends State<WorkspaceSelectionScreen> {
  String? _selectingId;
  bool _rememberChoice = true;
  bool _loadingList = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _refreshList());
  }

  Future<void> _refreshList() async {
    final session = context.read<SessionManager>();
    if (session.workspaces.isNotEmpty) return;
    setState(() => _loadingList = true);
    await session.refreshUserProfile();
    if (mounted) setState(() => _loadingList = false);
  }

  Future<void> _selectWorkspace(Map<String, dynamic> ws, {String? mfaCode}) async {
    final wsId = ws['id']?.toString() ?? '';
    if (wsId.isEmpty || _selectingId != null) return;

    setState(() => _selectingId = wsId);
    try {
      final result = await ApiService.selectWorkspace(
        wsId,
        rememberWorkspace: _rememberChoice,
        mfaCode: mfaCode,
      );
      if (!mounted) return;

      if (result['step_up_required'] == true ||
          result['error_code'] == 'MFA_STEP_UP_REQUIRED') {
        setState(() => _selectingId = null);
        final code = await _promptStepUpDialog(ws);
        if (code != null && code.isNotEmpty && mounted) {
          await _selectWorkspace(ws, mfaCode: code);
        }
        return;
      }

      if (result['mfa_enrollment_required'] == true ||
          result['error_code'] == 'MFA_ENROLLMENT_REQUIRED') {
        AppToast.show(
          context,
          message:
              result['detail']?.toString() ??
              'Two-factor authentication enrollment is required for this workspace.',
          type: ToastType.warning,
        );
        return;
      }

      final token = result['access_token'] ?? result['token'];
      if (token != null && token.toString().isNotEmpty) {
        HapticFeedback.lightImpact();
        final session = context.read<SessionManager>();
        await session.applyAuthPayload(result);
        if (!mounted) return;
        context.go(session.routeForCurrentSession());
        return;
      }

      AppToast.show(
        context,
        message:
            (result['detail'] ??
                    result['message'] ??
                    'Unable to activate workspace.')
                .toString(),
        type: ToastType.error,
      );
    } finally {
      if (mounted) setState(() => _selectingId = null);
    }
  }

  Future<String?> _promptStepUpDialog(Map<String, dynamic> ws) async {
    final ctrl = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Step-Up MFA Verification'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Verify your authenticator code to enter ${ws['short_label'] ?? ws['role']}.',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: ctrl,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: '6-digit code or recovery code',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(ctrl.text.trim()),
            child: const Text('Verify'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionManager>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final workspaces = session.workspaces;

    // Group authorized memberships by institution
    final Map<String, List<Map<String, dynamic>>> grouped = {};
    for (final ws in workspaces) {
      final instName = (ws['institution'] is Map
              ? ws['institution']['name']?.toString()
              : null) ??
          'Platform';
      grouped.putIfAbsent(instName, () => []).add(ws);
    }

    return AuthScreenLayout(
      title: 'Choose your workspace',
      subtitle:
          'Select the authorised institutional workspace you want to continue to.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_loadingList)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 28),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (workspaces.isEmpty)
            Column(
              children: [
                Text(
                  'No active workspaces found for this account.',
                  style: AppTextStyles.body(context),
                ),
                const SizedBox(height: 16),
                PrimaryButton(
                  text: 'View Account Access Status',
                  onPressed: () => context.go('/auth/pending-access'),
                ),
              ],
            )
          else ...[
            for (final entry in grouped.entries) ...[
              Padding(
                padding: const EdgeInsets.only(top: 8, bottom: 8),
                child: Row(
                  children: [
                    Icon(
                      Icons.apartment_rounded,
                      size: 16,
                      color: AppColors.primaryBright,
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        entry.key,
                        style: AppTextStyles.caption(
                          context,
                          weight: FontWeight.w700,
                          color: isDark ? Colors.white70 : Colors.black87,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              ...entry.value.asMap().entries.map((item) {
                final idx = item.key;
                final ws = item.value;
                final wsId = ws['id']?.toString() ?? '';
                final roleEnum = UserRoleExt.fromString(ws['role']?.toString());
                final busy = _selectingId == wsId;
                final disableAnimations = MediaQuery.of(context).disableAnimations;
                final card = Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: InkWell(
                    onTap: _selectingId != null ? null : () => _selectWorkspace(ws),
                    borderRadius: BorderRadius.circular(14),
                    child: Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(14),
                        color: isDark
                            ? Colors.white.withValues(alpha: 0.04)
                            : Colors.black.withValues(alpha: 0.03),
                        border: Border.all(
                          color: isDark ? AppColors.borderDark : AppColors.borderLight,
                        ),
                      ),
                      child: Row(
                        children: [
                          CircleAvatar(
                            radius: 20,
                            backgroundColor: roleEnum.color.withValues(alpha: 0.16),
                            child: Icon(roleEnum.icon, color: roleEnum.color, size: 20),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  (ws['label'] ?? roleEnum.label).toString(),
                                  style: AppTextStyles.body(
                                    context,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  (ws['description'] ?? 'Authorised access')
                                      .toString(),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: AppTextStyles.caption(
                                    context,
                                    color: isDark
                                        ? AppColors.textMutedDark
                                        : AppColors.textMuted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          if (busy)
                            const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          else
                            Icon(
                              Icons.arrow_forward_ios_rounded,
                              size: 16,
                              color: AppColors.primaryBright,
                            ),
                        ],
                      ),
                    ),
                  ),
                );
                if (disableAnimations) return card;
                return card
                    .animate()
                    .fadeIn(delay: (idx * 60).ms, duration: 240.ms)
                    .slideY(begin: 0.05, end: 0);
              }),
            ],
            const SizedBox(height: 6),
            CheckboxListTile(
              value: _rememberChoice,
              onChanged: (v) => setState(() => _rememberChoice = v ?? true),
              controlAffinity: ListTileControlAffinity.leading,
              contentPadding: EdgeInsets.zero,
              title: Text(
                'Remember selected workspace as default',
                style: AppTextStyles.caption(context),
              ),
            ),
          ],
          const SizedBox(height: 12),
          TextButton.icon(
            onPressed: () async {
              await session.logout();
              if (context.mounted) context.go('/auth/login');
            },
            icon: const Icon(Icons.logout_rounded, size: 18),
            label: const Text('Sign out'),
          ),
        ],
      ),
    );
  }
}
