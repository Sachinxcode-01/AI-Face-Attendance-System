import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

class _OnboardingSlide {
  const _OnboardingSlide({
    required this.eyebrow,
    required this.title,
    required this.subtitle,
    required this.imagePath,
    required this.accent,
    required this.highlights,
    this.showRolePicker = false,
  });

  final String eyebrow;
  final String title;
  final String subtitle;
  final String imagePath;
  final Color accent;
  final List<(IconData, String)> highlights;
  final bool showRolePicker;
}

const _rolePreviews = <RoleWorkspace, (String, List<String>)>{
  RoleWorkspace.student: (
    'Instant face & QR check-in, safe-bunk tracker, timetable, and leave requests.',
    ['Safe Bunks', 'QR Fallback', 'Timetable'],
  ),
  RoleWorkspace.teacher: (
    'Launch rotating QR sessions, manage live rosters, and approve student leaves.',
    ['Live QR', 'Roster Override', 'Leave Queue'],
  ),
  RoleWorkspace.parent: (
    'Follow ward attendance percentage, arrival alerts, and daily summaries.',
    ['Ward Link', 'Absence Alerts', 'Digest'],
  ),
  RoleWorkspace.admin: (
    'Control RBAC accounts, geofence policies, anti-spoofing, and audit logs.',
    ['RBAC', 'Security Audit', 'Live Streams'],
  ),
  RoleWorkspace.management: (
    'Monitor campus health scores, department risk alerts, and Nexa AI insights.',
    ['Health Score', 'Risk Alerts', 'Nexa AI'],
  ),
};

