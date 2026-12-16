import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/constants/app_constants.dart';
import 'package:smartface_attendance/core/network/api_service.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_manager.dart';
import 'package:smartface_attendance/shared/widgets/toast_system.dart';

Future<void> showWorkspaceSwitcherSheet(BuildContext context) async {
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => const WorkspaceSwitcherSheet(),
  );
}

class WorkspaceSwitcherSheet extends StatefulWidget {
  const WorkspaceSwitcherSheet({super.key});

  @override
  State<WorkspaceSwitcherSheet> createState() => _WorkspaceSwitcherSheetState();
}

class _WorkspaceSwitcherSheetState extends State<WorkspaceSwitcherSheet> {
  String? _busyId;
  bool _remember = true;

  Future<void> _switchTo(Map<String, dynamic> ws, {String? mfaCode}) async {
    final targetId = ws['id']?.toString() ?? '';
    if (targetId.isEmpty || _busyId != null) return;
    final session = context.read<SessionManager>();
    if (targetId == session.workspaceId) {
      Navigator.of(context).pop();
      return;
    }

    setState(() => _busyId = targetId);
    try {
      final res = await ApiService.switchWorkspace(
        targetId,
        rememberWorkspace: _remember,
        mfaCode: mfaCode,
      );
      if (!mounted) return;

      if (res['step_up_required'] == true ||
          res['error_code'] == 'MFA_STEP_UP_REQUIRED') {
        setState(() => _busyId = null);
        final ctrl = TextEditingController();
        final code = await showDialog<String>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Step-Up Verification Required'),
            content: TextField(
              controller: ctrl,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: '6-digit TOTP or recovery code',
                border: OutlineInputBorder(),
              ),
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
        if (code != null && code.isNotEmpty && mounted) {
          await _switchTo(ws, mfaCode: code);
        }
        return;
      }

      final token = res['access_token'] ?? res['token'];
      if (token != null && token.toString().isNotEmpty) {
        await session.applyAuthPayload(res);
        if (!mounted) return;
        Navigator.of(context).pop();
        context.go(session.routeForCurrentSession());
        return;
      }

      AppToast.show(
        context,
        message:
            (res['detail'] ?? res['message'] ?? 'Workspace switch denied.')
                .toString(),
        type: ToastType.error,
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = context.watch<SessionManager>();
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final workspaces = session.workspaces;

    return Container(
      decoration: BoxDecoration(
        color: isDark ? AppColors.bgDark : Colors.white,
        borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
      ),
      padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
      child: SafeArea(
        top: false,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: Colors.grey.withValues(alpha: 0.4),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 14),
            Text(
              'Switch Workspace',
              style: AppText.heading(
                color: isDark ? Colors.white : AppColors.textHeading,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Current: ${session.userRole.label}${session.activeWorkspace?['institution'] is Map ? ' · ${session.activeWorkspace!['institution']['name']}' : ''}',
              style: AppText.caption(color: Colors.grey),
            ),
            const SizedBox(height: 14),
            if (workspaces.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Text(
                  'Only one workspace is authorised for this session.',
                  style: AppText.caption(color: Colors.grey),
                ),
              )
            else
              ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 320),
                child: ListView.separated(
                  shrinkWrap: true,
                  itemCount: workspaces.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 8),
                  itemBuilder: (_, idx) {
                    final ws = workspaces[idx];
                    final wsId = ws['id']?.toString() ?? '';
                    final isCurrent = wsId == session.workspaceId;
                    final roleEnum = UserRoleExt.fromString(
                      ws['role']?.toString(),
                    );
                    final instName = ws['institution'] is Map
                        ? ws['institution']['name']?.toString() ?? 'Platform'
                        : 'Platform';
                    final busy = _busyId == wsId;

                    return ListTile(
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                        side: BorderSide(
                          color: isCurrent
                              ? AppColors.primaryBright
                              : Colors.grey.withValues(alpha: 0.25),
                        ),
                      ),
                      leading: CircleAvatar(
                        backgroundColor: roleEnum.color.withValues(alpha: 0.15),
                        child: Icon(roleEnum.icon, color: roleEnum.color),
                      ),
                      title: Text(
                        (ws['short_label'] ?? roleEnum.label).toString(),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                      subtitle: Text(instName),
                      trailing: busy
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : isCurrent
                          ? Icon(
                              Icons.check_circle,
                              color: AppColors.primaryBright,
                            )
                          : ws['requires_mfa'] == true
                          ? const Icon(Icons.key_rounded, color: Colors.amber)
                          : const Icon(Icons.chevron_right_rounded),
                      onTap: _busyId != null ? null : () => _switchTo(ws),
                    );
                  },
                ),
              ),
            if (workspaces.length > 1)
              CheckboxListTile(
                value: _remember,
                onChanged: (v) => setState(() => _remember = v ?? true),
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                title: const Text(
                  'Remember switched workspace',
                  style: TextStyle(fontSize: 12),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
