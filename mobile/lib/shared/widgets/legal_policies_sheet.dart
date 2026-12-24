import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/design_system/design_system.dart';

enum LegalTab {
  privacy('Privacy'),
  terms('Terms'),
  rights('Data Rights');

  const LegalTab(this.label);
  final String label;
}

/// Complete in-app Privacy Policy, Terms of Service & Biometric Data Rights sheet
/// synced with `portal/src/app/privacy/page.tsx` and `portal/src/app/terms/page.tsx`.
Future<void> showLegalPoliciesSheet(
  BuildContext context, {
  LegalTab initialTab = LegalTab.privacy,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => _LegalPoliciesSheet(initialTab: initialTab),
  );
}

class _LegalPoliciesSheet extends StatefulWidget {
  const _LegalPoliciesSheet({required this.initialTab});

  final LegalTab initialTab;

  @override
  State<_LegalPoliciesSheet> createState() => _LegalPoliciesSheetState();
}

class _LegalPoliciesSheetState extends State<_LegalPoliciesSheet> {
  late LegalTab _tab = widget.initialTab;

  static const _privacySections = [
    (
      '1. Biometric & Operational Data Lifecycle',
      'Live verification frames sent to /attendance/mark/face are decoded in memory and cleared immediately without saving raw verification images to disk. Self-service enrollment stores only an encrypted 512-dimensional L2-normalized embedding template with consent metadata.',
    ),
    (
      '2. Collection Purpose & Processing',
      'Data is used solely for campus attendance verification, deterministic eligibility tracking, leave & dispute workflows, authorized guardian notifications, and security audit logs. We never sell personal data, show third-party ads, or train public AI models on student records.',
    ),
    (
      '3. Security Controls',
      'Protected by HTTPS/TLS in transit, JWT access tokens, httpOnly refresh sessions, salted password hashing, tenant isolation, and strict role-based access control. Offline mobile queues are encrypted with platform secure storage.',
    ),
    (
      '4. Contact & Grievance Officer',
      'Sachin K · SmartFace AI Attendance System\nGadag, Karnataka, India - 582103\nEmail: kalinganavarsachin@gmail.com\nPhone: +91 98807 62623',
    ),
  ];

  static const _termsSections = [
    (
      '1. Scope & License',
      'SmartFace source code is released under the MIT License for self-hosted institutional deployment. These Terms govern access to this SmartFace campus portal and mobile application.',
    ),
    (
      '2. Institutional Data Ownership',
      'Your institution retains full ownership of student/faculty rosters, biometric templates, attendance logs, and audit records, and may export them in CSV, ICS, or JSON formats via authorized endpoints.',
    ),
    (
      '3. Acceptable Use & Consent',
      'Users must not probe endpoints without authorization, bypass rate limits, or use SmartFace for surveillance outside enrolled campus populations. Institutions must collect informed biometric consent and offer QR or manual alternatives.',
    ),
    (
      '4. Availability & Security Reporting',
      'Demo/evaluation environments are provided as-is without contractual uptime guarantees. Report suspected vulnerabilities privately to kalinganavarsachin@gmail.com.',
    ),
  ];

  static const _rightsSections = [
    (
      'Opt Out Anytime',
      'Biometric enrollment is strictly opt-in. Withdraw consent and delete your stored 512-D template anytime via account biometric settings (DELETE /auth/biometric).',
    ),
    (
      'Non-Biometric Alternatives',
      'Students who decline facial recognition can always mark attendance using rotating 20-second HMAC-SHA256 classroom QR codes or manual faculty roster recording.',
    ),
    (
      'Export & Corrections',
      'Export your attendance records and profile metadata (GET /auth/privacy/export) or submit correction disputes directly from Attendance History.',
    ),
    (
      'Account Deletion',
      'Submit an account deletion request via POST /auth/privacy/delete-request or email kalinganavarsachin@gmail.com.',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final maxH = MediaQuery.sizeOf(context).height * 0.86;
    final sections = switch (_tab) {
      LegalTab.privacy => _privacySections,
      LegalTab.terms => _termsSections,
      LegalTab.rights => _rightsSections,
    };

    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: maxH),
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.md,
            AppSpacing.sm,
            AppSpacing.md,
            AppSpacing.lg,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 36,
                  height: 4,
                  decoration: BoxDecoration(
                    color: p.hairlineStrong,
                    borderRadius: AppRadius.pillAll,
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              Row(
                children: [
                  Icon(LucideIcons.shieldCheck, size: 20, color: p.accent),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: Text(
                      'Privacy, Terms & Data Rights',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 2),
              Text(
                'SmartFace AI v1.0.0 · Updated Dec 2026',
                style: AppTypography.mono(color: p.textLow, size: 10.5),
              ),
              const SizedBox(height: AppSpacing.sm),
              Container(
                padding: const EdgeInsets.all(4),
                decoration: BoxDecoration(
                  color: p.surface,
                  borderRadius: AppRadius.pillAll,
                  border: Border.all(color: p.hairlineStrong, width: 0.9),
                ),
                child: Row(
                  children: [
                    for (final t in LegalTab.values)
                      Expanded(
                        child: Semantics(
                          button: true,
                          selected: t == _tab,
                          label: '${t.label} policy tab',
                          child: InkWell(
                            borderRadius: AppRadius.pillAll,
                            onTap: () {
                              HapticFeedback.selectionClick();
                              setState(() => _tab = t);
                            },
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: t == _tab
                                    ? p.accentSoft
                                    : Colors.transparent,
                                borderRadius: AppRadius.pillAll,
                              ),
                              child: Text(
                                t.label,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: t == _tab
                                      ? FontWeight.w700
                                      : FontWeight.w500,
                                  color: t == _tab ? p.accent : p.textMid,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Flexible(
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      for (final sec in sections) ...[
                        GlassSurface(
                          radius: AppRadius.md,
                          padding: const EdgeInsets.all(AppSpacing.sm),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                sec.$1,
                                style: Theme.of(context).textTheme.labelLarge
                                    ?.copyWith(color: p.textHi),
                              ),
                              const SizedBox(height: 5),
                              Text(
                                sec.$2,
                                style: Theme.of(context).textTheme.bodyMedium
                                    ?.copyWith(height: 1.5),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              FButton(
                onPress: () => Navigator.pop(context),
                child: const Text('Close'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
