import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:smartface_attendance/core/motion/app_page_transitions.dart';
import 'package:smartface_attendance/design_system/tokens/app_colors.dart';
import 'package:smartface_attendance/design_system/tokens/app_spacing.dart';
import 'package:smartface_attendance/design_system/tokens/app_typography.dart';

/// Unified Material 3 + Forui theme builder backed by a single [AppPalette] token source.
abstract final class AppTheme {
  static ThemeData get dark => _buildMaterial(AppPalette.dark, Brightness.dark);
  static ThemeData get light =>
      _buildMaterial(AppPalette.light, Brightness.light);

  static FThemeData get foruiDark =>
      _buildForui(AppPalette.dark, Brightness.dark);
  static FThemeData get foruiLight =>
      _buildForui(AppPalette.light, Brightness.light);

  static ThemeData _buildMaterial(AppPalette p, Brightness brightness) {
    final isDark = brightness == Brightness.dark;
    final textTheme = AppTypography.buildTextTheme(p, brightness);

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      scaffoldBackgroundColor: p.bg0,
      colorScheme: ColorScheme(
        brightness: brightness,
        primary: p.accent,
        onPrimary: p.onAccent,
        secondary: p.accent2,
        onSecondary: p.onAccent,
        error: p.danger,
        onError: Colors.white,
        surface: p.surface,
        onSurface: p.textHi,
      ),
      textTheme: textTheme,
      extensions: <ThemeExtension<dynamic>>[p],
      dividerTheme: DividerThemeData(color: p.hairline, thickness: 0.9),
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        systemOverlayStyle: isDark
            ? SystemUiOverlayStyle.light
            : SystemUiOverlayStyle.dark,
        iconTheme: IconThemeData(color: p.textHi, size: AppIconSize.md),
        titleTextStyle: textTheme.titleLarge,
      ),
      cardTheme: CardThemeData(
        color: p.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: AppRadius.lgAll,
          side: BorderSide(color: p.hairline, width: 0.9),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: p.panel,
        modalBackgroundColor: p.panel,
        elevation: 0,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(AppRadius.lg),
          ),
        ),
      ),
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: AppPageTransitionsBuilder(),
          TargetPlatform.iOS: AppPageTransitionsBuilder(),
          TargetPlatform.macOS: AppPageTransitionsBuilder(),
          TargetPlatform.windows: AppPageTransitionsBuilder(),
          TargetPlatform.linux: AppPageTransitionsBuilder(),
          TargetPlatform.fuchsia: AppPageTransitionsBuilder(),
        },
      ),
    );
  }

  static FThemeData _buildForui(AppPalette p, Brightness brightness) {
    final isDark = brightness == Brightness.dark;
    return FThemeData(
      touch: true,
      debugLabel: isDark ? 'SmartFace Dark' : 'SmartFace Light',
      colors: FColors(
        brightness: brightness,
        systemOverlayStyle: isDark
            ? SystemUiOverlayStyle.light
            : SystemUiOverlayStyle.dark,
        barrier: isDark ? const Color(0x99000000) : const Color(0x40000000),
        background: p.bg0,
        foreground: p.textHi,
        primary: p.accent,
        primaryForeground: p.onAccent,
        secondary: p.panel,
        secondaryForeground: p.textHi,
        muted: p.surface,
        mutedForeground: p.textLow,
        destructive: p.danger,
        destructiveForeground: Colors.white,
        error: p.danger,
        errorForeground: Colors.white,
        card: p.surface,
        border: p.hairlineStrong,
      ),
    );
  }
}
