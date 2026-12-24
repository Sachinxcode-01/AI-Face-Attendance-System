import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/core/network/api_client.dart';
import 'package:smartface_attendance/core/network/api_endpoints.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

/// Declarative OpenUI-style field definitions powering role-specific setup wizards.
sealed class _WizardField {
  const _WizardField({required this.key, required this.label});
  final String key;
  final String label;
}

class _TextWizardField extends _WizardField {
  const _TextWizardField({
    required super.key,
    required super.label,
    required this.hint,
    required this.icon,
    this.defaultValue = '',
  });
  final String hint;
  final IconData icon;
  final String defaultValue;
}

class _ChipsWizardField extends _WizardField {
  const _ChipsWizardField({
    required super.key,
    required super.label,
    required this.options,
    required this.defaultValue,
  });
  final List<String> options;
  final String defaultValue;
}

class _ToggleWizardField extends _WizardField {
  const _ToggleWizardField({
    required super.key,
    required super.label,
    required this.subtitle,
    required this.icon,
    required this.defaultValue,
  });
  final String subtitle;
  final IconData icon;
  final bool defaultValue;
}

class _WizardStepSpec {
  const _WizardStepSpec({
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.fields,
  });
  final String title;
  final String subtitle;
  final IconData icon;
  final List<_WizardField> fields;
}

