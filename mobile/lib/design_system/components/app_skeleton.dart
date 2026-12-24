import 'package:flutter/material.dart';
import 'package:shimmer/shimmer.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/tokens/app_colors.dart';
import 'package:smartface_attendance/design_system/tokens/app_spacing.dart';

/// Theme-aware shimmer skeleton primitive isolated in [RepaintBoundary].
/// Automatically renders a static placeholder when reduced motion is enabled.
class AppSkeletonBox extends StatelessWidget {
  const AppSkeletonBox({
    super.key,
    required this.height,
    this.width = double.infinity,
    this.radius = AppRadius.sm,
    this.shape = BoxShape.rectangle,
  });

  final double width;
  final double height;
  final double radius;
  final BoxShape shape;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final box = Container(
      width: width,
      height: height,
      decoration: BoxDecoration(
        color: p.shimmerBase,
        shape: shape,
        borderRadius: shape == BoxShape.circle
            ? null
            : BorderRadius.circular(radius),
      ),
    );

    if (AppMotion.isReducedMotion(context)) return box;

    return RepaintBoundary(
      child: Shimmer.fromColors(
        baseColor: p.shimmerBase,
        highlightColor: p.shimmerHighlight,
        period: const Duration(milliseconds: 1300),
        child: box,
      ),
    );
  }
}

/// Ready-made dashboard skeleton grid matching the Phase 1 Bento layout.
class DashboardSkeletonView extends StatelessWidget {
  const DashboardSkeletonView({super.key});

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Hero metric skeleton
        Container(
          padding: const EdgeInsets.all(AppSpacing.md),
          decoration: BoxDecoration(
            color: p.surface,
            borderRadius: AppRadius.lgAll,
            border: Border.all(color: p.hairline),
          ),
          child: const Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  AppSkeletonBox(width: 96, height: 14, radius: 6),
                  Spacer(),
                  AppSkeletonBox(width: 58, height: 22, radius: AppRadius.pill),
                ],
              ),
              SizedBox(height: AppSpacing.md),
              AppSkeletonBox(width: 148, height: 32, radius: 8),
              SizedBox(height: AppSpacing.xs),
              AppSkeletonBox(width: 210, height: 12, radius: 6),
              SizedBox(height: AppSpacing.md),
              AppSkeletonBox(height: 8, radius: AppRadius.pill),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        // 2-column KPI bento skeleton
        const Row(
          children: [
            Expanded(child: _KpiSkeletonCard()),
            SizedBox(width: AppSpacing.sm),
            Expanded(child: _KpiSkeletonCard()),
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        // Activity rows skeleton
        for (var i = 0; i < 3; i++) ...[
          Container(
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: p.surface,
              borderRadius: AppRadius.mdAll,
              border: Border.all(color: p.hairline),
            ),
            child: const Row(
              children: [
                AppSkeletonBox(width: 42, height: 42, radius: AppRadius.sm),
                SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      AppSkeletonBox(width: 140, height: 14, radius: 6),
                      SizedBox(height: 8),
                      AppSkeletonBox(width: 96, height: 11, radius: 5),
                    ],
                  ),
                ),
                AppSkeletonBox(width: 52, height: 24, radius: AppRadius.pill),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.xs),
        ],
      ],
    );
  }
}

class _KpiSkeletonCard extends StatelessWidget {
  const _KpiSkeletonCard();

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: p.surface,
        borderRadius: AppRadius.mdAll,
        border: Border.all(color: p.hairline),
      ),
      child: const Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          AppSkeletonBox(width: 34, height: 34, radius: AppRadius.sm),
          SizedBox(height: AppSpacing.sm),
          AppSkeletonBox(width: 72, height: 24, radius: 6),
          SizedBox(height: 6),
          AppSkeletonBox(width: 96, height: 11, radius: 5),
        ],
      ),
    );
  }
}
