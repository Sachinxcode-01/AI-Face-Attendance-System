import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:forui/forui.dart';
import 'package:getwidget/getwidget.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/design_system.dart';

/// Phase 1 Workspace Home showcasing:
/// - Blinkit-style collapsing animated top navbar (120 FPS RepaintBoundary)
/// - Role workspace switcher aligned with backend RBAC (Student / Teacher / Admin / Parent / Management)
/// - Forui (`FCard`, `FButton`, `FBadge`) + GetWidget (`GFProgressBar`, `GFAvatar`) primitives
/// - Shimmer loading skeleton preview toggle
class PhaseHomeScreen extends StatefulWidget {
  const PhaseHomeScreen({super.key});

  @override
  State<PhaseHomeScreen> createState() => _PhaseHomeScreenState();
}

class _PhaseHomeScreenState extends State<PhaseHomeScreen> {
  RoleWorkspace _workspace = RoleWorkspace.student;
  bool _showSkeleton = false;
  int _unreadAlerts = 3;

  static const List<String> _campuses = [
    'Main Campus · Block A',
    'North Innovation Wing',
    'Engineering Annex',
  ];
  int _campusIndex = 0;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final themeCtrl = context.watch<ThemeController>();
    final topPadding = MediaQuery.paddingOf(context).top;
    final gutter = AppSpacing.gutter(MediaQuery.sizeOf(context).width);
    final reduced = AppMotion.isReducedMotion(context);

