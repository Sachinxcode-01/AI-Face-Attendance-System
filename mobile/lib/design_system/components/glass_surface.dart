import 'dart:ui';
import 'package:flutter/material.dart';
import 'package:smartface_attendance/design_system/tokens/app_colors.dart';
import 'package:smartface_attendance/design_system/tokens/app_spacing.dart';

/// ByTune/Vercel inspired surface container with hairline border.
/// Blur is opt-in and isolated inside [RepaintBoundary] to preserve 120 FPS.
class GlassSurface extends StatelessWidget {
  const GlassSurface({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(AppSpacing.md),
    this.radius = AppRadius.lg,
    this.enableBlur = false,
    this.blurSigma = 16,
    this.elevated = false,
    this.borderColor,
    this.onTap,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final double radius;
  final bool enableBlur;
  final double blurSigma;
  final bool elevated;
  final Color? borderColor;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final br = BorderRadius.circular(radius);
    final bg = elevated ? p.panel : p.surface;

    Widget content = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: enableBlur ? bg.withValues(alpha: 0.72) : bg,
        borderRadius: br,
        border: Border.all(
          color: borderColor ?? (elevated ? p.hairlineStrong : p.hairline),
          width: 0.9,
        ),
        gradient: Theme.of(context).brightness == Brightness.dark
            ? const LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [Color(0x0EFFFFFF), Color(0x03FFFFFF)],
              )
            : null,
      ),
      child: child,
    );

    if (onTap != null) {
      content = Material(
        color: Colors.transparent,
        borderRadius: br,
        child: InkWell(
          onTap: onTap,
          borderRadius: br,
          splashColor: p.accentSoft,
          highlightColor: p.glass,
          child: content,
        ),
      );
    }

    if (!enableBlur) return content;

    return RepaintBoundary(
      child: ClipRRect(
        borderRadius: br,
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: blurSigma, sigmaY: blurSigma),
          child: content,
        ),
      ),
    );
  }
}
