import 'dart:ui';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/models/auth_models.dart';
import 'package:smartface_attendance/features/auth/ui/widgets/auth_aurora_background.dart';

/// Shared modern auth shell with kinetic aurora wave-mesh, sticky frosted header,
/// top accent sheen card, and Open UI smooth entrance choreography.
class AuthScaffold extends StatelessWidget {
  const AuthScaffold({
    super.key,
    required this.title,
    required this.subtitle,
    required this.child,
    this.footer,
    this.onBack,
    this.badgeLabel = 'ZERO-TRUST AUTH',
  });

  final String title;
  final String subtitle;
  final Widget child;
  final Widget? footer;
  final VoidCallback? onBack;
  final String badgeLabel;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final themeCtrl = context.watch<ThemeController>();
    final reduced = AppMotion.isReducedMotion(context);

    final heading = Column(
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: p.accentSoft,
            borderRadius: AppRadius.pillAll,
            border: Border.all(color: p.accent.withValues(alpha: 0.3)),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              LivePulseDot(color: p.success, size: 6),
              const SizedBox(width: 5),
              Text(
                badgeLabel,
                style: AppTypography.mono(
                  color: p.accent,
                  size: 10,
                  weight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          title,
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.headlineMedium?.copyWith(
            fontSize: 25,
            fontWeight: FontWeight.w700,
            letterSpacing: -0.7,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          subtitle,
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            color: p.textMid,
            height: 1.45,
          ),
        ),
      ],
    );

