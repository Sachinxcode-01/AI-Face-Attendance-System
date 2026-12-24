import 'package:flutter/material.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/tokens/app_colors.dart';
import 'package:smartface_attendance/design_system/tokens/app_spacing.dart';

/// Live pulsing status indicator dot isolated inside its own [RepaintBoundary].
class LivePulseDot extends StatefulWidget {
  const LivePulseDot({
    super.key,
    this.color,
    this.size = 8,
    this.active = true,
  });

  final Color? color;
  final double size;
  final bool active;

  @override
  State<LivePulseDot> createState() => _LivePulseDotState();
}

class _LivePulseDotState extends State<LivePulseDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(vsync: this, duration: AppMotion.pulse);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncAnimation();
  }

  @override
  void didUpdateWidget(covariant LivePulseDot oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncAnimation();
  }

  void _syncAnimation() {
    final shouldRun = widget.active && !AppMotion.isReducedMotion(context);
    if (shouldRun && !_controller.isAnimating) {
      _controller.repeat();
    } else if (!shouldRun && _controller.isAnimating) {
      _controller.stop();
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = widget.color ?? AppPalette.of(context).success;
    final reduced = AppMotion.isReducedMotion(context);

    final dot = Container(
      width: widget.size,
      height: widget.size,
      decoration: BoxDecoration(color: c, shape: BoxShape.circle),
    );

    if (reduced || !widget.active) return dot;

    return RepaintBoundary(
      child: SizedBox(
        width: widget.size * 2.2,
        height: widget.size * 2.2,
        child: Stack(
          alignment: Alignment.center,
          children: [
            AnimatedBuilder(
              animation: _controller,
              builder: (context, _) {
                final t = Curves.easeOut.transform(_controller.value);
                return Transform.scale(
                  scale: 0.9 + (t * 1.25),
                  child: Opacity(
                    opacity: (1.0 - t) * 0.55,
                    child: Container(
                      width: widget.size,
                      height: widget.size,
                      decoration: BoxDecoration(
                        color: c,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
                );
              },
            ),
            dot,
          ],
        ),
      ),
    );
  }
}

/// Interactive vector icon button with >=48dp touch target, spring press scale,
/// and optional notification count badge.
class AnimatedIconAction extends StatefulWidget {
  const AnimatedIconAction({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onTap,
    this.badgeCount = 0,
    this.accentColor,
    this.filled = true,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback onTap;
  final int badgeCount;
  final Color? accentColor;
  final bool filled;

  @override
  State<AnimatedIconAction> createState() => _AnimatedIconActionState();
}

class _AnimatedIconActionState extends State<AnimatedIconAction> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);

    return Semantics(
      button: true,
      label: widget.badgeCount > 0
          ? '${widget.tooltip}, ${widget.badgeCount} unread'
          : widget.tooltip,
      child: Tooltip(
        message: widget.tooltip,
        child: GestureDetector(
          onTapDown: (_) => setState(() => _pressed = true),
          onTapUp: (_) => setState(() => _pressed = false),
          onTapCancel: () => setState(() => _pressed = false),
          onTap: widget.onTap,
          behavior: HitTestBehavior.opaque,
          child: SizedBox(
            width: AppSpacing.minTap,
            height: AppSpacing.minTap,
            child: Center(
              child: AnimatedScale(
                scale: _pressed ? 0.9 : 1.0,
                duration: reduced ? Duration.zero : AppMotion.fast,
                curve: AppMotion.springPop,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Container(
                      width: 40,
                      height: 40,
                      decoration: BoxDecoration(
                        color: widget.filled ? p.panel : Colors.transparent,
                        borderRadius: AppRadius.smAll,
                        border: widget.filled
                            ? Border.all(color: p.hairline, width: 0.9)
                            : null,
                      ),
                      child: Icon(
                        widget.icon,
                        size: AppIconSize.md,
                        color: widget.accentColor ?? p.textHi,
                      ),
                    ),
                    if (widget.badgeCount > 0)
                      Positioned(
                        top: -3,
                        right: -3,
                        child: Container(
                          constraints: const BoxConstraints(
                            minWidth: 18,
                            minHeight: 18,
                          ),
                          padding: const EdgeInsets.symmetric(horizontal: 4),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: p.accent,
                            borderRadius: AppRadius.pillAll,
                            border: Border.all(color: p.bg0, width: 1.5),
                          ),
                          child: Text(
                            widget.badgeCount > 99
                                ? '99+'
                                : '${widget.badgeCount}',
                            style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              color: p.onAccent,
                              height: 1,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
