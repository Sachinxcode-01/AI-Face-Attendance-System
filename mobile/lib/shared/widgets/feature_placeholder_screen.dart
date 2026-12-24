import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/design_system/design_system.dart';

/// Clean feature-tab placeholder for Phase 2 implementation.
class FeaturePlaceholderScreen extends StatelessWidget {
  const FeaturePlaceholderScreen({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.folderPath,
    required this.phaseLabel,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final String folderPath;
  final String phaseLabel;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Scaffold(
      backgroundColor: p.bg0,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.lg,
            AppSpacing.xl,
            AppSpacing.lg,
            112,
          ),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: GlassSurface(
                elevated: true,
                padding: const EdgeInsets.all(AppSpacing.xl),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 56,
                      height: 56,
                      decoration: BoxDecoration(
                        color: p.accentSoft,
                        borderRadius: AppRadius.mdAll,
                        border: Border.all(
                          color: p.accent.withValues(alpha: 0.35),
                        ),
                      ),
                      child: Icon(icon, size: 26, color: p.accent),
                    ),
                    const SizedBox(height: AppSpacing.md),
                    FBadge(child: Text(phaseLabel)),
                    const SizedBox(height: AppSpacing.sm),
                    Text(
                      title,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.headlineMedium,
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      subtitle,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium,
                    ),
                    const SizedBox(height: AppSpacing.md),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: p.bg1,
                        borderRadius: AppRadius.smAll,
                        border: Border.all(color: p.hairline),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(LucideIcons.folder, size: 14, color: p.accent2),
                          const SizedBox(width: 6),
                          Flexible(
                            child: Text(
                              folderPath,
                              overflow: TextOverflow.ellipsis,
                              style: AppTypography.mono(
                                color: p.accent2,
                                size: 11.5,
                              ),
                            ),
                          ),
                        ],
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