    final card = ClipRRect(
      borderRadius: BorderRadius.circular(18),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 16, sigmaY: 16),
        child: Container(
          decoration: BoxDecoration(
            color: p.surface.withValues(
              alpha: Theme.of(context).brightness == Brightness.dark ? 0.84 : 0.92,
            ),
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: p.hairlineStrong, width: 0.9),
          ),
          child: Stack(
            children: [
              // Signature top accent sheen matching portal AuthScreenLayout
              Positioned(
                top: 0,
                left: 28,
                right: 28,
                height: 1.2,
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      colors: [
                        Colors.transparent,
                        p.accent.withValues(alpha: 0.85),
                        p.accent2.withValues(alpha: 0.7),
                        Colors.transparent,
                      ],
                    ),
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    child,
                    if (footer != null) ...[
                      const SizedBox(height: AppSpacing.md),
                      Divider(height: 1, color: p.hairline),
                      const SizedBox(height: AppSpacing.md),
                      footer!,
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );

    return Scaffold(
      backgroundColor: p.bg0,
      body: Stack(
        children: [
          const Positioned.fill(child: AuthAuroraBackground()),
          SafeArea(
            child: Column(
              children: [
                // Sticky translucent top brand bar
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.xs,
                    AppSpacing.md,
                    AppSpacing.xs,
                  ),
                  child: Row(
                    children: [
                      if (onBack != null) ...[
                        AnimatedIconAction(
                          icon: LucideIcons.arrowLeft,
                          tooltip: 'Back',
                          onTap: onBack!,
                        ),
                        const SizedBox(width: AppSpacing.xs),
                      ],
                      Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          gradient: p.accentGradient,
                          borderRadius: AppRadius.smAll,
                        ),
                        child: Icon(
                          LucideIcons.scanFace,
                          size: 19,
                          color: p.onAccent,
                        ),
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      Expanded(
                        child: Text(
                          'SmartFace',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleMedium
                              ?.copyWith(fontWeight: FontWeight.w800),
                        ),
                      ),
                      AnimatedIconAction(
                        icon: themeCtrl.isDark
                            ? LucideIcons.sun
                            : LucideIcons.moon,
                        tooltip: themeCtrl.isDark
                            ? 'Switch to light theme'
                            : 'Switch to dark theme',
                        onTap: () {
                          HapticFeedback.selectionClick();
                          themeCtrl.toggle();
                        },
                      ),
                    ],
                  ),
                ),
                // Main centered scrollable content
                Expanded(
                  child: Center(
                    child: SingleChildScrollView(
                      physics: const BouncingScrollPhysics(),
                      padding: const EdgeInsets.fromLTRB(
                        AppSpacing.md,
                        AppSpacing.sm,
                        AppSpacing.md,
                        AppSpacing.xl,
                      ),
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 440),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            reduced
                                ? heading
                                : heading
                                      .animate()
                                      .fadeIn(
                                        duration: AppMotion.normal,
                                        curve: AppMotion.easeOutExpo,
                                      )
                                      .slideY(begin: 0.06, end: 0),
                            const SizedBox(height: AppSpacing.lg),
                            reduced
                                ? card
                                : card
                                      .animate(
                                        delay: const Duration(milliseconds: 60),
                                      )
                                      .fadeIn(
                                        duration: AppMotion.medium,
                                        curve: AppMotion.easeOutExpo,
                                      )
                                      .slideY(begin: 0.05, end: 0)
                                      .scale(
                                        begin: const Offset(0.985, 0.985),
                                        end: const Offset(1, 1),
                                      ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Primary gradient pill CTA matching portal `.btn-pill-accent`.
class AuthPrimaryButton extends StatefulWidget {
  const AuthPrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.loading = false,
    this.success = false,
    this.enabled = true,
  });

  final String label;
  final VoidCallback onPressed;
  final IconData? icon;
  final bool loading;
  final bool success;
  final bool enabled;

  @override
  State<AuthPrimaryButton> createState() => _AuthPrimaryButtonState();
}

class _AuthPrimaryButtonState extends State<AuthPrimaryButton> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final active = widget.enabled && !widget.loading && !widget.success;
    final reduced = AppMotion.isReducedMotion(context);

    return Semantics(
      button: true,
      enabled: active,
      label: widget.label,
      child: GestureDetector(
        onTapDown: active ? (_) => setState(() => _pressed = true) : null,
        onTapUp: active ? (_) => setState(() => _pressed = false) : null,
        onTapCancel: active ? () => setState(() => _pressed = false) : null,
        onTap: active
            ? () {
                HapticFeedback.lightImpact();
                widget.onPressed();
              }
            : null,
        child: AnimatedScale(
          scale: _pressed ? 0.975 : 1.0,
          duration: reduced ? Duration.zero : AppMotion.instant,
          curve: AppMotion.easeOutExpo,
          child: AnimatedContainer(
            duration: reduced ? Duration.zero : AppMotion.fast,
            height: 48,
            decoration: BoxDecoration(
              gradient: widget.success
                  ? LinearGradient(colors: [p.success, p.accent2])
                  : active
                  ? p.accentGradient
                  : null,
              color: !active && !widget.success ? p.panel : null,
              borderRadius: AppRadius.smAll,
              border: !active && !widget.success
                  ? Border.all(color: p.hairline)
                  : null,
              boxShadow: active || widget.success
                  ? [
                      BoxShadow(
                        color: (widget.success ? p.success : p.accent)
                            .withValues(alpha: 0.28),
                        blurRadius: 18,
                        offset: const Offset(0, 6),
                      ),
                    ]
                  : null,
            ),
            child: Center(
              child: widget.loading
                  ? SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(
                        strokeWidth: 2.1,
                        color: p.onAccent,
                      ),
                    )
                  : Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (widget.success) ...[
                          Icon(
                            LucideIcons.circleCheck,
                            size: 17,
                            color: p.onAccent,
                          ),
                          const SizedBox(width: 8),
                        ] else if (widget.icon != null) ...[
                          Icon(
                            widget.icon,
                            size: 17,
                            color: active ? p.onAccent : p.textLow,
                          ),
                          const SizedBox(width: 8),
                        ],
                        Flexible(
                          child: Text(
                            widget.label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: active || widget.success
                                  ? p.onAccent
                                  : p.textLow,
                            ),
                          ),
                        ),
                      ],
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Precision hairline input matching portal `AuthInput` with mono label & toggle.
class AuthField extends StatefulWidget {
  const AuthField({
    super.key,
    required this.controller,
    required this.label,
    required this.hint,
    required this.icon,
    this.trailingLabel,
    this.isPassword = false,
    this.keyboardType,
    this.autofillHints,
    this.textInputAction = TextInputAction.next,
    this.onSubmitted,
    this.onChanged,
    this.validator,
    this.enabled = true,
  });

  final TextEditingController controller;
  final String label;
  final String hint;
  final IconData icon;
  final Widget? trailingLabel;
  final bool isPassword;
  final TextInputType? keyboardType;
  final Iterable<String>? autofillHints;
  final TextInputAction textInputAction;
  final ValueChanged<String>? onSubmitted;
  final ValueChanged<String>? onChanged;
  final FormFieldValidator<String>? validator;
  final bool enabled;

  @override
  State<AuthField> createState() => _AuthFieldState();
}

class _AuthFieldState extends State<AuthField> {
  bool _obscure = true;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                widget.label.toUpperCase(),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AppTypography.mono(
                  color: p.textMid,
                  size: 10.5,
                  weight: FontWeight.w600,
                ),
              ),
            ),
            if (widget.trailingLabel != null) widget.trailingLabel!,
          ],
        ),
        const SizedBox(height: 6),
        TextFormField(
          controller: widget.controller,
          enabled: widget.enabled,
          obscureText: widget.isPassword && _obscure,
          keyboardType: widget.keyboardType,
          autofillHints: widget.autofillHints,
          textInputAction: widget.textInputAction,
          onFieldSubmitted: widget.onSubmitted,
          onChanged: widget.onChanged,
          validator: widget.validator,
          style: TextStyle(color: p.textHi, fontSize: 14),
          decoration: InputDecoration(
            hintText: widget.hint,
            hintStyle: TextStyle(color: p.textLow, fontSize: 13.5),
            prefixIcon: Icon(widget.icon, size: 17, color: p.textLow),
            suffixIcon: widget.isPassword
                ? IconButton(
                    tooltip: _obscure ? 'Show password' : 'Hide password',
                    icon: Icon(
                      _obscure ? LucideIcons.eye : LucideIcons.eyeOff,
                      size: 17,
                      color: p.textLow,
                    ),
                    onPressed: () => setState(() => _obscure = !_obscure),
                  )
                : null,
            filled: true,
            fillColor: p.bg1,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 14,
              vertical: 14,
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: AppRadius.smAll,
              borderSide: BorderSide(color: p.hairlineStrong),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: AppRadius.smAll,
              borderSide: BorderSide(color: p.accent, width: 1.4),
            ),
            errorBorder: OutlineInputBorder(
              borderRadius: AppRadius.smAll,
              borderSide: BorderSide(color: p.danger),
            ),
            focusedErrorBorder: OutlineInputBorder(
              borderRadius: AppRadius.smAll,
              borderSide: BorderSide(color: p.danger, width: 1.4),
            ),
            disabledBorder: OutlineInputBorder(
              borderRadius: AppRadius.smAll,
              borderSide: BorderSide(color: p.hairline),
            ),
          ),
        ),
      ],
    );
  }
}

enum AuthAlertVariant { error, notice, success }

/// Animated status banner matching portal `AuthAlert` with live-region semantics.
class AuthAlertBanner extends StatelessWidget {
  const AuthAlertBanner({
    super.key,
    required this.variant,
    required this.message,
  });

