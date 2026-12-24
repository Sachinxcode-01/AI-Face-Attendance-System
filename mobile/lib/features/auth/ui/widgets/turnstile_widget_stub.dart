import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/design_system/design_system.dart';

/// Controller allowing parent forms to reset Turnstile after a failed submit
/// (preventing single-use token replay rejections).
class TurnstileController extends ChangeNotifier {
  int _resetTick = 0;
  int get resetTick => _resetTick;

  void reset() {
    _resetTick++;
    notifyListeners();
  }
}

/// Non-IO (web/test) fallback widget. Never fabricates a passing verification token.
class TurnstileWidget extends StatelessWidget {
  const TurnstileWidget({
    super.key,
    required this.sitekey,
    required this.action,
    required this.onToken,
    this.onError,
    this.controller,
    this.baseUrl,
  });

  final String sitekey;
  final String action;
  final ValueChanged<String> onToken;
  final VoidCallback? onError;
  final TurnstileController? controller;
  final String? baseUrl;

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: p.bg1,
        borderRadius: AppRadius.smAll,
        border: Border.all(color: p.hairlineStrong),
      ),
      child: Row(
        children: [
          Icon(LucideIcons.shieldCheck, size: 16, color: p.accent2),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              sitekey.isEmpty
                  ? 'Turnstile verification disabled in this build.'
                  : 'Use the web portal or mobile app to complete Turnstile verification.',
              style: TextStyle(fontSize: 11.5, color: p.textMid),
            ),
          ),
        ],
      ),
    );
  }
}
