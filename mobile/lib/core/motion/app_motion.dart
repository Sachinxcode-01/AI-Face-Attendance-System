import 'package:flutter/material.dart';

/// Shared 120 FPS motion tokens tuned for high-refresh displays.
/// All animations respect reduced-motion accessibility settings.
abstract final class AppMotion {
  // Durations
  static const Duration instant = Duration(milliseconds: 90);
  static const Duration fast = Duration(milliseconds: 160);
  static const Duration normal = Duration(milliseconds: 260);
  static const Duration medium = Duration(milliseconds: 360);
  static const Duration slow = Duration(milliseconds: 520);
  static const Duration stagger = Duration(milliseconds: 45);
  static const Duration pulse = Duration(milliseconds: 1800);

  // Physics-inspired curves (matching portal globals.css --ease-out)
  static const Curve easeOutExpo = Cubic(0.22, 1.0, 0.36, 1.0);
  static const Curve easeInOutSmooth = Cubic(0.42, 0.0, 0.58, 1.0);
  static const Curve springPop = Curves.easeOutBack;
  static const Curve exitCurve = Curves.easeInCubic;

  static bool isReducedMotion(BuildContext context) {
    final media = MediaQuery.maybeOf(context);
    return media?.disableAnimations == true ||
        media?.accessibleNavigation == true;
  }

  static Duration resolve(BuildContext context, Duration duration) =>
      isReducedMotion(context) ? Duration.zero : duration;
}
