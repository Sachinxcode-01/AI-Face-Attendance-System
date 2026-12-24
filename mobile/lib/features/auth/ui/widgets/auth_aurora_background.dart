import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/tokens/app_colors.dart';

/// 120 FPS Kinetic Aurora & Harmonic Biometric Wave-Mesh background.
/// Mirrors `portal/src/components/auth/AuthAnimatedBackground.tsx` natively in
/// Flutter using a single `RepaintBoundary`-isolated `CustomPainter`.
/// Automatically renders a crisp static frame under reduced motion.
class AuthAuroraBackground extends StatefulWidget {
  const AuthAuroraBackground({super.key});

  @override
  State<AuthAuroraBackground> createState() => _AuthAuroraBackgroundState();
}

class _AuthAuroraBackgroundState extends State<AuthAuroraBackground>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 24),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final reduced = AppMotion.isReducedMotion(context);
    if (reduced && _controller.isAnimating) {
      _controller.stop();
    } else if (!reduced && !_controller.isAnimating) {
      _controller.repeat();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return RepaintBoundary(
      child: IgnorePointer(
        child: CustomPaint(
          painter: _AuroraWavePainter(
            progress: _controller,
            base: p.bg0,
            accent: p.accent,
            accent2: p.accent2,
            isDark: isDark,
          ),
          child: const SizedBox.expand(),
        ),
      ),
    );
  }
}

class _AuroraWavePainter extends CustomPainter {
  _AuroraWavePainter({
    required this.progress,
    required this.base,
    required this.accent,
    required this.accent2,
    required this.isDark,
  }) : super(repaint: progress);

  final Animation<double> progress;
  final Color base;
  final Color accent;
  final Color accent2;
  final bool isDark;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final t = progress.value * math.pi * 2;

    // 1. Base backdrop
    canvas.drawRect(rect, Paint()..color = base);

    // 2. Counter-drifting soft aurora glows (no expensive BackdropFilter blur)
    final glowAlpha = isDark ? 0.24 : 0.14;
    final glowA = Offset(
      size.width * (0.18 + 0.08 * math.sin(t)),
      size.height * (0.14 + 0.06 * math.cos(t)),
    );
    final glowB = Offset(
      size.width * (0.84 - 0.08 * math.sin(t * 0.9)),
      size.height * (0.86 - 0.06 * math.cos(t * 1.1)),
    );
    final glowCenter = Offset(size.width * 0.5, size.height * 0.48);

    _paintRadialGlow(canvas, glowA, size.width * 0.85, accent, glowAlpha);
    _paintRadialGlow(canvas, glowB, size.width * 0.85, accent2, glowAlpha * 0.9);
    _paintRadialGlow(
      canvas,
      glowCenter,
      size.width * 0.72,
      accent,
      glowAlpha * 0.55,
    );

    // 3. Harmonic biometric wave ribbons
    final ribbonCount = size.width < 520 ? 5 : 7;
    const segments = 36;
    final lineAlphaBase = isDark ? 0.18 : 0.22;

    for (var r = 0; r < ribbonCount; r++) {
      final depth = r / math.max(ribbonCount - 1, 1);
      final path = Path();
      final baseY = size.height * (0.44 + (depth - 0.5) * 0.24);
      final amp = math.min(size.height * 0.075, 56.0) * (0.65 + depth * 0.5);
      final freq = 2.0 + r * 0.24;
      final phase = t * (r.isEven ? 1 : -1) + r * 0.7;

      for (var i = 0; i <= segments; i++) {
        final u = i / segments;
        final x = u * size.width;
        final env = 0.5 + 0.5 * math.sin(u * math.pi);
        final y =
            baseY +
            (math.sin(u * math.pi * freq + phase) * amp +
                    math.cos(u * math.pi * freq * 1.6 - phase * 0.7) *
                        (amp * 0.34)) *
                env;
        if (i == 0) {
          path.moveTo(x, y);
        } else {
          path.lineTo(x, y);
        }
      }

      final alpha = (0.45 + (1 - (depth - 0.45).abs())) * lineAlphaBase;
      final strokePaint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = r == 2 ? 1.35 : 0.9
        ..shader = LinearGradient(
          colors: r.isEven
              ? [
                  accent.withValues(alpha: 0),
                  accent.withValues(alpha: alpha),
                  accent2.withValues(alpha: alpha),
                  accent2.withValues(alpha: 0),
                ]
              : [
                  accent2.withValues(alpha: 0),
                  accent2.withValues(alpha: alpha * 0.8),
                  accent.withValues(alpha: alpha),
                  accent.withValues(alpha: 0),
                ],
        ).createShader(rect);
      canvas.drawPath(path, strokePaint);
    }

    // 4. Travelling luminous biometric crest nodes
    final nodePaint = Paint()..style = PaintingStyle.fill;
    for (var i = 0; i < 10; i++) {
      final r = i % ribbonCount;
      final depth = r / math.max(ribbonCount - 1, 1);
      final u = ((i * 0.173) + progress.value * (1 + (i % 3) * 0.5)) % 1.0;
      final x = u * size.width;
      final baseY = size.height * (0.44 + (depth - 0.5) * 0.24);
      final amp = math.min(size.height * 0.075, 56.0) * (0.65 + depth * 0.5);
      final freq = 2.0 + r * 0.24;
      final phase = t * (r.isEven ? 1 : -1) + r * 0.7;
      final env = 0.5 + 0.5 * math.sin(u * math.pi);
      final y =
          baseY +
          (math.sin(u * math.pi * freq + phase) * amp +
                  math.cos(u * math.pi * freq * 1.6 - phase * 0.7) *
                      (amp * 0.34)) *
              env;
      final fade = math.sin(u * math.pi).clamp(0.0, 1.0);
      final c = i.isEven ? accent2 : accent;
      nodePaint.color = c.withValues(alpha: fade * (isDark ? 0.22 : 0.18));
      canvas.drawCircle(Offset(x, y), 6.5, nodePaint);
      nodePaint.color = (isDark ? Colors.white : c).withValues(
        alpha: fade * 0.85,
      );
      canvas.drawCircle(Offset(x, y), 1.9, nodePaint);
    }

    // 5. Crisp edge vignette for foreground card contrast
    if (isDark) {
      canvas.drawRect(
        rect,
        Paint()
          ..shader = RadialGradient(
            center: const Alignment(0, -0.05),
            radius: 0.95,
            colors: [
              Colors.transparent,
              base.withValues(alpha: 0.72),
            ],
          ).createShader(rect),
      );
    }
  }

  void _paintRadialGlow(
    Canvas canvas,
    Offset center,
    double radius,
    Color color,
    double alpha,
  ) {
    final r = Rect.fromCircle(center: center, radius: radius);
    canvas.drawCircle(
      center,
      radius,
      Paint()
        ..shader = RadialGradient(
          colors: [
            color.withValues(alpha: alpha),
            color.withValues(alpha: alpha * 0.25),
            Colors.transparent,
          ],
          stops: const [0.0, 0.45, 1.0],
        ).createShader(r),
    );
  }

  @override
  bool shouldRepaint(covariant _AuroraWavePainter oldDelegate) =>
      oldDelegate.isDark != isDark ||
      oldDelegate.base != base ||
      oldDelegate.accent != accent ||
      oldDelegate.accent2 != accent2;
}
