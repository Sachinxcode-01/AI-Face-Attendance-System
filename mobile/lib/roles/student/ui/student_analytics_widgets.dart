import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:smartface_attendance/core/motion/app_motion.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/roles/student/data/student_models.dart';

/// Segmented pill control adapted from Open UI references:
/// - Harvee Tab Switch Graph Morph (`1410946995`): anchored track + coordinated state switch
/// - Family Fluid Price Charts (`1940261900`): spring-settled sliding selection pill
/// Supports touch, keyboard (arrows / Enter / Space), and reduced motion.
class StudentTimeframeControl extends StatefulWidget {
  const StudentTimeframeControl({
    super.key,
    required this.selected,
    required this.onChanged,
  });

  final AnalyticsWindow selected;
  final ValueChanged<AnalyticsWindow> onChanged;

  @override
  State<StudentTimeframeControl> createState() =>
      _StudentTimeframeControlState();
}

class _StudentTimeframeControlState extends State<StudentTimeframeControl> {
  AnalyticsWindow? _focusedWindow;
  AnalyticsWindow? _pressedWindow;

  void _selectByDelta(int delta) {
    final values = AnalyticsWindow.values;
    final nextIdx = (widget.selected.index + delta).clamp(0, values.length - 1);
    final next = values[nextIdx];
    if (next != widget.selected) {
      HapticFeedback.selectionClick();
      widget.onChanged(next);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    final dur = reduced ? Duration.zero : AppMotion.normal;
    final items = AnalyticsWindow.values;

    return Focus(
      onKeyEvent: (node, event) {
        if (event is! KeyDownEvent) return KeyEventResult.ignored;
        if (event.logicalKey == LogicalKeyboardKey.arrowRight) {
          _selectByDelta(1);
          return KeyEventResult.handled;
        }
        if (event.logicalKey == LogicalKeyboardKey.arrowLeft) {
          _selectByDelta(-1);
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: Container(
        height: 44,
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(
          color: p.panel,
          borderRadius: AppRadius.pillAll,
          border: Border.all(color: p.hairlineStrong, width: 0.9),
        ),
        child: LayoutBuilder(
          builder: (context, constraints) {
            final segmentWidth = constraints.maxWidth / items.length;
            return Stack(
              children: [
                AnimatedPositioned(
                  duration: dur,
                  curve: reduced ? Curves.linear : AppMotion.easeOutExpo,
                  left: widget.selected.index * segmentWidth,
                  width: segmentWidth,
                  top: 0,
                  bottom: 0,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: p.elevated,
                      borderRadius: AppRadius.pillAll,
                      border: Border.all(
                        color: p.accent.withValues(alpha: 0.45),
                        width: 0.9,
                      ),
                    ),
                  ),
                ),
                Row(
                  children: [
                    for (final item in items)
                      Expanded(
                        child: Semantics(
                          button: true,
                          selected: item == widget.selected,
                          label: '${item.label} attendance window',
                          child: FocusableActionDetector(
                            onShowFocusHighlight: (focused) => setState(
                              () => _focusedWindow = focused
                                  ? item
                                  : (_focusedWindow == item
                                        ? null
                                        : _focusedWindow),
                            ),
                            actions: {
                              ActivateIntent: CallbackAction<ActivateIntent>(
                                onInvoke: (_) {
                                  if (item != widget.selected) {
                                    HapticFeedback.selectionClick();
                                    widget.onChanged(item);
                                  }
                                  return null;
                                },
                              ),
                            },
                            child: GestureDetector(
                              behavior: HitTestBehavior.opaque,
                              onTapDown: (_) =>
                                  setState(() => _pressedWindow = item),
                              onTapUp: (_) =>
                                  setState(() => _pressedWindow = null),
                              onTapCancel: () =>
                                  setState(() => _pressedWindow = null),
                              onTap: () {
                                if (item != widget.selected) {
                                  HapticFeedback.selectionClick();
                                  widget.onChanged(item);
                                }
                              },
                              child: AnimatedScale(
                                scale: _pressedWindow == item ? 0.94 : 1.0,
                                duration: reduced
                                    ? Duration.zero
                                    : AppMotion.instant,
                                child: Container(
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    borderRadius: AppRadius.pillAll,
                                    border: _focusedWindow == item
                                        ? Border.all(
                                            color: p.accent2,
                                            width: 1.4,
                                          )
                                        : null,
                                  ),
                                  child: Text(
                                    item.label,
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: TextStyle(
                                      fontSize: 12,
                                      fontWeight: item == widget.selected
                                          ? FontWeight.w700
                                          : FontWeight.w500,
                                      color: item == widget.selected
                                          ? p.textHi
                                          : p.textMid,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Semi-circular readiness gauge adapted from Runmo (`1170541626`).
/// Anchors the outer track, 75% threshold tick, and bottom hub while rotating
/// the needle smoothly to the current or simulated attendance score.
class AttendanceReadinessGauge extends StatelessWidget {
  const AttendanceReadinessGauge({
    super.key,
    required this.percentage,
    this.targetPercentage = 75.0,
    this.delta,
    this.subtitle,
    this.height = 148,
  });

  final double percentage;
  final double targetPercentage;
  final double? delta;
  final String? subtitle;
  final double height;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    final clamped = percentage.clamp(0.0, 100.0);
    final isSafe = clamped >= targetPercentage;
    final activeColor = isSafe ? p.accent : p.danger;

    return Semantics(
      label: 'Attendance readiness gauge',
      value: '${clamped.toStringAsFixed(1)} percent, ${isSafe ? "on track" : "at risk"}',
      child: RepaintBoundary(
        child: TweenAnimationBuilder<double>(
          tween: Tween<double>(end: clamped),
          duration: reduced ? Duration.zero : AppMotion.slow,
          curve: AppMotion.easeOutExpo,
          builder: (context, animatedValue, _) {
            return SizedBox(
              height: height,
              child: Stack(
                alignment: Alignment.bottomCenter,
                children: [
                  Positioned.fill(
                    child: CustomPaint(
                      painter: _ReadinessGaugePainter(
                        value: animatedValue / 100.0,
                        target: (targetPercentage / 100.0).clamp(0.0, 1.0),
                        trackColor: p.hairlineStrong,
                        activeColor: activeColor,
                        secondaryColor: isSafe ? p.accent2 : p.warning,
                        needleColor: p.textHi,
                        hubColor: p.panel,
                        tickColor: p.textLow,
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.only(bottom: 18),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Row(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            Text(
                              '${animatedValue.toStringAsFixed(1)}%',
                              style: AppTypography.mono(
                                color: p.textHi,
                                size: 30,
                                weight: FontWeight.w700,
                              ),
                            ),
                            if (delta != null) ...[
                              const SizedBox(width: 8),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 7,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: (delta! >= 0 ? p.success : p.danger)
                                      .withValues(alpha: 0.16),
                                  borderRadius: AppRadius.pillAll,
                                ),
                                child: Text(
                                  '${delta! >= 0 ? '+' : ''}${delta!.toStringAsFixed(1)}%',
                                  style: AppTypography.mono(
                                    color: delta! >= 0 ? p.success : p.danger,
                                    size: 10.5,
                                    weight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ],
                        ),
                        if (subtitle != null)
                          Text(
                            subtitle!,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ),
    );
  }
}

class _ReadinessGaugePainter extends CustomPainter {
  _ReadinessGaugePainter({
    required this.value,
    required this.target,
    required this.trackColor,
    required this.activeColor,
    required this.secondaryColor,
    required this.needleColor,
    required this.hubColor,
    required this.tickColor,
  });

  final double value;
  final double target;
  final Color trackColor;
  final Color activeColor;
  final Color secondaryColor;
  final Color needleColor;
  final Color hubColor;
  final Color tickColor;

  @override
  void paint(Canvas canvas, Size size) {
    final radius = math.min(size.width * 0.44, size.height * 0.86);
    final center = Offset(size.width / 2, size.height - 12);
    final rect = Rect.fromCircle(center: center, radius: radius);

    // Subtle minor ticks around semi-circle (Runmo motif)
    final tickPaint = Paint()
      ..color = tickColor.withValues(alpha: 0.35)
      ..strokeWidth = 1.4
      ..strokeCap = StrokeCap.round;
    for (var i = 0; i <= 20; i++) {
      final t = i / 20;
      final angle = math.pi + (math.pi * t);
      final inner = radius - (i % 5 == 0 ? 18 : 13);
      final outer = radius - 9;
      canvas.drawLine(
        center + Offset(math.cos(angle) * inner, math.sin(angle) * inner),
        center + Offset(math.cos(angle) * outer, math.sin(angle) * outer),
        tickPaint,
      );
    }

    // Track arc
    final trackPaint = Paint()
      ..color = trackColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 10
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, math.pi, math.pi, false, trackPaint);

    // Active sweeping gradient arc
    final sweep = (math.pi * value.clamp(0.0, 1.0)).clamp(0.001, math.pi);
    final activePaint = Paint()
      ..shader = SweepGradient(
        startAngle: math.pi,
        endAngle: math.pi * 2,
        colors: [activeColor, secondaryColor],
      ).createShader(rect)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 10
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, math.pi, sweep, false, activePaint);

    // 75% minimum eligibility threshold marker
    final targetAngle = math.pi + (math.pi * target);
    final markerOuter =
        center + Offset(math.cos(targetAngle) * (radius + 6), math.sin(targetAngle) * (radius + 6));
    final markerInner =
        center + Offset(math.cos(targetAngle) * (radius - 10), math.sin(targetAngle) * (radius - 10));
    canvas.drawLine(
      markerInner,
      markerOuter,
      Paint()
        ..color = secondaryColor
        ..strokeWidth = 2.2
        ..strokeCap = StrokeCap.round,
    );

    // Rotating needle indicator pivoting from bottom hub
    final needleAngle = math.pi + (math.pi * value.clamp(0.0, 1.0));
    final needleLen = radius - 22;
    final tip =
        center + Offset(math.cos(needleAngle) * needleLen, math.sin(needleAngle) * needleLen);
    canvas.drawLine(
      center,
      tip,
      Paint()
        ..color = needleColor.withValues(alpha: 0.9)
        ..strokeWidth = 2.6
        ..strokeCap = StrokeCap.round,
    );

    // Anchored pivot hub
    canvas.drawCircle(center, 7, Paint()..color = hubColor);
    canvas.drawCircle(
      center,
      7,
      Paint()
        ..color = activeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.2,
    );
  }

  @override
  bool shouldRepaint(covariant _ReadinessGaugePainter old) =>
      old.value != value ||
      old.target != target ||
      old.activeColor != activeColor ||
      old.trackColor != trackColor;
}

/// Dot-matrix activity heatmap adapted from Harvee (`1410946995`).
/// Reorganizes smoothly inside an anchored bounds container when switching windows.
class AttendanceDotMatrix extends StatelessWidget {
  const AttendanceDotMatrix({super.key, required this.snapshot});

  final StudentWindowSnapshot snapshot;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);

    Color dotColor(MatrixCellStatus s) => switch (s) {
      MatrixCellStatus.present => p.success,
      MatrixCellStatus.late => p.warning,
      MatrixCellStatus.absent => p.danger,
      MatrixCellStatus.upcoming => p.accent,
      MatrixCellStatus.none => p.hairlineStrong.withValues(alpha: 0.45),
    };

    return Semantics(
      label:
          'Attendance pattern matrix for ${snapshot.rangeLabel}: ${snapshot.presentCount} present, ${snapshot.lateCount} late, ${snapshot.absentCount} absent',
      child: AnimatedSwitcher(
        duration: reduced ? Duration.zero : AppMotion.normal,
        switchInCurve: AppMotion.easeOutExpo,
        switchOutCurve: AppMotion.exitCurve,
        child: Column(
          key: ValueKey(snapshot.window),
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const SizedBox(width: 38),
                for (final col in snapshot.colLabels)
                  Expanded(
                    child: Text(
                      col,
                      textAlign: TextAlign.center,
                      style: AppTypography.mono(color: p.textLow, size: 9.5),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            for (var r = 0; r < snapshot.matrix.length; r++) ...[
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(
                  children: [
                    SizedBox(
                      width: 38,
                      child: Text(
                        snapshot.rowLabels[r],
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.mono(color: p.textMid, size: 10),
                      ),
                    ),
                    for (var c = 0; c < snapshot.matrix[r].length; c++)
                      Expanded(
                        child: Center(
                          child: Container(
                            width: snapshot.matrix[r][c] == MatrixCellStatus.none
                                ? 5
                                : 10,
                            height: snapshot.matrix[r][c] == MatrixCellStatus.none
                                ? 5
                                : 10,
                            decoration: BoxDecoration(
                              color: dotColor(snapshot.matrix[r][c]),
                              shape: BoxShape.circle,
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 8),
            Wrap(
              spacing: 12,
              runSpacing: 4,
              children: [
                _LegendChip(color: p.success, label: 'Present'),
                _LegendChip(color: p.warning, label: 'Late'),
                _LegendChip(color: p.danger, label: 'Absent'),
                _LegendChip(color: p.accent, label: 'Upcoming'),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _LegendChip extends StatelessWidget {
  const _LegendChip({required this.color, required this.label});

  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 7,
          height: 7,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const SizedBox(width: 5),
        Text(label, style: Theme.of(context).textTheme.labelSmall),
      ],
    );
  }
}

/// Thick rounded donut breakdown paired with stacked legend pills,
/// adapted from Harvee (`1410946995`).
class AttendanceDonutBreakdown extends StatelessWidget {
  const AttendanceDonutBreakdown({
    super.key,
    required this.present,
    required this.late,
    required this.absent,
  });

  final int present;
  final int late;
  final int absent;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    final total = (present + late + absent).clamp(1, 1 << 30);

    return RepaintBoundary(
      child: Row(
        children: [
          SizedBox(
            width: 112,
            height: 112,
            child: TweenAnimationBuilder<double>(
              tween: Tween<double>(end: present / total),
              duration: reduced ? Duration.zero : AppMotion.medium,
              curve: AppMotion.easeOutExpo,
              builder: (context, pFrac, _) {
                final lFrac = (late / total).clamp(0.0, 1.0 - pFrac);
                final aFrac = (1.0 - pFrac - lFrac).clamp(0.0, 1.0);
                return Stack(
                  alignment: Alignment.center,
                  children: [
                    CustomPaint(
                      size: const Size.square(112),
                      painter: _DonutPainter(
                        segments: [
                          (pFrac, p.accent),
                          (lFrac, p.warning),
                          (aFrac, p.danger),
                        ],
                        trackColor: p.hairline,
                      ),
                    ),
                    Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '${present + late + absent}',
                          style: AppTypography.mono(
                            color: p.textHi,
                            size: 18,
                            weight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          'classes',
                          style: Theme.of(context).textTheme.labelSmall,
                        ),
                      ],
                    ),
                  ],
                );
              },
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              children: [
                _BreakdownTile(label: 'Present', count: present, color: p.accent),
                const SizedBox(height: 6),
                _BreakdownTile(label: 'Late', count: late, color: p.warning),
                const SizedBox(height: 6),
                _BreakdownTile(label: 'Absent', count: absent, color: p.danger),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _BreakdownTile extends StatelessWidget {
  const _BreakdownTile({
    required this.label,
    required this.count,
    required this.color,
  });

  final String label;
  final int count;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: p.panel,
        borderRadius: AppRadius.smAll,
        border: Border.all(color: p.hairline, width: 0.9),
      ),
      child: Row(
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              label,
              style: Theme.of(context).textTheme.labelMedium,
            ),
          ),
          Text(
            '$count',
            style: AppTypography.mono(
              color: p.textHi,
              size: 13,
              weight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class _DonutPainter extends CustomPainter {
  _DonutPainter({required this.segments, required this.trackColor});

  final List<(double fraction, Color color)> segments;
  final Color trackColor;

  @override
  void paint(Canvas canvas, Size size) {
    final stroke = 14.0;
    final rect = Rect.fromLTWH(
      stroke / 2,
      stroke / 2,
      size.width - stroke,
      size.height - stroke,
    );
    canvas.drawArc(
      rect,
      0,
      math.pi * 2,
      false,
      Paint()
        ..color = trackColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke,
    );
    var start = -math.pi / 2;
    const gap = 0.08;
    for (final seg in segments) {
      if (seg.$1 <= 0.005) continue;
      final sweep = (math.pi * 2 * seg.$1 - gap).clamp(0.02, math.pi * 2);
      canvas.drawArc(
        rect,
        start,
        sweep,
        false,
        Paint()
          ..color = seg.$2
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..strokeCap = StrokeCap.round,
      );
      start += math.pi * 2 * seg.$1;
    }
  }

  @override
  bool shouldRepaint(covariant _DonutPainter old) => old.segments != segments;
}

/// Smooth spline trend line chart with dashed 75% eligibility line,
/// adapted from Family Fluid Price Charts (`1940261900`).
class StudentTrendSplineChart extends StatelessWidget {
  const StudentTrendSplineChart({
    super.key,
    required this.points,
    required this.labels,
    this.height = 128,
  });

  final List<double> points;
  final List<String> labels;
  final double height;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final reduced = AppMotion.isReducedMotion(context);
    if (points.isEmpty) {
      return Text(
        'No trend data available yet.',
        style: Theme.of(context).textTheme.bodySmall,
      );
    }

    return RepaintBoundary(
      child: Column(
        children: [
          SizedBox(
            height: height - 24,
            width: double.infinity,
            child: TweenAnimationBuilder<double>(
              key: ValueKey(points.join(',')),
              tween: Tween<double>(begin: reduced ? 1.0 : 0.0, end: 1.0),
              duration: reduced ? Duration.zero : AppMotion.medium,
              curve: AppMotion.easeOutExpo,
              builder: (context, t, _) => CustomPaint(
                painter: _SplinePainter(
                  points: points,
                  progress: t,
                  lineColor: p.accent2,
                  fillColor: p.accent,
                  thresholdColor: p.warning.withValues(alpha: 0.65),
                  dotColor: p.textHi,
                ),
              ),
            ),
          ),
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              for (final lbl in labels)
                Expanded(
                  child: Text(
                    lbl,
                    textAlign: TextAlign.center,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall,
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _SplinePainter extends CustomPainter {
  _SplinePainter({
    required this.points,
    required this.progress,
    required this.lineColor,
    required this.fillColor,
    required this.thresholdColor,
    required this.dotColor,
  });

  final List<double> points;
  final double progress;
  final Color lineColor;
  final Color fillColor;
  final Color thresholdColor;
  final Color dotColor;

  @override
  void paint(Canvas canvas, Size size) {
    // 75% dashed policy line
    final targetY = size.height * (1.0 - 0.75);
    final dashPaint = Paint()
      ..color = thresholdColor
      ..strokeWidth = 1.1;
    for (double x = 0; x < size.width; x += 9) {
      canvas.drawLine(
        Offset(x, targetY),
        Offset(math.min(x + 5, size.width), targetY),
        dashPaint,
      );
    }

    final n = points.length;
    final coords = <Offset>[];
    for (var i = 0; i < n; i++) {
      final x = n == 1 ? size.width / 2 : (size.width / (n - 1)) * i;
      final val = points[i].clamp(0.0, 1.0);
      final y = size.height - ((size.height - 14) * val * progress) - 7;
      coords.add(Offset(x, y));
    }

    final linePath = Path()..moveTo(coords.first.dx, coords.first.dy);
    for (var i = 0; i < coords.length - 1; i++) {
      final c1 = Offset((coords[i].dx + coords[i + 1].dx) / 2, coords[i].dy);
      final c2 = Offset((coords[i].dx + coords[i + 1].dx) / 2, coords[i + 1].dy);
      linePath.cubicTo(
        c1.dx,
        c1.dy,
        c2.dx,
        c2.dy,
        coords[i + 1].dx,
        coords[i + 1].dy,
      );
    }

    final fillPath = Path.from(linePath)
      ..lineTo(coords.last.dx, size.height)
      ..lineTo(coords.first.dx, size.height)
      ..close();

    canvas.drawPath(
      fillPath,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            fillColor.withValues(alpha: 0.28),
            fillColor.withValues(alpha: 0.0),
          ],
        ).createShader(Rect.fromLTWH(0, 0, size.width, size.height)),
    );

    canvas.drawPath(
      linePath,
      Paint()
        ..color = lineColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.6
        ..strokeCap = StrokeCap.round,
    );

    // Highlight latest point
    final last = coords.last;
    canvas.drawCircle(last, 5.5, Paint()..color = lineColor);
    canvas.drawCircle(last, 2.6, Paint()..color = dotColor);
  }

  @override
  bool shouldRepaint(covariant _SplinePainter old) =>
      old.progress != progress || old.points != points;
}

/// Snapchat-inspired layered animated fire streak widget (`RepaintBoundary` 120 FPS).
/// Respects reduced-motion accessibility by stopping its flicker loop and rendering
/// a crisp static glowing flame.
class AnimatedStreakFire extends StatefulWidget {
  const AnimatedStreakFire({
    super.key,
    this.size = 24,
    this.active = true,
  });

  final double size;
  final bool active;

  @override
  State<AnimatedStreakFire> createState() => _AnimatedStreakFireState();
}

class _AnimatedStreakFireState extends State<AnimatedStreakFire>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1150),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sync();
  }

  @override
  void didUpdateWidget(covariant AnimatedStreakFire oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  void _sync() {
    final run = widget.active && !AppMotion.isReducedMotion(context);
    if (run && !_ctrl.isAnimating) {
      _ctrl.repeat(reverse: true);
    } else if (!run && _ctrl.isAnimating) {
      _ctrl.stop();
      _ctrl.value = 0.5;
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduced = AppMotion.isReducedMotion(context);
    return Semantics(
      label: widget.active ? 'Active streak flame' : 'Inactive streak flame',
      child: RepaintBoundary(
        child: SizedBox(
          width: widget.size,
          height: widget.size * 1.15,
          child: reduced || !widget.active
              ? CustomPaint(
                  painter: _StreakFlamePainter(phase: 0.5, active: widget.active),
                )
              : AnimatedBuilder(
                  animation: _ctrl,
                  builder: (_, _) => CustomPaint(
                    painter: _StreakFlamePainter(
                      phase: _ctrl.value,
                      active: widget.active,
                    ),
                  ),
                ),
        ),
      ),
    );
  }
}

class _StreakFlamePainter extends CustomPainter {
  _StreakFlamePainter({required this.phase, required this.active});

  final double phase;
  final bool active;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final sway = (phase - 0.5) * w * 0.14;
    final lift = math.sin(phase * math.pi) * h * 0.06;

    if (active) {
      // Soft radial aura behind the flame (Snapchat streak glow)
      canvas.drawCircle(
        Offset(w * 0.5, h * 0.62),
        w * (0.48 + 0.08 * math.sin(phase * math.pi)),
        Paint()
          ..color = const Color(0xFFFF6B00).withValues(alpha: 0.24)
          ..maskFilter = const MaskFilter.blur(BlurStyle.normal, 8),
      );
    }

    // Outer flame body
    final outer = Path()
      ..moveTo(w * 0.5, h * 0.96)
      ..cubicTo(w * 0.08, h * 0.90, w * 0.04, h * 0.50, w * 0.30, h * 0.34)
      ..cubicTo(
        w * 0.32,
        h * 0.18,
        w * 0.44 + sway,
        h * 0.08 - lift,
        w * 0.52 + sway,
        h * 0.04 - lift,
      )
      ..cubicTo(
        w * 0.62,
        h * 0.16,
        w * 0.62,
        h * 0.30,
        w * 0.72,
        h * 0.36,
      )
      ..cubicTo(w * 0.96, h * 0.52, w * 0.92, h * 0.90, w * 0.5, h * 0.96)
      ..close();

    canvas.drawPath(
      outer,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.bottomCenter,
          end: Alignment.topCenter,
          colors: active
              ? const [Color(0xFFFF3D00), Color(0xFFFF7A00), Color(0xFFFFB300)]
              : const [Color(0xFF3E3E4A), Color(0xFF626270)],
        ).createShader(Rect.fromLTWH(0, 0, w, h)),
    );

    // Inner bright core
    final inner = Path()
      ..moveTo(w * 0.5, h * 0.90)
      ..cubicTo(w * 0.27, h * 0.85, w * 0.28, h * 0.56, w * 0.42, h * 0.46)
      ..cubicTo(
        w * 0.46 - sway * 0.5,
        h * 0.36,
        w * 0.50 - sway * 0.6,
        h * 0.30 - lift * 0.5,
        w * 0.54 - sway * 0.4,
        h * 0.42,
      )
      ..cubicTo(w * 0.74, h * 0.55, w * 0.73, h * 0.85, w * 0.5, h * 0.90)
      ..close();

    canvas.drawPath(
      inner,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.bottomCenter,
          end: Alignment.topCenter,
          colors: active
              ? const [Color(0xFFFFC400), Color(0xFFFFF5CC)]
              : const [Color(0xFF6E6E7D), Color(0xFF9696A6)],
        ).createShader(Rect.fromLTWH(0, 0, w, h)),
    );
  }

  @override
  bool shouldRepaint(covariant _StreakFlamePainter old) =>
      old.phase != phase || old.active != active;
}

/// One-shot scroll-triggered staggered entrance animation (fade + slide + scale).
/// Listens to the nearest [Scrollable] position with zero extra dependencies,
/// animates once when entering the viewport, and skips immediately under reduced motion.
class ScrollRevealCard extends StatefulWidget {
  const ScrollRevealCard({
    super.key,
    required this.child,
    this.staggerIndex = 0,
    this.offsetY = 18,
  });

  final Widget child;
  final int staggerIndex;
  final double offsetY;

  @override
  State<ScrollRevealCard> createState() => _ScrollRevealCardState();
}

class _ScrollRevealCardState extends State<ScrollRevealCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;
  late final Animation<double> _curve;
  ScrollPosition? _position;
  bool _revealed = false;
  bool _scheduled = false;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: AppMotion.medium);
    _curve = CurvedAnimation(parent: _ctrl, curve: AppMotion.easeOutExpo);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (AppMotion.isReducedMotion(context)) {
      _revealed = true;
      _ctrl.value = 1.0;
      _detach();
      return;
    }
    _attach();
    WidgetsBinding.instance.addPostFrameCallback((_) => _checkVisibility());
  }

  void _attach() {
    final next = Scrollable.maybeOf(context)?.position;
    if (next == _position) return;
    _detach();
    _position = next;
    _position?.addListener(_checkVisibility);
  }

  void _detach() {
    _position?.removeListener(_checkVisibility);
    _position = null;
  }

  void _checkVisibility() {
    if (!mounted || _revealed) return;
    final box = context.findRenderObject() as RenderBox?;
    if (box == null || !box.hasSize || !box.attached) return;

    final viewportH = MediaQuery.sizeOf(context).height;
    final top = box.localToGlobal(Offset.zero).dy;
    final visible = top < viewportH + 40;
    if (!visible) return;

    _revealed = true;
    _detach();
    final delayMs = (widget.staggerIndex % 4) * 55;
    if (delayMs == 0) {
      _ctrl.forward();
    } else if (!_scheduled) {
      _scheduled = true;
      Future<void>.delayed(Duration(milliseconds: delayMs), () {
        if (mounted) _ctrl.forward();
      });
    }
  }

  @override
  void dispose() {
    _detach();
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (AppMotion.isReducedMotion(context)) return widget.child;
    return RepaintBoundary(
      child: AnimatedBuilder(
        animation: _curve,
        child: widget.child,
        builder: (context, child) {
          final t = _curve.value;
          return Opacity(
            opacity: t.clamp(0.0, 1.0),
            child: Transform.translate(
              offset: Offset(0, widget.offsetY * (1.0 - t)),
              child: Transform.scale(
                scale: 0.965 + (0.035 * t),
                child: child,
              ),
            ),
          );
        },
      ),
    );
  }
}

/// Smooth tabular monospace count-up readout for KPI cards.
/// Uses `AppMotion.slow` and settles instantly when reduced motion is enabled.
class AnimatedCountText extends StatelessWidget {
  const AnimatedCountText({
    super.key,
    required this.value,
    required this.style,
    this.suffix = '',
  });

  final int value;
  final TextStyle style;
  final String suffix;

  @override
  Widget build(BuildContext context) {
    final reduced = AppMotion.isReducedMotion(context);
    if (reduced) {
      return Text(
        '$value$suffix',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: style,
      );
    }
    return TweenAnimationBuilder<int>(
      tween: IntTween(begin: 0, end: value),
      duration: AppMotion.slow,
      curve: AppMotion.easeOutExpo,
      builder: (context, current, _) => Text(
        '$current$suffix',
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: style,
      ),
    );
  }
}

