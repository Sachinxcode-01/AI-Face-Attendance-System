import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_animate/flutter_animate.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';
import 'package:smartface_attendance/features/onboarding/controllers/onboarding_controller.dart';

/// Full-bleed animated splash screen that transitions directly to onboarding,
/// login, workspace selection, role setup wizard, or home.
class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  Timer? _timer;
  bool _navigated = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final delay = AppMotion.isReducedMotion(context)
          ? const Duration(milliseconds: 250)
          : const Duration(milliseconds: 1150);
      _timer = Timer(delay, _proceed);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _proceed() {
    if (!mounted || _navigated) return;
    final session = context.read<SessionController>();
    final onboarding = context.read<OnboardingController>();

    if (session.status == SessionStatus.initializing) {
      _timer = Timer(const Duration(milliseconds: 150), _proceed);
      return;
    }

    _navigated = true;
    if (!onboarding.hasCompletedOnboarding) {
      context.go(AppRoutes.onboarding);
    } else if (session.status == SessionStatus.unauthenticated) {
      context.go(AppRoutes.login);
    } else if (session.status == SessionStatus.workspaceSelection) {
      context.go(AppRoutes.selectWorkspace);
    } else if (!onboarding.hasCompletedSetup(session.activeRoleWorkspace)) {
      context.go(AppRoutes.setup);
    } else {
      context.go(AppRoutes.home);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.dark;
    final reduced = AppMotion.isReducedMotion(context);

    final emblem = Container(
      width: 84,
      height: 84,
      decoration: BoxDecoration(
        gradient: p.accentGradient,
        borderRadius: BorderRadius.circular(24),
        boxShadow: [
          BoxShadow(
            color: p.accent.withValues(alpha: 0.42),
            blurRadius: 36,
            spreadRadius: 2,
          ),
        ],
      ),
      child: Icon(LucideIcons.scanFace, size: 42, color: p.onAccent),
    );

    final titleBlock = Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          'SmartFace AI',
          style: Theme.of(context).textTheme.displaySmall?.copyWith(
            color: p.textHi,
            letterSpacing: -1.0,
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'PRECISION CAMPUS ATTENDANCE',
          style: AppTypography.mono(
            color: p.accent2,
            size: 11,
            weight: FontWeight.w600,
          ).copyWith(letterSpacing: 1.8),
        ),
      ],
    );

    return Scaffold(
      backgroundColor: p.bg0,
      body: Stack(
        fit: StackFit.expand,
        children: [
          Image.asset(
            'assets/images/splash_bg.jpg',
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0, -0.35),
                  radius: 1.1,
                  colors: [
                    p.accent.withValues(alpha: 0.28),
                    p.bg0,
                  ],
                ),
              ),
            ),
          ),
          DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  p.bg0.withValues(alpha: 0.25),
                  p.bg0.withValues(alpha: 0.65),
                  p.bg0.withValues(alpha: 0.94),
                ],
              ),
            ),
          ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.lg,
                vertical: AppSpacing.xl,
              ),
              child: Column(
                children: [
                  const Spacer(flex: 3),
                  reduced
                      ? emblem
                      : emblem
                            .animate()
                            .scale(
                              begin: const Offset(0.84, 0.84),
                              end: const Offset(1, 1),
                              duration: AppMotion.slow,
                              curve: AppMotion.easeOutExpo,
                            )
                            .fadeIn(duration: AppMotion.normal),
                  const SizedBox(height: AppSpacing.lg),
                  reduced
                      ? titleBlock
                      : titleBlock
                            .animate(delay: 140.ms)
                            .fadeIn(duration: AppMotion.medium)
                            .slideY(begin: 0.12, end: 0),
                  const Spacer(flex: 4),
                  SizedBox(
                    width: 112,
                    child: ClipRRect(
                      borderRadius: AppRadius.pillAll,
                      child: LinearProgressIndicator(
                        minHeight: 3,
                        backgroundColor: p.hairlineStrong,
                        valueColor: AlwaysStoppedAnimation<Color>(p.accent),
                      ),
                    ),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Securing campus workspace…',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: p.textMid,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