/// 3-slide full-bleed onboarding tour with generated backgrounds, parallax,
/// step progress indicator, Skip/Back freedom, and an OpenUI role preview card.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _pageCtrl = PageController();
  int _pageIndex = 0;
  double _pageOffset = 0;

  static const _slides = [
    _OnboardingSlide(
      eyebrow: 'BIOMETRIC PRECISION',
      title: 'Attendance in\nunder a second',
      subtitle:
          'Anti-spoofing face recognition paired with encrypted offline QR fallback so every class stays seamless.',
      imagePath: 'assets/images/onboarding_face.jpg',
      accent: AppPalettePrimitives.accent,
      highlights: [
        (LucideIcons.scanFace, 'Liveness verified'),
        (LucideIcons.cloudOff, 'Offline queue sync'),
        (LucideIcons.shieldCheck, 'Encrypted ID vectors'),
      ],
    ),
    _OnboardingSlide(
      eyebrow: 'ROLE-AWARE WORKSPACE',
      title: 'Tailored to\nyour campus role',
      subtitle:
          'Choose your primary role to preview the dashboard and customize your setup wizard.',
      imagePath: 'assets/images/onboarding_roles.jpg',
      accent: AppPalettePrimitives.accent2,
      highlights: [],
      showRolePicker: true,
    ),
    _OnboardingSlide(
      eyebrow: 'NEXA AI & SETUP',
      title: 'Ready for a\nsmarter campus',
      subtitle:
          'Track trends, get safe-bunk insights, and configure your alerts in a quick 3-step setup.',
      imagePath: 'assets/images/onboarding_campus.jpg',
      accent: AppPalettePrimitives.emerald,
      highlights: [
        (LucideIcons.sparkles, 'Nexa AI insights'),
        (LucideIcons.bellRing, 'Smart attendance alerts'),
        (LucideIcons.slidersHorizontal, '3-step role setup'),
      ],
    ),
  ];

  @override
  void initState() {
    super.initState();
    _pageCtrl.addListener(() {
      if (!mounted || !_pageCtrl.hasClients) return;
      setState(() => _pageOffset = _pageCtrl.page ?? _pageIndex.toDouble());
    });
  }

  @override
  void dispose() {
    _pageCtrl.dispose();
    super.dispose();
  }

  Future<void> _finishToLogin() async {
    HapticFeedback.lightImpact();
    final onboarding = context.read<OnboardingController>();
    await onboarding.completeOnboarding();
    if (mounted) context.go(AppRoutes.login);
  }

  Future<void> _finishToDemo() async {
    HapticFeedback.lightImpact();
    final onboarding = context.read<OnboardingController>();
    final session = context.read<SessionController>();
    final role = onboarding.preferredRole;
    await onboarding.completeOnboarding(preferredRole: role);
    session.enterDemoMode(workspace: role);
    if (!mounted) return;
    context.go(
      onboarding.hasCompletedSetup(role) ? AppRoutes.home : AppRoutes.setup,
    );
  }

  void _next() {
    HapticFeedback.selectionClick();
    if (_pageIndex < _slides.length - 1) {
      if (AppMotion.isReducedMotion(context)) {
        _pageCtrl.jumpToPage(_pageIndex + 1);
      } else {
        _pageCtrl.nextPage(
          duration: AppMotion.medium,
          curve: AppMotion.easeOutExpo,
        );
      }
    } else {
      _finishToLogin();
    }
  }

  void _back() {
    if (_pageIndex == 0) return;
    HapticFeedback.selectionClick();
    if (AppMotion.isReducedMotion(context)) {
      _pageCtrl.jumpToPage(_pageIndex - 1);
    } else {
      _pageCtrl.previousPage(
        duration: AppMotion.medium,
        curve: AppMotion.easeOutExpo,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.dark;
    final onboarding = context.watch<OnboardingController>();
    final reduced = AppMotion.isReducedMotion(context);
    final selectedRole = onboarding.preferredRole;
    final slide = _slides[_pageIndex];

    return Scaffold(
      backgroundColor: p.bg0,
      body: Stack(
        fit: StackFit.expand,
        children: [
          // Background layer with smooth cross-fade + subtle parallax
          for (int i = 0; i < _slides.length; i++)
            Builder(
              builder: (context) {
                final delta = _pageOffset - i;
                final opacity = (1.0 - delta.abs()).clamp(0.0, 1.0);
                if (opacity <= 0.01) return const SizedBox.shrink();
                final dx = reduced ? 0.0 : -delta * 28.0;
                return Opacity(
                  opacity: opacity,
                  child: Transform.translate(
                    offset: Offset(dx, 0),
                    child: Image.asset(
                      _slides[i].imagePath,
                      fit: BoxFit.cover,
                      alignment: i == 2
                          ? const Alignment(0.08, -0.1)
                          : Alignment.center,
                      errorBuilder: (_, _, _) => DecoratedBox(
                        decoration: BoxDecoration(
                          gradient: RadialGradient(
                            center: const Alignment(0, -0.45),
                            radius: 1.0,
                            colors: [
                              _slides[i].accent.withValues(alpha: 0.25),
                              p.bg0,
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          // High-contrast vertical scrim for >=4.5:1 text legibility
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                stops: const [0.0, 0.36, 0.68, 1.0],
                colors: [
                  p.bg0.withValues(alpha: 0.55),
                  p.bg0.withValues(alpha: 0.22),
                  p.bg0.withValues(alpha: 0.84),
                  p.bg0,
                ],
              ),
            ),
          ),
          SafeArea(
            child: Column(
              children: [
                // Top step header + Skip
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.sm,
                    AppSpacing.md,
                    0,
                  ),
                  child: Row(
                    children: [
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          color: p.surface.withValues(alpha: 0.72),
                          borderRadius: AppRadius.pillAll,
                          border: Border.all(color: p.hairlineStrong),
                        ),
                        child: Text(
                          '0${_pageIndex + 1} / 0${_slides.length}',
                          style: AppTypography.mono(
                            color: p.textHi,
                            size: 11,
                            weight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const Spacer(),
                      TextButton(
                        onPressed: _finishToLogin,
                        child: Text(
                          'Skip',
                          style: TextStyle(
                            color: p.textMid,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: PageView.builder(
                    controller: _pageCtrl,
                    itemCount: _slides.length,
                    onPageChanged: (i) => setState(() => _pageIndex = i),
                    itemBuilder: (context, index) {
                      final item = _slides[index];
                      return _SlideContent(
                        slide: item,
                        selectedRole: selectedRole,
                        onSelectRole: onboarding.setPreferredRole,
                        reduced: reduced,
                      );
                    },
                  ),
                ),
                // Bottom controls
                Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppSpacing.md,
                    AppSpacing.xs,
                    AppSpacing.md,
                    AppSpacing.md,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          for (int i = 0; i < _slides.length; i++)
                            AnimatedContainer(
                              duration: AppMotion.resolve(
                                context,
                                AppMotion.fast,
                              ),
                              margin: const EdgeInsets.symmetric(horizontal: 4),
                              height: 6,
                              width: i == _pageIndex ? 26 : 6,
                              decoration: BoxDecoration(
                                color: i == _pageIndex
                                    ? slide.accent
                                    : p.hairlineStrong,
                                borderRadius: AppRadius.pillAll,
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: AppSpacing.md),
                      Row(
                        children: [
                          if (_pageIndex > 0) ...[
                            SizedBox(
                              height: 48,
                              child: OutlinedButton(
                                onPressed: _back,
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: p.textHi,
                                  side: BorderSide(color: p.hairlineStrong),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: AppRadius.mdAll,
                                  ),
                                ),
                                child: const Text('Back'),
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                          ],
                          Expanded(
                            child: FButton(
                              onPress: _next,
                              suffix: Icon(
                                _pageIndex == _slides.length - 1
                                    ? LucideIcons.arrowRight
                                    : LucideIcons.chevronRight,
                                size: 16,
                              ),
                              child: Text(
                                _pageIndex == _slides.length - 1
                                    ? 'Get Started'
                                    : 'Continue',
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (_pageIndex == _slides.length - 1) ...[
                        const SizedBox(height: AppSpacing.xs),
                        TextButton.icon(
                          onPressed: _finishToDemo,
                          icon: Icon(
                            selectedRole.icon,
                            size: 15,
                            color: selectedRole.accent,
                          ),
                          label: Text(
                            'Preview ${selectedRole.label} Setup & Demo',
                            style: TextStyle(
                              color: p.textMid,
                              fontWeight: FontWeight.w600,
                              fontSize: 13,
                            ),
                          ),
                        ),
                      ],
                    ],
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

class _SlideContent extends StatelessWidget {
  const _SlideContent({
    required this.slide,
    required this.selectedRole,
    required this.onSelectRole,
    required this.reduced,
  });

  final _OnboardingSlide slide;
  final RoleWorkspace selectedRole;
  final ValueChanged<RoleWorkspace> onSelectRole;
  final bool reduced;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.dark;
    final preview = _rolePreviews[selectedRole]!;

    final content = Column(
      mainAxisAlignment: MainAxisAlignment.end,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
          decoration: BoxDecoration(
            color: slide.accent.withValues(alpha: 0.16),
            borderRadius: AppRadius.pillAll,
            border: Border.all(color: slide.accent.withValues(alpha: 0.45)),
          ),
          child: Text(
            slide.eyebrow,
            style: AppTypography.mono(
              color: slide.accent,
              size: 10.5,
              weight: FontWeight.w700,
            ),
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          slide.title,
          style: Theme.of(context).textTheme.displaySmall?.copyWith(
            color: p.textHi,
            height: 1.1,
          ),
        ),
        const SizedBox(height: AppSpacing.sm),
        Text(
          slide.subtitle,
          style: Theme.of(context).textTheme.bodyLarge?.copyWith(
            color: p.textMid,
          ),
        ),
        const SizedBox(height: AppSpacing.md),
        if (slide.showRolePicker) ...[
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final ws in RoleWorkspace.values) ...[
                  InkWell(
                    borderRadius: AppRadius.pillAll,
                    onTap: () {
                      HapticFeedback.selectionClick();
                      onSelectRole(ws);
                    },
                    child: AnimatedContainer(
                      duration: AppMotion.resolve(context, AppMotion.fast),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: ws == selectedRole
                            ? ws.accent.withValues(alpha: 0.22)
                            : p.surface.withValues(alpha: 0.78),
                        borderRadius: AppRadius.pillAll,
                        border: Border.all(
                          color: ws == selectedRole
                              ? ws.accent
                              : p.hairlineStrong,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            ws.icon,
                            size: 14,
                            color: ws == selectedRole ? ws.accent : p.textMid,
                          ),
                          const SizedBox(width: 6),
                          Text(
                            ws.label,
                            style: TextStyle(
                              fontSize: 12.5,
                              fontWeight: FontWeight.w600,
                              color: ws == selectedRole ? p.textHi : p.textMid,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                ],
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          // OpenUI-inspired live preview card reacting to role selection
          Container(
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: p.panel.withValues(alpha: 0.86),
              borderRadius: AppRadius.lgAll,
              border: Border.all(
                color: selectedRole.accent.withValues(alpha: 0.4),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(
                      selectedRole.icon,
                      size: 16,
                      color: selectedRole.accent,
                    ),
                    const SizedBox(width: 8),
                    Text(
                      selectedRole.shortTag,
                      style: AppTypography.mono(
                        color: selectedRole.accent,
                        size: 11,
                        weight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  preview.$1,
                  style: TextStyle(color: p.textHi, fontSize: 13.5, height: 1.4),
                ),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    for (final tag in preview.$2)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: selectedRole.accent.withValues(alpha: 0.14),
                          borderRadius: AppRadius.pillAll,
                        ),
                        child: Text(
                          tag,
                          style: TextStyle(
                            color: selectedRole.accent,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ] else
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final h in slide.highlights)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 11,
                    vertical: 7,
                  ),
                  decoration: BoxDecoration(
                    color: p.panel.withValues(alpha: 0.78),
                    borderRadius: AppRadius.pillAll,
                    border: Border.all(color: p.hairlineStrong),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(h.$1, size: 14, color: slide.accent),
                      const SizedBox(width: 6),
                      Text(
                        h.$2,
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: p.textHi,
                        ),
                      ),
                    ],
                  ),
                ),
            ],
          ),
      ],
    );

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
        AppSpacing.md,
      ),
      child: reduced
          ? content
          : content
                .animate()
                .fadeIn(duration: AppMotion.normal)
                .slideY(begin: 0.04, end: 0),
    );
  }
}
