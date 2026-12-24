import 'package:flutter/material.dart';

/// 4/8dp rhythm spacing, radii (matching portal globals.css), and icon tokens.
abstract final class AppSpacing {
  static const double xxs = 4;
  static const double xs = 8;
  static const double sm = 12;
  static const double md = 16;
  static const double lg = 20;
  static const double xl = 24;
  static const double xxl = 32;
  static const double section = 40;

  // Minimum interactive hit target (Android 48dp / iOS 44pt)
  static const double minTap = 48;

  // Responsive horizontal gutter by width
  static double gutter(double width) {
    if (width >= 1024) return 32;
    if (width >= 600) return 24;
    return 16;
  }
}

abstract final class AppRadius {
  static const double sm = 10; // --radius-s: 0.625rem
  static const double md = 16; // --radius-m: 1rem
  static const double lg = 22; // --radius-l: 1.375rem (ByTune card)
  static const double pill = 999;

  static BorderRadius get smAll => BorderRadius.circular(sm);
  static BorderRadius get mdAll => BorderRadius.circular(md);
  static BorderRadius get lgAll => BorderRadius.circular(lg);
  static BorderRadius get pillAll => BorderRadius.circular(pill);
}

abstract final class AppIconSize {
  static const double sm = 16;
  static const double md = 20;
  static const double lg = 24;
}