  final AuthAlertVariant variant;
  final String? message;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final msg = message?.trim() ?? '';
    final (color, icon) = switch (variant) {
      AuthAlertVariant.error => (p.danger, LucideIcons.circleAlert),
      AuthAlertVariant.notice => (p.accent, LucideIcons.info),
      AuthAlertVariant.success => (p.success, LucideIcons.circleCheck),
    };

    final content = msg.isEmpty
        ? const SizedBox.shrink()
        : Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: Semantics(
              liveRegion: true,
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: color.withValues(alpha: 0.12),
                  borderRadius: AppRadius.smAll,
                  border: Border.all(color: color.withValues(alpha: 0.42)),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(top: 1),
                      child: Icon(icon, size: 15, color: color),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        msg,
                        style: AppTypography.mono(
                          color: p.textHi,
                          size: 11.5,
                          weight: FontWeight.w500,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );

    if (AppMotion.isReducedMotion(context)) return content;

    return AnimatedSize(
      duration: AppMotion.fast,
      curve: AppMotion.easeOutExpo,
      child: content,
    );
  }
}

/// Real-time 4-segment Password Strength meter matching website & backend policy.
class PasswordStrengthMeter extends StatelessWidget {
  const PasswordStrengthMeter({super.key, required this.password});

  final String password;

