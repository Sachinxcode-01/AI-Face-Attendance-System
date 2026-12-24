import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/tokens/app_colors.dart';
import 'package:smartface_attendance/design_system/tokens/app_spacing.dart';

class FloatingNavItem {
  const FloatingNavItem({
    required this.icon,
    required this.label,
  });

  final IconData icon;
  final String label;
}

/// 120 FPS floating glass bottom navigation bar with spring indicator pill.
class FloatingBottomNav extends StatelessWidget {
  const FloatingBottomNav({
    super.key,
    required this.items,
    required this.currentIndex,
    required this.onTap,
  });

  final List<FloatingNavItem> items;
  final int currentIndex;
  final ValueChanged<int> onTap;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    final animDur = reduced ? Duration.zero : AppMotion.normal;

    return SafeArea(
      top: false,
      minimum: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.xs,
      ),
      child: RepaintBoundary(
        child: ClipRRect(
          borderRadius: AppRadius.lgAll,
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
            child: Container(
              height: 66,
              padding: const EdgeInsets.all(6),
              decoration: BoxDecoration(
                color: p.panel.withValues(alpha: 0.86),
                borderRadius: AppRadius.lgAll,
                border: Border.all(color: p.hairlineStrong, width: 0.9),
              ),
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final itemWidth = constraints.maxWidth / items.length;
                  return Stack(
                    children: [
                      AnimatedPositioned(
                        duration: animDur,
                        curve: AppMotion.easeOutExpo,
                        left: currentIndex * itemWidth,
                        width: itemWidth,
                        top: 0,
                        bottom: 0,
                        child: Container(
                          decoration: BoxDecoration(
                            color: p.accentSoft,
                            borderRadius: AppRadius.mdAll,
                            border: Border.all(
                              color: p.accent.withValues(alpha: 0.35),
                              width: 0.9,
                            ),
                          ),
                        ),
                      ),
                      Row(
                        children: List.generate(items.length, (i) {
                          final item = items[i];
                          final selected = i == currentIndex;
                          final color = selected ? p.accent : p.textLow;
                          return Expanded(
                            child: Semantics(
                              selected: selected,
                              button: true,
                              label: item.label,
                              child: InkWell(
                                borderRadius: AppRadius.mdAll,
                                onTap: () {
                                  if (i != currentIndex) {
                                    HapticFeedback.selectionClick();
                                    onTap(i);
                                  }
                                },
                                child: Column(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    AnimatedScale(
                                      scale: selected ? 1.08 : 1.0,
                                      duration: animDur,
                                      curve: AppMotion.springPop,
                                      child: Icon(
                                        item.icon,
                                        size: AppIconSize.md,
                                        color: color,
                                      ),
                                    ),
                                    const SizedBox(height: 3),
                                    Text(
                                      item.label,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 10.5,
                                        fontWeight: selected
                                            ? FontWeight.w700
                                            : FontWeight.w500,
                                        color: selected ? p.textHi : p.textLow,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        }),
                      ),
                    ],
                  );
                },
              ),
            ),
          ),
        ),
      ),
    );
  }
}
