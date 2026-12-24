import 'package:flutter/material.dart';

/// 3-Layer Design Token Palette synced verbatim with portal/src/app/globals.css.
/// Layer 1: Primitive palette values
/// Layer 2: Semantic theme extension (`AppPalette`) for dark & light parity
abstract final class AppPalettePrimitives {
  // Portal dark neutrals (ByTune + Vercel precision dark)
  static const Color bg0 = Color(0xFF050507);
  static const Color bg1 = Color(0xFF0A0A0E);
  static const Color surface = Color(0xFF101016);
  static const Color panel = Color(0xFF16161D);
  static const Color elev = Color(0xFF1E1E27);

  // Dark ink hierarchy
  static const Color textHiDark = Color(0xFFF5F5F8);
  static const Color textMidDark = Color(0xFFB6B6C2);
  static const Color textLowDark = Color(0xFF8A8A97);

  // Light neutrals (parity mode)
  static const Color bgLight0 = Color(0xFFF5F6FA);
  static const Color bgLight1 = Color(0xFFEEF0F7);
  static const Color surfaceLight = Color(0xFFFFFFFF);
  static const Color panelLight = Color(0xFFF2F3F8);
  static const Color elevLight = Color(0xFFFFFFFF);

  // Light ink hierarchy (>= 4.5:1 contrast)
  static const Color textHiLight = Color(0xFF0D0E14);
  static const Color textMidLight = Color(0xFF424659);
  static const Color textLowLight = Color(0xFF666B82);

  // Brand accents (verbatim from portal)
  static const Color accent = Color(0xFF8F8BFF); // electric periwinkle
  static const Color accent2 = Color(0xFF6FD8FF); // sky cyan
  static const Color accentLightMode = Color(0xFF5148E5);
  static const Color accent2LightMode = Color(0xFF0284C7);

  // Status
  static const Color emerald = Color(0xFF1ED760); // --brand-spotify
  static const Color emeraldLightMode = Color(0xFF15803D);
  static const Color amber = Color(0xFFF3C64F); // --brand-amber
  static const Color amberLightMode = Color(0xFFB45309);
  static const Color danger = Color(0xFFEF4444);
  static const Color dangerDeep = Color(0xFFB91C1C);
}

@immutable
class AppPalette extends ThemeExtension<AppPalette> {
  const AppPalette({
    required this.bg0,
    required this.bg1,
    required this.surface,
    required this.panel,
    required this.elevated,
    required this.glass,
    required this.glassStrong,
    required this.hairline,
    required this.hairlineStrong,
    required this.textHi,
    required this.textMid,
    required this.textLow,
    required this.accent,
    required this.accent2,
    required this.accentSoft,
    required this.onAccent,
    required this.success,
    required this.warning,
    required this.danger,
    required this.shimmerBase,
    required this.shimmerHighlight,
  });

  final Color bg0;
  final Color bg1;
  final Color surface;
  final Color panel;
  final Color elevated;
  final Color glass;
  final Color glassStrong;
  final Color hairline;
  final Color hairlineStrong;
  final Color textHi;
  final Color textMid;
  final Color textLow;
  final Color accent;
  final Color accent2;
  final Color accentSoft;
  final Color onAccent;
  final Color success;
  final Color warning;
  final Color danger;
  final Color shimmerBase;
  final Color shimmerHighlight;

  LinearGradient get accentGradient => LinearGradient(
    begin: Alignment.centerLeft,
    end: Alignment.centerRight,
    colors: [accent, accent2],
  );

  static const AppPalette dark = AppPalette(
    bg0: AppPalettePrimitives.bg0,
    bg1: AppPalettePrimitives.bg1,
    surface: AppPalettePrimitives.surface,
    panel: AppPalettePrimitives.panel,
    elevated: AppPalettePrimitives.elev,
    glass: Color(0x0AFFFFFF), // 4%
    glassStrong: Color(0x12FFFFFF), // 7%
    hairline: Color(0x14FFFFFF), // 8%
    hairlineStrong: Color(0x29FFFFFF), // 16%
    textHi: AppPalettePrimitives.textHiDark,
    textMid: AppPalettePrimitives.textMidDark,
    textLow: AppPalettePrimitives.textLowDark,
    accent: AppPalettePrimitives.accent,
    accent2: AppPalettePrimitives.accent2,
    accentSoft: Color(0x298F8BFF), // 16%
    onAccent: Color(0xFF0A0A0E),
    success: AppPalettePrimitives.emerald,
    warning: AppPalettePrimitives.amber,
    danger: AppPalettePrimitives.danger,
    shimmerBase: Color(0xFF16161E),
    shimmerHighlight: Color(0xFF252533),
  );

