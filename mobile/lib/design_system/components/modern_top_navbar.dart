import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/components/animated_icon_badge.dart';
import 'package:smartface_attendance/design_system/tokens/app_colors.dart';
import 'package:smartface_attendance/design_system/tokens/app_spacing.dart';
import 'package:smartface_attendance/design_system/tokens/app_typography.dart';

/// Blinkit-inspired collapsing/floating modern top navbar (SliverPersistentHeader).
/// - Top bar: Campus/workspace selector with live emerald pulse dot + action icons
/// - Collapsing quick-search & command pill that morphs smoothly as you scroll
/// - Isolated in [RepaintBoundary] for jitter-free 120 FPS scrolling.
class ModernTopNavBarDelegate extends SliverPersistentHeaderDelegate {
  ModernTopNavBarDelegate({
    required this.topPadding,
    required this.workspace,
    required this.campusLabel,
    required this.unreadAlerts,
    required this.isDark,
    required this.onWorkspaceTap,
    required this.onSearchTap,
    required this.onAlertsTap,
    required this.onThemeToggle,
  });

  final double topPadding;
  final RoleWorkspace workspace;
  final String campusLabel;
  final int unreadAlerts;
  final bool isDark;
  final VoidCallback onWorkspaceTap;
  final VoidCallback onSearchTap;
  final VoidCallback onAlertsTap;
  final VoidCallback onThemeToggle;

  static const double _topRowHeight = 60;
  static const double _searchAreaHeight = 56;

  @override
  double get minExtent => topPadding + _topRowHeight + 8;

  @override
  double get maxExtent => topPadding + _topRowHeight + _searchAreaHeight + 12;

  @override
  Widget build(
    BuildContext context,
    double shrinkOffset,
    bool overlapsContent,
  ) {
    final p = AppPalette.of(context);
    final range = (maxExtent - minExtent).clamp(1.0, double.infinity);
    final progress = (shrinkOffset / range).clamp(0.0, 1.0);
    final searchOpacity = (1.0 - progress * 1.45).clamp(0.0, 1.0);
    final searchHeight = _searchAreaHeight * (1.0 - progress);
    final showBorder = progress > 0.08 || overlapsContent;

    return RepaintBoundary(
      child: ClipRect(
        child: BackdropFilter(
          filter: ImageFilter.blur(
            sigmaX: showBorder ? 18 : 6,
            sigmaY: showBorder ? 18 : 6,
          ),
          child: Container(
            padding: EdgeInsets.fromLTRB(
              AppSpacing.md,
              topPadding + 4,
              AppSpacing.md,
              6,
            ),
            decoration: BoxDecoration(
              color: p.bg0.withValues(alpha: showBorder ? 0.84 : 0.62),
              border: Border(
                bottom: BorderSide(
                  color: showBorder ? p.hairline : Colors.transparent,
                  width: 0.9,
                ),
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.max,
              children: [
                // ── Primary Top Bar Row ─────────────────────────────────
                SizedBox(
                  height: _topRowHeight - 4,
                  child: Row(
                    children: [
                      // Brand + Campus switcher (Blinkit-style top-left anchor)
                      Expanded(
                        child: Semantics(
                          button: true,
                          label: 'Switch campus or role workspace',
                          child: InkWell(
                            borderRadius: AppRadius.smAll,
                            onTap: () {
                              HapticFeedback.selectionClick();
                              onWorkspaceTap();
                            },
                            child: Padding(
                              padding: const EdgeInsets.symmetric(vertical: 4),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      LivePulseDot(
                                        color: p.success,
                                        size: 7,
                                      ),
                                      const SizedBox(width: 4),
                                      Flexible(
                                        child: Text(
                                          'LIVE · ${workspace.shortTag}',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: AppTypography.mono(
                                            color: p.success,
                                            size: 9.5,
                                            weight: FontWeight.w700,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 1),
                                  Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Flexible(
                                        child: Text(
                                          campusLabel,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: Theme.of(context)
                                              .textTheme
                                              .titleMedium
                                              ?.copyWith(
                                                fontWeight: FontWeight.w700,
                                              ),
                                        ),
                                      ),
                                      const SizedBox(width: 4),
                                      Icon(
                                        LucideIcons.chevronDown,
                                        size: 16,
                                        color: p.textMid,
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      if (progress > 0.72)
                        AnimatedIconAction(
                          icon: LucideIcons.search,
                          tooltip: 'Search classes or commands',
                          onTap: onSearchTap,
                        ),
                      AnimatedIconAction(
                        icon: isDark ? LucideIcons.sun : LucideIcons.moon,
                        tooltip: isDark
                            ? 'Switch to light theme'
                            : 'Switch to dark theme',
                        onTap: () {
                          HapticFeedback.selectionClick();
                          onThemeToggle();
                        },
                      ),
                      AnimatedIconAction(
                        icon: LucideIcons.bell,
                        tooltip: 'Notifications',
                        badgeCount: unreadAlerts,
                        onTap: () {
                          HapticFeedback.selectionClick();
                          onAlertsTap();
                        },
                      ),
                    ],
                  ),
                ),

                // ── Collapsing Blinkit-style Search / Command Pill ──────
                if (searchHeight > 2)
                  SizedBox(
                    height: searchHeight,
                    child: ClipRect(
                      child: Opacity(
                        opacity: searchOpacity,
                        child: Align(
                          alignment: Alignment.bottomCenter,
                          child: Padding(
                            padding: const EdgeInsets.only(top: 6),
                            child: Semantics(
                              button: true,
                              label: 'Search students, classes, QR, or ask Nexa AI',
                              child: InkWell(
                                borderRadius: AppRadius.mdAll,
                                onTap: () {
                                  HapticFeedback.selectionClick();
                                  onSearchTap();
                                },
                                child: Container(
                                  height: 46,
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: AppSpacing.sm,
                                  ),
                                  decoration: BoxDecoration(
                                    color: p.panel,
                                    borderRadius: AppRadius.mdAll,
                                    border: Border.all(
                                      color: p.hairlineStrong,
                                      width: 0.9,
                                    ),
                                  ),
                                  child: Row(
                                    children: [
                                      Icon(
                                        LucideIcons.search,
                                        size: 18,
                                        color: p.accent,
                                      ),
                                      const SizedBox(width: AppSpacing.xs),
                                      Expanded(
                                        child: Text(
                                          'Search classes, QR, or ask Nexa AI…',
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: Theme.of(context)
                                              .textTheme
                                              .bodyMedium
                                              ?.copyWith(color: p.textLow),
                                        ),
                                      ),
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 8,
                                          vertical: 4,
                                        ),
                                        decoration: BoxDecoration(
                                          color: p.accentSoft,
                                          borderRadius: AppRadius.pillAll,
                                        ),
                                        child: Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Icon(
                                              LucideIcons.sparkles,
                                              size: 12,
                                              color: p.accent,
                                            ),
                                            const SizedBox(width: 4),
                                            Text(
                                              'AI',
                                              style: TextStyle(
                                                fontSize: 10.5,
                                                fontWeight: FontWeight.w700,
                                                color: p.accent,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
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

  @override
  bool shouldRebuild(covariant ModernTopNavBarDelegate oldDelegate) {
    return topPadding != oldDelegate.topPadding ||
        workspace != oldDelegate.workspace ||
        campusLabel != oldDelegate.campusLabel ||
        unreadAlerts != oldDelegate.unreadAlerts ||
        isDark != oldDelegate.isDark;
  }
}
