import 'package:flutter/material.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';

/// Open UI inspired slide + fade + subtle scale route transition.
/// Compositor-only (Transform + Opacity) for steady 120 FPS playback.
class AppPageTransition extends StatelessWidget {
  const AppPageTransition({
    super.key,
    required this.animation,
    required this.secondaryAnimation,
    required this.child,
  });

  final Animation<double> animation;
  final Animation<double> secondaryAnimation;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    if (AppMotion.isReducedMotion(context)) return child;

    final enter = CurvedAnimation(
      parent: animation,
      curve: AppMotion.easeOutExpo,
      reverseCurve: AppMotion.exitCurve,
    );
    final exit = CurvedAnimation(
      parent: secondaryAnimation,
      curve: Curves.easeOutCubic,
    );

    return SlideTransition(
      position: Tween<Offset>(
        begin: const Offset(0.055, 0),
        end: Offset.zero,
      ).animate(enter),
      child: FadeTransition(
        opacity: enter,
        child: ScaleTransition(
          scale: Tween<double>(begin: 0.985, end: 1.0).animate(enter),
          child: SlideTransition(
            position: Tween<Offset>(
              begin: Offset.zero,
              end: const Offset(-0.025, 0),
            ).animate(exit),
            child: child,
          ),
        ),
      ),
    );
  }
}

class AppPageTransitionsBuilder extends PageTransitionsBuilder {
  const AppPageTransitionsBuilder();

  @override
  Widget buildTransitions<T>(
    PageRoute<T>? route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    return AppPageTransition(
      animation: animation,
      secondaryAnimation: secondaryAnimation,
      child: child,
    );
  }
}