    return Scaffold(
      backgroundColor: p.bg0,
      body: CustomScrollView(
        physics: const BouncingScrollPhysics(
          parent: AlwaysScrollableScrollPhysics(),
        ),
        slivers: [
          SliverPersistentHeader(
            pinned: true,
            delegate: ModernTopNavBarDelegate(
              topPadding: topPadding,
              workspace: _workspace,
              campusLabel: _campuses[_campusIndex],
              unreadAlerts: _unreadAlerts,
              isDark: themeCtrl.isDark,
              onWorkspaceTap: _showWorkspaceSheet,
              onSearchTap: _showCommandSheet,
              onAlertsTap: () {
                setState(() => _unreadAlerts = 0);
                _showToast('All alerts marked as reviewed');
              },
              onThemeToggle: themeCtrl.toggle,
            ),
          ),
          SliverPadding(
            padding: EdgeInsets.fromLTRB(gutter, AppSpacing.sm, gutter, 112),
            sliver: SliverList.list(
              children: [
                // ── Role Switcher Pills ─────────────────────────────────
                SizedBox(
                  height: 44,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    physics: const BouncingScrollPhysics(),
                    itemCount: RoleWorkspace.values.length,
                    separatorBuilder: (_, _) =>
                        const SizedBox(width: AppSpacing.xs),
                    itemBuilder: (context, index) {
                      final ws = RoleWorkspace.values[index];
                      final active = ws == _workspace;
                      return Semantics(
                        selected: active,
                        button: true,
                        label: '${ws.label} workspace',
                        child: InkWell(
                          borderRadius: AppRadius.pillAll,
                          onTap: () {
                            HapticFeedback.selectionClick();
                            setState(() => _workspace = ws);
                          },
                          child: AnimatedContainer(
                            duration: reduced
                                ? Duration.zero
                                : AppMotion.fast,
                            curve: AppMotion.easeOutExpo,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 8,
                            ),
                            decoration: BoxDecoration(
                              color: active ? p.textHi : p.surface,
                              borderRadius: AppRadius.pillAll,
                              border: Border.all(
                                color: active ? p.textHi : p.hairline,
                                width: 0.9,
                              ),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  ws.icon,
                                  size: 15,
                                  color: active ? p.bg0 : p.textMid,
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  ws.label,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: active
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                                    color: active ? p.bg0 : p.textMid,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
                const SizedBox(height: AppSpacing.md),

                // ── Phase 1 Status & Skeleton Toggle Bar ────────────────
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Phase 1 Foundation',
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          Text(
                            '120 FPS shell · ${_workspace.label} preview',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                    FButton(
                      variant: _showSkeleton
                          ? FButtonVariant.primary
                          : FButtonVariant.secondary,
                      onPress: () {
                        HapticFeedback.selectionClick();
                        setState(() => _showSkeleton = !_showSkeleton);
                      },
                      prefix: Icon(
                        _showSkeleton ? LucideIcons.eye : LucideIcons.sparkles,
                        size: 15,
                      ),
                      child: Text(_showSkeleton ? 'Show UI' : 'Skeleton'),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.md),

                // ── Animated Content / Skeleton Switcher ────────────────
                AnimatedSwitcher(
                  duration: reduced ? Duration.zero : AppMotion.normal,
                  switchInCurve: AppMotion.easeOutExpo,
                  child: _showSkeleton
                      ? const DashboardSkeletonView(key: ValueKey('skeleton'))
                      : _WorkspacePreviewBody(
                          key: ValueKey(_workspace),
                          workspace: _workspace,
                          reduced: reduced,
                          onAction: (msg) => _showToast(msg),
                        ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  void _showToast(String message) {
    final p = AppPalette.of(context);
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          backgroundColor: p.elevated,
          shape: RoundedRectangleBorder(
            borderRadius: AppRadius.mdAll,
            side: BorderSide(color: p.hairlineStrong),
          ),
          content: Text(message, style: TextStyle(color: p.textHi)),
          duration: const Duration(seconds: 2),
        ),
      );
  }

  void _showWorkspaceSheet() {
    final p = AppPalette.of(context);
    showModalBottomSheet<void>(
      context: context,
      builder: (sheetCtx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.lg,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: p.hairlineStrong,
                    borderRadius: AppRadius.pillAll,
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                'Select Campus',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: AppSpacing.sm),
              for (var i = 0; i < _campuses.length; i++)
                ListTile(
                  contentPadding: const EdgeInsets.symmetric(horizontal: 8),
                  shape: RoundedRectangleBorder(
                    borderRadius: AppRadius.smAll,
                  ),
                  leading: Icon(
                    LucideIcons.mapPin,
                    size: 18,
                    color: i == _campusIndex ? p.accent : p.textLow,
                  ),
                  title: Text(
                    _campuses[i],
                    style: TextStyle(
                      color: p.textHi,
                      fontWeight: i == _campusIndex
                          ? FontWeight.w700
                          : FontWeight.w500,
                    ),
                  ),
                  trailing: i == _campusIndex
                      ? Icon(LucideIcons.check, size: 18, color: p.accent)
                      : null,
                  onTap: () {
                    setState(() => _campusIndex = i);
                    Navigator.pop(sheetCtx);
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }

  void _showCommandSheet() {
    final p = AppPalette.of(context);
    showModalBottomSheet<void>(
      context: context,
      builder: (sheetCtx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Quick Command · Nexa AI',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: AppSpacing.xs),
              Text(
                'Command palette & live AI streaming land in Phase 2–3.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: AppSpacing.md),
              for (final item in const [
                (LucideIcons.scanFace, 'Open Face / QR Check-In'),
                (LucideIcons.calendarDays, 'Today\'s Timetable'),
                (LucideIcons.fileCheck2, 'Leave & Dispute Status'),
              ])
                ListTile(
                  leading: Icon(item.$1, size: 18, color: p.accent),
                  title: Text(item.$2, style: TextStyle(color: p.textHi)),
                  onTap: () {
                    Navigator.pop(sheetCtx);
                    _showToast('${item.$2} (Phase 2 module)');
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _WorkspacePreviewBody extends StatelessWidget {
  const _WorkspacePreviewBody({
    super.key,
    required this.workspace,
    required this.reduced,
    required this.onAction,
  });

  final RoleWorkspace workspace;
  final bool reduced;
  final ValueChanged<String> onAction;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final meta = _WorkspaceMeta.forRole(workspace);

    final hero = GlassSurface(
      elevated: true,
      borderColor: workspace.accent.withValues(alpha: 0.28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              GFAvatar(
                size: GFSize.SMALL,
                backgroundColor: workspace.accent.withValues(alpha: 0.16),
                child: Icon(workspace.icon, size: 18, color: workspace.accent),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      meta.title,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    Text(
                      meta.subtitle,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              FBadge(child: Text(meta.badge)),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Flexible(
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    meta.heroValue,
                    style: AppTypography.mono(
                      color: p.textHi,
                      size: 32,
                      weight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Flexible(
                child: Text(
                  meta.heroDelta,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AppTypography.mono(
                    color: p.success,
                    size: 12,
                    weight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          // GetWidget progress bar styled strictly with portal palette tokens
          GFProgressBar(
            percentage: meta.progress,
            lineHeight: 8,
            radius: 99,
            backgroundColor: p.hairline,
            progressBarColor: workspace.accent,
            animation: !reduced,
            animationDuration: 500,
          ),
          const SizedBox(height: AppSpacing.xs),
          Text(
            meta.footnote,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    );

    final kpis = Row(
      children: [
        Expanded(
          child: FCard(
            title: Text(
              meta.kpiAValue,
              style: AppTypography.mono(color: p.textHi, size: 22),
            ),
            subtitle: Text(meta.kpiALabel),
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: FCard(
            title: Text(
              meta.kpiBValue,
              style: AppTypography.mono(color: p.textHi, size: 22),
            ),
            subtitle: Text(meta.kpiBLabel),
          ),
        ),
      ],
    );

    final actions = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Phase 1 Role Modules',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: AppSpacing.xs),
        for (final module in meta.modules) ...[
          GlassSurface(
            radius: AppRadius.md,
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.sm,
              vertical: 12,
            ),
            onTap: () => onAction('${module.$2} queued for Phase 2'),
            child: Row(
              children: [
                Container(
                  width: 38,
                  height: 38,
                  decoration: BoxDecoration(
                    color: p.accentSoft,
                    borderRadius: AppRadius.smAll,
                  ),
                  child: Icon(module.$1, size: 18, color: p.accent),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        module.$2,
                        style: Theme.of(context).textTheme.labelLarge,
                      ),
                      Text(
                        module.$3,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
                Icon(LucideIcons.chevronRight, size: 18, color: p.textLow),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
        ],
      ],
    );

    final children = [
      hero,
      const SizedBox(height: AppSpacing.sm),
      kpis,
      const SizedBox(height: AppSpacing.md),
      actions,
    ];

    if (reduced) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: children,
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < children.length; i++)
          children[i]
              .animate(delay: Duration(milliseconds: i * 35))
              .fadeIn(duration: AppMotion.normal, curve: AppMotion.easeOutExpo)
              .slideY(begin: 0.04, end: 0, curve: AppMotion.easeOutExpo),
      ],
    );
  }
}

class _WorkspaceMeta {
  const _WorkspaceMeta({
    required this.title,
    required this.subtitle,
    required this.badge,
    required this.heroValue,
    required this.heroDelta,
    required this.progress,
    required this.footnote,
    required this.kpiAValue,
    required this.kpiALabel,
    required this.kpiBValue,
    required this.kpiBLabel,
    required this.modules,
  });

  final String title;
  final String subtitle;
  final String badge;
  final String heroValue;
  final String heroDelta;
  final double progress;
  final String footnote;
  final String kpiAValue;
  final String kpiALabel;
  final String kpiBValue;
  final String kpiBLabel;
  final List<(IconData, String, String)> modules;

  static _WorkspaceMeta forRole(RoleWorkspace ws) => switch (ws) {
    RoleWorkspace.student => const _WorkspaceMeta(
      title: 'Student Workspace',
      subtitle: 'Mirrors /student & /api/v1/student',
      badge: 'PREVIEW',
      heroValue: '92.4%',
      heroDelta: '+2.1% sample',
      progress: 0.924,
      footnote: 'Sample preview metrics — live API sync connects in Phase 2.',
      kpiAValue: '14d',
      kpiALabel: 'Attendance Streak',
      kpiBValue: '3',
      kpiBLabel: 'Classes Today',
      modules: [
        (LucideIcons.scanFace, 'Face & QR Check-In', 'features/attendance'),
        (LucideIcons.calendarDays, 'Timetable & Calendar', 'features/timetable'),
        (LucideIcons.calculator, 'Safe Bunk Calculator', 'roles/student'),
      ],
    ),
    RoleWorkspace.teacher => const _WorkspaceMeta(
      title: 'Faculty Console',
      subtitle: 'Mirrors /teacher & /api/v1/teacher',
      badge: 'PREVIEW',
      heroValue: '48/52',
      heroDelta: '92% live',
      progress: 0.92,
      footnote: 'Sample session snapshot — WebSocket roster lands in Phase 2.',
      kpiAValue: '4',
      kpiALabel: 'Pending Disputes',
      kpiBValue: '2',
      kpiBLabel: 'Leave Requests',
      modules: [
        (LucideIcons.qrCode, 'Dynamic QR Projector', 'features/attendance'),
        (LucideIcons.clipboardCheck, 'Roster Override', 'roles/teacher'),
        (LucideIcons.sparkles, 'AI Faculty Copilot', 'features/ai_assistant'),
      ],
    ),
    RoleWorkspace.admin => const _WorkspaceMeta(
      title: 'Admin Command',
      subtitle: 'Mirrors /admin & /api/v1/admin',
      badge: 'PREVIEW',
      heroValue: '99.9%',
      heroDelta: 'healthy',
      progress: 0.999,
      footnote: 'Sample platform status — telemetry stream lands in Phase 3.',
      kpiAValue: '18',
      kpiALabel: 'Active Cameras',
      kpiBValue: '0',
      kpiBLabel: 'Intruder Alerts',
      modules: [
        (LucideIcons.users, 'Users & RBAC', 'roles/admin'),
        (LucideIcons.shieldAlert, 'Security & Audit', 'roles/admin'),
        (LucideIcons.building2, 'Academics & Terms', 'features/academics'),
      ],
    ),
    RoleWorkspace.parent => const _WorkspaceMeta(
      title: 'Guardian Portal',
      subtitle: 'Mirrors /parent & /api/v1/parent',
      badge: 'PREVIEW',
      heroValue: 'Present',
      heroDelta: '09:02 AM',
      progress: 0.96,
      footnote: 'Sample ward status — push alerts land in Phase 2.',
      kpiAValue: '96%',
      kpiALabel: 'Monthly Attendance',
      kpiBValue: '1',
      kpiBLabel: 'Linked Ward',
      modules: [
        (LucideIcons.history, 'Ward Attendance Logs', 'roles/parent'),
        (LucideIcons.fileText, 'Leave Status', 'features/leave'),
        (LucideIcons.bell, 'Campus Notifications', 'features/notifications'),
      ],
    ),
    RoleWorkspace.management => const _WorkspaceMeta(
      title: 'Executive Suite',
      subtitle: 'HOD / Principal / Management · /api/v1/management',
      badge: 'PREVIEW',
      heroValue: '88.7%',
      heroDelta: 'campus avg',
      progress: 0.887,
      footnote: 'Sample executive rollup — live charts connect in Phase 3.',
      kpiAValue: '12',
      kpiALabel: 'Departments',
      kpiBValue: '2',
      kpiBLabel: 'Schedule Conflicts',
      modules: [
        (LucideIcons.barChart3, 'Institutional Analytics', 'features/analytics'),
        (LucideIcons.gitCompare, 'Conflict Resolution', 'roles/management'),
        (LucideIcons.download, 'Compliance Reports', 'features/analytics'),
      ],
    ),
  };
}