  @override
  Widget build(BuildContext context) {
    if (password.isEmpty) return const SizedBox.shrink();
    final p = AppPalette.of(context);
    final res = PasswordPolicyResult.evaluate(password);
    final barColor = switch (res.score) {
      <= 1 => p.danger,
      2 => p.warning,
      _ => p.success,
    };

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Text(
                'Password strength',
                style: AppTypography.mono(color: p.textLow, size: 10.5),
              ),
              const Spacer(),
              Text(
                res.label,
                style: AppTypography.mono(
                  color: barColor,
                  size: 10.5,
                  weight: FontWeight.w700,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              for (var i = 1; i <= 4; i++) ...[
                Expanded(
                  child: AnimatedContainer(
                    duration: AppMotion.resolve(context, AppMotion.fast),
                    height: 4,
                    decoration: BoxDecoration(
                      color: res.score >= i ? barColor : p.hairlineStrong,
                      borderRadius: AppRadius.pillAll,
                    ),
                  ),
                ),
                if (i < 4) const SizedBox(width: 4),
              ],
            ],
          ),
          const SizedBox(height: 8),
          _PolicyRow(
            met: res.hasMinLength,
            text: 'At least 8 characters (12+ passphrase)',
          ),
          _PolicyRow(
            met: res.hasCaseMix,
            text: 'Uppercase & lowercase letters',
          ),
          _PolicyRow(
            met: res.hasNumSymbol,
            text: 'Number & symbol (or 12+ chars)',
          ),
        ],
      ),
    );
  }
}

class _PolicyRow extends StatelessWidget {
  const _PolicyRow({required this.met, required this.text});