List<_WizardStepSpec> _stepsForRole(RoleWorkspace workspace) =>
    switch (workspace) {
      RoleWorkspace.student => const [
        _WizardStepSpec(
          title: 'Academic Profile',
          subtitle: 'Personalize your student workspace and timetable feed.',
          icon: LucideIcons.graduationCap,
          fields: [
            _TextWizardField(
              key: 'roll_number',
              label: 'Roll / Student ID',
              hint: 'e.g. CS2026-042',
              icon: LucideIcons.idCard,
            ),
            _ChipsWizardField(
              key: 'department',
              label: 'Department',
              options: ['CSE', 'ECE', 'MECH', 'CIVIL', 'BBA', 'Other'],
              defaultValue: 'CSE',
            ),
            _ChipsWizardField(
              key: 'semester',
              label: 'Current Semester',
              options: ['Sem 1', 'Sem 2', 'Sem 3', 'Sem 4', 'Sem 5', 'Sem 6'],
              defaultValue: 'Sem 5',
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Attendance Goals',
          subtitle: 'Safe-bunk calculations adapt directly to this target.',
          icon: LucideIcons.target,
          fields: [
            _ChipsWizardField(
              key: 'min_attendance',
              label: 'Target Attendance Minimum',
              options: ['75%', '80%', '85%', '90%'],
              defaultValue: '75%',
            ),
            _ToggleWizardField(
              key: 'biometric_opt_in',
              label: 'Enable Face Check-In',
              subtitle: 'Keep encrypted biometric check-in ready for classes.',
              icon: LucideIcons.scanFace,
              defaultValue: true,
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Alerts & Readiness',
          subtitle: 'Stay ahead of live sessions and shortage warnings.',
          icon: LucideIcons.bellRing,
          fields: [
            _ToggleWizardField(
              key: 'session_reminders',
              label: 'Class Session Reminders',
              subtitle: 'Notify 5 minutes before a class opens check-in.',
              icon: LucideIcons.clock,
              defaultValue: true,
            ),
            _ToggleWizardField(
              key: 'low_attendance_alerts',
              label: 'Low Attendance Warnings',
              subtitle: 'Alert immediately if any subject nears your target.',
              icon: LucideIcons.triangleAlert,
              defaultValue: true,
            ),
          ],
        ),
      ],
      RoleWorkspace.teacher => const [
        _WizardStepSpec(
          title: 'Faculty Profile',
          subtitle: 'Configure your teaching department and classroom home.',
          icon: LucideIcons.presentation,
          fields: [
            _ChipsWizardField(
              key: 'department',
              label: 'Department',
              options: ['CSE', 'ECE', 'MECH', 'MATH', 'MGMT'],
              defaultValue: 'CSE',
            ),
            _TextWizardField(
              key: 'office_room',
              label: 'Office / Primary Block',
              hint: 'e.g. Block A · 204',
              icon: LucideIcons.mapPin,
            ),
            _TextWizardField(
              key: 'primary_subject',
              label: 'Primary Subject Code',
              hint: 'e.g. CS301',
              icon: LucideIcons.bookOpen,
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Live Session Defaults',
          subtitle: 'Preset QR rotation and late check-in grace periods.',
          icon: LucideIcons.qrCode,
          fields: [
            _ChipsWizardField(
              key: 'qr_interval',
              label: 'QR Token Rotation',
              options: ['15s', '30s', '60s'],
              defaultValue: '30s',
            ),
            _ChipsWizardField(
              key: 'grace_window',
              label: 'Late Grace Window',
              options: ['5 min', '10 min', '15 min'],
              defaultValue: '10 min',
            ),
            _ToggleWizardField(
              key: 'liveness_required',
              label: 'Require Anti-Spoof Liveness',
              subtitle: 'Verify live presence on every face attendance scan.',
              icon: LucideIcons.shieldCheck,
              defaultValue: true,
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Approvals & Alerts',
          subtitle: 'Control how you handle leaves and attendance anomalies.',
          icon: LucideIcons.inbox,
          fields: [
            _ToggleWizardField(
              key: 'leave_push_alerts',
              label: 'Leave Request Alerts',
              subtitle: 'Get pinged when students submit new leave requests.',
              icon: LucideIcons.bellRing,
              defaultValue: true,
            ),
            _ToggleWizardField(
              key: 'auto_flag_shortage',
              label: 'Flag Chronic Absences',
              subtitle: 'Highlight students dropping below 75% automatically.',
              icon: LucideIcons.flag,
              defaultValue: true,
            ),
          ],
        ),
      ],
      RoleWorkspace.parent => const [
        _WizardStepSpec(
          title: 'Guardian Profile',
          subtitle: 'Set how the campus keeps you informed about your ward.',
          icon: LucideIcons.users,
          fields: [
            _ChipsWizardField(
              key: 'relationship',
              label: 'Relationship',
              options: ['Father', 'Mother', 'Guardian'],
              defaultValue: 'Guardian',
            ),
            _TextWizardField(
              key: 'contact_phone',
              label: 'Mobile Number (Optional)',
              hint: '+91 98765 43210',
              icon: LucideIcons.phone,
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Link Student Ward',
          subtitle:
              'Enter your ward invite code now, or skip and link from the dashboard later.',
          icon: LucideIcons.link2,
          fields: [
            _TextWizardField(
              key: 'ward_invite_code',
              label: 'Student Invite Code (Optional)',
              hint: 'e.g. WARD-8492',
              icon: LucideIcons.keyRound,
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Guardian Alerts',
          subtitle: 'Choose the exact notifications you want to receive.',
          icon: LucideIcons.bellRing,
          fields: [
            _ToggleWizardField(
              key: 'absence_alerts',
              label: 'Instant Absence Alerts',
              subtitle: 'Notify immediately if a scheduled class is missed.',
              icon: LucideIcons.triangleAlert,
              defaultValue: true,
            ),
            _ToggleWizardField(
              key: 'arrival_pings',
              label: 'Daily Check-In Pings',
              subtitle: 'Confirm morning campus arrival timestamp.',
              icon: LucideIcons.circleCheck,
              defaultValue: true,
            ),
            _ToggleWizardField(
              key: 'weekly_digest',
              label: 'Weekly Summary Digest',
              subtitle: 'Receive a concise attendance trend report every Sunday.',
              icon: LucideIcons.mail,
              defaultValue: true,
            ),
          ],
        ),
      ],
      RoleWorkspace.admin => const [
        _WizardStepSpec(
          title: 'Campus Identity',
          subtitle: 'Confirm your institution tenant defaults.',
          icon: LucideIcons.building2,
          fields: [
            _TextWizardField(
              key: 'campus_name',
              label: 'Institution / Campus Name',
              hint: 'e.g. SmartFace Main Campus',
              icon: LucideIcons.school,
              defaultValue: 'Main Campus',
            ),
            _TextWizardField(
              key: 'campus_code',
              label: 'Campus Code',
              hint: 'e.g. SF-MAIN-01',
              icon: LucideIcons.hash,
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Security Policy',
          subtitle: 'Enforce campus-wide anti-spoofing and location rules.',
          icon: LucideIcons.shieldCheck,
          fields: [
            _ChipsWizardField(
              key: 'antispoof_level',
              label: 'Anti-Spoofing Strictness',
              options: ['Standard', 'Balanced', 'Strict'],
              defaultValue: 'Strict',
            ),
            _ToggleWizardField(
              key: 'geofence_enabled',
              label: 'Enforce Campus Geofence',
              subtitle: 'Restrict QR & face check-ins to approved zones.',
              icon: LucideIcons.mapPin,
              defaultValue: true,
            ),
            _ToggleWizardField(
              key: 'device_binding',
              label: 'Device Binding',
              subtitle: 'Flag logins from unrecognized student devices.',
              icon: LucideIcons.smartphone,
              defaultValue: true,
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Audit & Monitoring',
          subtitle: 'Configure escalation for security and stream alerts.',
          icon: LucideIcons.activity,
          fields: [
            _ToggleWizardField(
              key: 'intruder_escalation',
              label: 'Intruder Alert Escalation',
              subtitle: 'Instant high-priority notification on failed spoofs.',
              icon: LucideIcons.shieldAlert,
              defaultValue: true,
            ),
            _ToggleWizardField(
              key: 'audit_export_digest',
              label: 'Daily Audit Digest',
              subtitle: 'Summarize RBAC and session overrides daily.',
              icon: LucideIcons.fileCheck,
              defaultValue: true,
            ),
          ],
        ),
      ],
      RoleWorkspace.management => const [
        _WizardStepSpec(
          title: 'Executive Scope',
          subtitle: 'Choose the leadership view that matches your office.',
          icon: LucideIcons.briefcase,
          fields: [
            _ChipsWizardField(
              key: 'leadership_role',
              label: 'Leadership Focus',
              options: ['HOD', 'Principal', 'Dean', 'Director'],
              defaultValue: 'Principal',
            ),
            _ChipsWizardField(
              key: 'scope',
              label: 'Reporting Scope',
              options: ['Department', 'Campus', 'All Campuses'],
              defaultValue: 'Campus',
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Health & Risk Thresholds',
          subtitle: 'Set executive KPI alert boundaries across departments.',
          icon: LucideIcons.trendingUp,
          fields: [
            _ChipsWizardField(
              key: 'health_target',
              label: 'Campus Health Target',
              options: ['80%', '85%', '90%'],
              defaultValue: '85%',
            ),
            _ChipsWizardField(
              key: 'risk_trigger',
              label: 'Critical Risk Trigger',
              options: ['< 75%', '< 70%', '< 65%'],
              defaultValue: '< 75%',
            ),
          ],
        ),
        _WizardStepSpec(
          title: 'Executive Briefings',
          subtitle: 'Automate high-signal summaries powered by Nexa AI.',
          icon: LucideIcons.sparkles,
          fields: [
            _ToggleWizardField(
              key: 'weekly_board_digest',
              label: 'Weekly Board Summary',
              subtitle: 'Executive KPI snapshot every Monday morning.',
              icon: LucideIcons.barChart3,
              defaultValue: true,
            ),
            _ToggleWizardField(
              key: 'nexa_anomaly_alerts',
              label: 'Nexa AI Anomaly Alerts',
              subtitle: 'Surface sudden department attendance drops early.',
              icon: LucideIcons.sparkles,
              defaultValue: true,
            ),
          ],
        ),
      ],
    };

/// Role-specific 3-step setup wizard rendered declaratively from [_WizardStepSpec].
class RoleSetupWizardScreen extends StatefulWidget {
  const RoleSetupWizardScreen({super.key});

  @override
  State<RoleSetupWizardScreen> createState() => _RoleSetupWizardScreenState();
}

class _RoleSetupWizardScreenState extends State<RoleSetupWizardScreen> {
  int _step = 0;
  bool _saving = false;
  late RoleWorkspace _workspace;
  late List<_WizardStepSpec> _steps;
  final Map<String, dynamic> _values = {};
  final Map<String, TextEditingController> _textControllers = {};
  bool _initialized = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_initialized) return;
    _initialized = true;

    final session = context.read<SessionController>();
    final onboarding = context.read<OnboardingController>();
    _workspace = session.activeRoleWorkspace;
    _steps = _stepsForRole(_workspace);
    final existing = onboarding.preferencesFor(_workspace);

    for (final step in _steps) {
      for (final field in step.fields) {
        switch (field) {
          case _TextWizardField(:final key, :final defaultValue):
            final initial = (existing[key] ?? defaultValue).toString();
            _values[key] = initial;
            _textControllers[key] = TextEditingController(text: initial);
          case _ChipsWizardField(:final key, :final defaultValue):
            _values[key] = (existing[key] ?? defaultValue).toString();
          case _ToggleWizardField(:final key, :final defaultValue):
            _values[key] = existing[key] is bool
                ? existing[key] as bool
                : defaultValue;
        }
      }
    }
  }

  @override
  void dispose() {
    for (final ctrl in _textControllers.values) {
      ctrl.dispose();
    }
    super.dispose();
  }

  Future<void> _complete({bool skipped = false}) async {
    HapticFeedback.lightImpact();
    setState(() => _saving = true);

    for (final entry in _textControllers.entries) {
      _values[entry.key] = entry.value.text.trim();
    }

    final onboarding = context.read<OnboardingController>();
    final session = context.read<SessionController>();
    final api = context.read<ApiClient>();

    await onboarding.completeRoleSetup(_workspace, _values);

    // Best-effort sync to backend when signed in with a live account.
    if (!skipped && !session.isDemoMode && session.isAuthenticated) {
      await api.post(
        '${ApiEndpoints.auth}/update-profile',
        body: {'setup_preferences': _values, 'role': _workspace.name},
      );
    }

    if (!mounted) return;
    showFToast(
      context: context,
      title: Text(
        skipped
            ? '${_workspace.label} setup skipped'
            : '${_workspace.label} workspace ready',
      ),
      description: Text(
        skipped
            ? 'You can complete setup anytime from Profile.'
            : 'Preferences saved for your ${_workspace.label.toLowerCase()} console.',
      ),
    );
    context.go(AppRoutes.home);
  }

  void _next() {
    HapticFeedback.selectionClick();
    if (_step < _steps.length - 1) {
      setState(() => _step++);
    } else {
      _complete();
    }
  }

  void _back() {
    if (_step == 0) return;
    HapticFeedback.selectionClick();
    setState(() => _step--);
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.dark;
    final reduced = AppMotion.isReducedMotion(context);
    final current = _steps[_step];
    final progress = (_step + 1) / _steps.length;
    final isLast = _step == _steps.length - 1;

    final bodyCard = GlassSurface(
      elevated: true,
      borderColor: _workspace.accent.withValues(alpha: 0.35),
      padding: const EdgeInsets.all(AppSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: _workspace.accent.withValues(alpha: 0.16),
                  borderRadius: AppRadius.smAll,
                ),
                child: Icon(current.icon, size: 22, color: _workspace.accent),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      current.title,
                      style: Theme.of(
                        context,
                      ).textTheme.titleLarge?.copyWith(color: p.textHi),
                    ),
                    Text(
                      _workspace.shortTag,
                      style: AppTypography.mono(
                        color: _workspace.accent,
                        size: 10,
                        weight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            current.subtitle,
            style: Theme.of(
              context,
            ).textTheme.bodyMedium?.copyWith(color: p.textMid),
          ),
          const SizedBox(height: AppSpacing.lg),
          for (int i = 0; i < current.fields.length; i++) ...[
            _buildField(p, current.fields[i]),
            if (i < current.fields.length - 1)
              const SizedBox(height: AppSpacing.md),
          ],
        ],
      ),
    );

    return Scaffold(
      backgroundColor: p.bg0,
      body: Stack(
        fit: StackFit.expand,
        children: [
          Image.asset(
            'assets/images/onboarding_roles.jpg',
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => const SizedBox.shrink(),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  p.bg0.withValues(alpha: 0.62),
                  p.bg0.withValues(alpha: 0.88),
                  p.bg0,
                ],
              ),
            ),
          ),
          // Subtle role accent ambient glow
          Positioned(
            top: -120,
            right: -60,
            child: IgnorePointer(
              child: Container(
                width: 280,
                height: 280,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(
                    colors: [
                      _workspace.accent.withValues(alpha: 0.28),
                      Colors.transparent,
                    ],
                  ),
                ),
              ),
            ),
          ),
          SafeArea(
            child: Column(
              children: [
                // Header with Step indicator + Skip
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.sm,
                    AppSpacing.md,
                    AppSpacing.xs,
                  ),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          Icon(
                            _workspace.icon,
                            size: 16,
                            color: _workspace.accent,
                          ),
                          const SizedBox(width: 8),
                          Text(
                            'Step ${_step + 1} of ${_steps.length}',
                            style: AppTypography.mono(
                              color: p.textHi,
                              size: 12,
                              weight: FontWeight.w700,
                            ),
                          ),
                          const Spacer(),
                          TextButton(
                            onPressed: _saving
                                ? null
                                : () => _complete(skipped: true),
                            child: Text(
                              'Skip for now',
                              style: TextStyle(
                                color: p.textMid,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      ClipRRect(
                        borderRadius: AppRadius.pillAll,
                        child: LinearProgressIndicator(
                          value: progress,
                          minHeight: 5,
                          backgroundColor: p.hairlineStrong,
                          valueColor: AlwaysStoppedAnimation<Color>(
                            _workspace.accent,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(AppSpacing.md),
                    child: Center(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 460),
                        child: reduced
                            ? bodyCard
                            : AnimatedSwitcher(
                                duration: AppMotion.normal,
                                transitionBuilder: (child, anim) =>
                                    FadeTransition(
                                      opacity: anim,
                                      child: SlideTransition(
                                        position: Tween<Offset>(
                                          begin: const Offset(0.05, 0),
                                          end: Offset.zero,
                                        ).animate(anim),
                                        child: child,
                                      ),
                                    ),
                                child: KeyedSubtree(
                                  key: ValueKey(_step),
                                  child: bodyCard,
                                ),
                              ),
                      ),
                    ),
                  ),
                ),
                // Bottom actions
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.xs,
                    AppSpacing.md,
                    AppSpacing.md,
                  ),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 460),
                    child: Row(
                      children: [
                        if (_step > 0) ...[
                          SizedBox(
                            height: 48,
                            child: OutlinedButton(
                              onPressed: _saving ? null : _back,
                              style: OutlinedButton.styleFrom(
                                foregroundColor: p.textHi,
                                side: BorderSide(color: p.hairlineStrong),
                                shape: RoundedRectangleBorder(
                                  borderRadius: AppRadius.mdAll,
                                ),
                              ),
                              child: const Text('Back'),
                            ),
                          ),
                          const SizedBox(width: AppSpacing.sm),
                        ],
                        Expanded(
                          child: FButton(
                            onPress: _saving ? null : _next,
                            suffix: _saving
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  )
                                : Icon(
                                    isLast
                                        ? LucideIcons.check
                                        : LucideIcons.arrowRight,
                                    size: 16,
                                  ),
                            child: Text(isLast ? 'Finish Setup' : 'Continue'),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildField(AppPalette p, _WizardField field) {
    return switch (field) {
      _TextWizardField(:final key, :final label, :final hint, :final icon) =>
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: p.textMid,
              ),
            ),
            const SizedBox(height: 6),
            TextField(
              controller: _textControllers[key],
              style: TextStyle(color: p.textHi, fontSize: 14),
              decoration: InputDecoration(
                hintText: hint,
                hintStyle: TextStyle(color: p.textLow, fontSize: 13.5),
                prefixIcon: Icon(icon, size: 18, color: p.textLow),
                filled: true,
                fillColor: p.panel,
                enabledBorder: OutlineInputBorder(
                  borderRadius: AppRadius.smAll,
                  borderSide: BorderSide(color: p.hairlineStrong),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: AppRadius.smAll,
                  borderSide: BorderSide(color: _workspace.accent, width: 1.4),
                ),
              ),
            ),
          ],
        ),
      _ChipsWizardField(:final key, :final label, :final options) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w600,
              color: p.textMid,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final option in options)
                InkWell(
                  borderRadius: AppRadius.pillAll,
                  onTap: () {
                    HapticFeedback.selectionClick();
                    setState(() => _values[key] = option);
                  },
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: _values[key] == option
                          ? _workspace.accent.withValues(alpha: 0.2)
                          : p.panel,
                      borderRadius: AppRadius.pillAll,
                      border: Border.all(
                        color: _values[key] == option
                            ? _workspace.accent
                            : p.hairlineStrong,
                      ),
                    ),
                    child: Text(
                      option,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: _values[key] == option ? p.textHi : p.textMid,
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
      _ToggleWizardField(
        :final key,
        :final label,
        :final subtitle,
        :final icon,
      ) =>
        Container(
          decoration: BoxDecoration(
            color: p.panel,
            borderRadius: AppRadius.mdAll,
            border: Border.all(color: p.hairline),
          ),
          child: SwitchListTile(
            secondary: Icon(icon, size: 19, color: _workspace.accent),
            title: Text(
              label,
              style: TextStyle(
                color: p.textHi,
                fontSize: 13.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              subtitle,
              style: TextStyle(color: p.textLow, fontSize: 12),
            ),
            value: _values[key] == true,
            activeThumbColor: _workspace.accent,
            onChanged: (v) {
              HapticFeedback.selectionClick();
              setState(() => _values[key] = v);
            },
          ),
        ),
    };
  }
}