  static const AppPalette light = AppPalette(
    bg0: AppPalettePrimitives.bgLight0,
    bg1: AppPalettePrimitives.bgLight1,
    surface: AppPalettePrimitives.surfaceLight,
    panel: AppPalettePrimitives.panelLight,
    elevated: AppPalettePrimitives.elevLight,
    glass: Color(0xB8FFFFFF),
    glassStrong: Color(0xE6FFFFFF),
    hairline: Color(0x140D0E14),
    hairlineStrong: Color(0x240D0E14),
    textHi: AppPalettePrimitives.textHiLight,
    textMid: AppPalettePrimitives.textMidLight,
    textLow: AppPalettePrimitives.textLowLight,
    accent: AppPalettePrimitives.accentLightMode,
    accent2: AppPalettePrimitives.accent2LightMode,
    accentSoft: Color(0x1A5148E5),
    onAccent: Colors.white,
    success: AppPalettePrimitives.emeraldLightMode,
    warning: AppPalettePrimitives.amberLightMode,
    danger: AppPalettePrimitives.dangerDeep,
    shimmerBase: Color(0xFFE4E7F1),
    shimmerHighlight: Color(0xFFF3F5FA),
  );

  static AppPalette of(BuildContext context) =>
      Theme.of(context).extension<AppPalette>() ?? dark;

  @override
  AppPalette copyWith({
    Color? bg0,
    Color? bg1,
    Color? surface,
    Color? panel,
    Color? elevated,
    Color? glass,
    Color? glassStrong,
    Color? hairline,
    Color? hairlineStrong,
    Color? textHi,
    Color? textMid,
    Color? textLow,
    Color? accent,
    Color? accent2,
    Color? accentSoft,
    Color? onAccent,
    Color? success,
    Color? warning,
    Color? danger,
    Color? shimmerBase,
    Color? shimmerHighlight,
  }) {
    return AppPalette(
      bg0: bg0 ?? this.bg0,
      bg1: bg1 ?? this.bg1,
      surface: surface ?? this.surface,
      panel: panel ?? this.panel,
      elevated: elevated ?? this.elevated,
      glass: glass ?? this.glass,
      glassStrong: glassStrong ?? this.glassStrong,
      hairline: hairline ?? this.hairline,
      hairlineStrong: hairlineStrong ?? this.hairlineStrong,
      textHi: textHi ?? this.textHi,
      textMid: textMid ?? this.textMid,
      textLow: textLow ?? this.textLow,
      accent: accent ?? this.accent,
      accent2: accent2 ?? this.accent2,
      accentSoft: accentSoft ?? this.accentSoft,
      onAccent: onAccent ?? this.onAccent,
      success: success ?? this.success,
      warning: warning ?? this.warning,
      danger: danger ?? this.danger,
      shimmerBase: shimmerBase ?? this.shimmerBase,
      shimmerHighlight: shimmerHighlight ?? this.shimmerHighlight,
    );
  }

  @override
  AppPalette lerp(ThemeExtension<AppPalette>? other, double t) {
    if (other is! AppPalette) return this;
    return AppPalette(
      bg0: Color.lerp(bg0, other.bg0, t)!,
      bg1: Color.lerp(bg1, other.bg1, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      panel: Color.lerp(panel, other.panel, t)!,
      elevated: Color.lerp(elevated, other.elevated, t)!,
      glass: Color.lerp(glass, other.glass, t)!,
      glassStrong: Color.lerp(glassStrong, other.glassStrong, t)!,
      hairline: Color.lerp(hairline, other.hairline, t)!,
      hairlineStrong: Color.lerp(hairlineStrong, other.hairlineStrong, t)!,
      textHi: Color.lerp(textHi, other.textHi, t)!,
      textMid: Color.lerp(textMid, other.textMid, t)!,
      textLow: Color.lerp(textLow, other.textLow, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      accent2: Color.lerp(accent2, other.accent2, t)!,
      accentSoft: Color.lerp(accentSoft, other.accentSoft, t)!,
      onAccent: Color.lerp(onAccent, other.onAccent, t)!,
      success: Color.lerp(success, other.success, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      shimmerBase: Color.lerp(shimmerBase, other.shimmerBase, t)!,
      shimmerHighlight: Color.lerp(shimmerHighlight, other.shimmerHighlight, t)!,
    );
  }
}