  final bool met;
  final String text;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 3),
      child: Row(
        children: [
          Icon(
            met ? LucideIcons.check : LucideIcons.circle,
            size: 12,
            color: met ? p.success : p.textLow,
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              text,
              style: TextStyle(
                fontSize: 11,
                color: met ? p.success : p.textLow,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// 6-digit auto-advancing, paste-friendly numeric OTP input widget.
class OtpCodeInput extends StatefulWidget {
  const OtpCodeInput({
    super.key,
    required this.onChanged,
    required this.onCompleted,
    this.enabled = true,
  });

  final ValueChanged<String> onChanged;
  final ValueChanged<String> onCompleted;
  final bool enabled;

  @override
  State<OtpCodeInput> createState() => _OtpCodeInputState();
}

class _OtpCodeInputState extends State<OtpCodeInput> {
  static const int _len = 6;
  late final List<TextEditingController> _ctrls;
  late final List<FocusNode> _nodes;

  @override
  void initState() {
    super.initState();
    _ctrls = List.generate(_len, (_) => TextEditingController());
    _nodes = List.generate(_len, (_) => FocusNode());
  }

  @override
  void dispose() {
    for (final c in _ctrls) {
      c.dispose();
    }
    for (final n in _nodes) {
      n.dispose();
    }
    super.dispose();
  }

  String get _code => _ctrls.map((c) => c.text).join();

  void _handleInput(int index, String value) {
    final digits = value.replaceAll(RegExp(r'\D'), '');
    if (digits.length > 1) {
      // Handle pasting full 6-digit OTP code
      for (var i = 0; i < _len; i++) {
        _ctrls[i].text = i < digits.length ? digits[i] : '';
      }
      final next = digits.length.clamp(0, _len - 1);
      _nodes[next].requestFocus();
    } else {
      _ctrls[index].text = digits;
      if (digits.isNotEmpty && index < _len - 1) {
        _nodes[index + 1].requestFocus();
      } else if (digits.isEmpty && index > 0) {
        _nodes[index - 1].requestFocus();
      }
    }
    final code = _code;
    widget.onChanged(code);
    if (code.length == _len) {
      widget.onCompleted(code);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Row(
      children: [
        for (var i = 0; i < _len; i++) ...[
          Expanded(
            child: SizedBox(
              height: 52,
              child: TextField(
                controller: _ctrls[i],
                focusNode: _nodes[i],
                enabled: widget.enabled,
                textAlign: TextAlign.center,
                keyboardType: TextInputType.number,
                textInputAction: i == _len - 1
                    ? TextInputAction.done
                    : TextInputAction.next,
                autofillHints: i == 0
                    ? const [AutofillHints.oneTimeCode]
                    : null,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                style: AppTypography.mono(
                  color: p.textHi,
                  size: 19,
                  weight: FontWeight.w700,
                ),
                decoration: InputDecoration(
                  counterText: '',
                  filled: true,
                  fillColor: p.bg1,
                  contentPadding: EdgeInsets.zero,
                  enabledBorder: OutlineInputBorder(
                    borderRadius: AppRadius.smAll,
                    borderSide: BorderSide(color: p.hairlineStrong),
                  ),
                  focusedBorder: OutlineInputBorder(
                    borderRadius: AppRadius.smAll,
                    borderSide: BorderSide(color: p.accent, width: 1.6),
                  ),
                ),
                onChanged: (v) => _handleInput(i, v),
              ),
            ),
          ),
          if (i < _len - 1) const SizedBox(width: 6),
        ],
      ],
    );
  }
}

/// Crisp vector SSO buttons matching Google, GitHub, and LinkedIn official marks.
class OAuthProviderButton extends StatelessWidget {
  const OAuthProviderButton({
    super.key,
    required this.provider,
    required this.onTap,
    this.compact = false,
    this.enabled = true,
  });

  final OAuthProvider provider;
  final VoidCallback onTap;
  final bool compact;
  final bool enabled;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final label = compact ? provider.shortLabel : provider.label;
    return Semantics(
      button: true,
      enabled: enabled,
      label: provider.label,
      child: InkWell(
        borderRadius: AppRadius.smAll,
        onTap: enabled
            ? () {
                HapticFeedback.selectionClick();
                onTap();
              }
            : null,
        child: Container(
          height: compact ? 42 : 44,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          decoration: BoxDecoration(
            color: p.bg1,
            borderRadius: AppRadius.smAll,
            border: Border.all(color: p.hairlineStrong, width: 0.9),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              SizedBox(
                width: 18,
                height: 18,
                child: _buildMark(context, p),
              ),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: p.textHi,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildMark(BuildContext context, AppPalette p) {
    return switch (provider) {
      OAuthProvider.google => const CustomPaint(painter: _GoogleMarkPainter()),
      OAuthProvider.github => CustomPaint(
        painter: _GitHubMarkPainter(color: p.textHi),
      ),
      OAuthProvider.linkedin => Container(
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: const Color(0xFF0A66C2),
          borderRadius: BorderRadius.circular(3.5),
        ),
        child: const Text(
          'in',
          style: TextStyle(
            color: Colors.white,
            fontSize: 11.5,
            fontWeight: FontWeight.w900,
            height: 1,
          ),
        ),
      ),
    };
  }
}

class _GitHubMarkPainter extends CustomPainter {
  const _GitHubMarkPainter({required this.color});
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width / 24.0;
    final path = Path()
      ..moveTo(12 * s, 2 * s)
      ..cubicTo(6.48 * s, 2 * s, 2 * s, 6.48 * s, 2 * s, 12 * s)
      ..cubicTo(2 * s, 16.42 * s, 4.87 * s, 20.17 * s, 8.84 * s, 21.5 * s)
      ..cubicTo(9.34 * s, 21.58 * s, 9.5 * s, 21.27 * s, 9.5 * s, 21 * s)
      ..lineTo(9.5 * s, 19.31 * s)
      ..cubicTo(6.73 * s, 19.91 * s, 6.14 * s, 17.97 * s, 6.14 * s, 17.97 * s)
      ..cubicTo(5.68 * s, 16.81 * s, 5.03 * s, 16.5 * s, 5.03 * s, 16.5 * s)
      ..cubicTo(4.12 * s, 15.88 * s, 5.1 * s, 15.9 * s, 5.1 * s, 15.9 * s)
      ..cubicTo(6.1 * s, 15.97 * s, 6.63 * s, 16.93 * s, 6.63 * s, 16.93 * s)
      ..cubicTo(7.5 * s, 18.45 * s, 8.97 * s, 18 * s, 9.54 * s, 17.76 * s)
      ..cubicTo(9.63 * s, 17.11 * s, 9.89 * s, 16.67 * s, 10.17 * s, 16.42 * s)
      ..cubicTo(7.95 * s, 16.17 * s, 5.62 * s, 15.31 * s, 5.62 * s, 11.5 * s)
      ..cubicTo(5.62 * s, 10.39 * s, 6 * s, 9.5 * s, 6.65 * s, 8.79 * s)
      ..cubicTo(6.55 * s, 8.54 * s, 6.2 * s, 7.5 * s, 6.75 * s, 6.15 * s)
      ..cubicTo(6.75 * s, 6.15 * s, 7.59 * s, 5.88 * s, 9.5 * s, 7.17 * s)
      ..cubicTo(10.29 * s, 6.95 * s, 11.15 * s, 6.84 * s, 12 * s, 6.84 * s)
      ..cubicTo(12.85 * s, 6.84 * s, 13.71 * s, 6.95 * s, 14.5 * s, 7.17 * s)
      ..cubicTo(16.41 * s, 5.88 * s, 17.25 * s, 6.15 * s, 17.25 * s, 6.15 * s)
      ..cubicTo(17.8 * s, 7.5 * s, 17.45 * s, 8.54 * s, 17.35 * s, 8.79 * s)
      ..cubicTo(18 * s, 9.5 * s, 18.38 * s, 10.39 * s, 18.38 * s, 11.5 * s)
      ..cubicTo(18.38 * s, 15.32 * s, 16.04 * s, 16.16 * s, 13.81 * s, 16.41 * s)
      ..cubicTo(14.17 * s, 16.72 * s, 14.5 * s, 17.33 * s, 14.5 * s, 18.26 * s)
      ..lineTo(14.5 * s, 21 * s)
      ..cubicTo(14.5 * s, 21.27 * s, 14.66 * s, 21.59 * s, 15.17 * s, 21.5 * s)
      ..cubicTo(19.14 * s, 20.16 * s, 22 * s, 16.42 * s, 22 * s, 12 * s)
      ..cubicTo(22 * s, 6.48 * s, 17.52 * s, 2 * s, 12 * s, 2 * s)
      ..close();
    canvas.drawPath(path, Paint()..color = color);
  }

  @override
  bool shouldRepaint(covariant _GitHubMarkPainter oldDelegate) =>
      oldDelegate.color != color;
}

class _GoogleMarkPainter extends CustomPainter {
  const _GoogleMarkPainter();

  @override
  void paint(Canvas canvas, Size size) {
    final s = size.width;
    final stroke = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = s * 0.2
      ..strokeCap = StrokeCap.butt;
    final rect = Rect.fromLTWH(s * 0.12, s * 0.12, s * 0.76, s * 0.76);
    stroke.color = const Color(0xFFEA4335);
    canvas.drawArc(rect, -2.55, 1.85, false, stroke);
    stroke.color = const Color(0xFF4285F4);
    canvas.drawArc(rect, -0.7, 1.55, false, stroke);
    stroke.color = const Color(0xFF34A853);
    canvas.drawArc(rect, 0.85, 1.65, false, stroke);
    stroke.color = const Color(0xFFFBBC05);
    canvas.drawArc(rect, 2.5, 1.25, false, stroke);
    canvas.drawRect(
      Rect.fromLTWH(s * 0.5, s * 0.41, s * 0.4, s * 0.18),
      Paint()..color = const Color(0xFF4285F4),
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Hairline horizontal divider with centered monospace label.
class AuthDivider extends StatelessWidget {
  const AuthDivider({super.key, required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Row(
      children: [
        Expanded(child: Divider(color: p.hairline)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Text(
            label.toUpperCase(),
            style: AppTypography.mono(
              color: p.textLow,
              size: 9.5,
              weight: FontWeight.w600,
            ),
          ),
        ),
        Expanded(child: Divider(color: p.hairline)),
      ],
    );
  }
}
