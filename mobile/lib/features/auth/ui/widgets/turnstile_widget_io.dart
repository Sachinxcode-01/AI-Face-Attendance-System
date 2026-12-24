import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:smartface_attendance/app/config/app_env.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:webview_flutter/webview_flutter.dart';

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

/// Real Cloudflare Turnstile widget rendered inside an isolated WebView using
/// `baseUrl` matching an approved hostname in backend `TURNSTILE_HOSTNAMES`.
/// Secret stays exclusively server-side; only the public sitekey runs here.
class TurnstileWidget extends StatefulWidget {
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
  State<TurnstileWidget> createState() => _TurnstileWidgetState();
}

class _TurnstileWidgetState extends State<TurnstileWidget> {
  WebViewController? _webView;
  bool _loading = true;
  bool _hasError = false;
  bool _verified = false;
  int _lastResetTick = 0;

  @override
  void initState() {
    super.initState();
    widget.controller?.addListener(_onResetRequested);
    _lastResetTick = widget.controller?.resetTick ?? 0;
    _initWebView();
  }

  @override
  void didUpdateWidget(covariant TurnstileWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?.removeListener(_onResetRequested);
      widget.controller?.addListener(_onResetRequested);
      _lastResetTick = widget.controller?.resetTick ?? 0;
    }
    if (oldWidget.sitekey != widget.sitekey ||
        oldWidget.action != widget.action) {
      _verified = false;
      _hasError = false;
      _initWebView();
    }
  }

  @override
  void dispose() {
    widget.controller?.removeListener(_onResetRequested);
    super.dispose();
  }

  void _onResetRequested() {
    final next = widget.controller?.resetTick ?? 0;
    if (next == _lastResetTick) return;
    _lastResetTick = next;
    widget.onToken('');
    if (mounted) {
      setState(() {
        _verified = false;
        _hasError = false;
      });
    }
    _webView?.runJavaScript(
      'if (window.turnstile && window.__sfWidgetId !== null) { window.turnstile.reset(window.__sfWidgetId); }',
    );
  }

  void _initWebView() {
    if (widget.sitekey.trim().isEmpty) return;

    final baseUrl = (widget.baseUrl?.trim().isNotEmpty ?? false)
        ? widget.baseUrl!.trim()
        : AppEnv.turnstileBaseUrl;

    final safeSitekey = jsonEncode(widget.sitekey.trim());
    final safeAction = jsonEncode(widget.action.trim());
    const theme = 'dark';

    final html = '''
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0">
  <style>
    html, body {
      margin: 0;
      padding: 0;
      background: transparent;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 70px;
      overflow: hidden;
    }
  </style>
  <script>
    window.__sfWidgetId = null;
    function postMsg(type, value) {
      if (window.SmartFaceTurnstile && window.SmartFaceTurnstile.postMessage) {
        window.SmartFaceTurnstile.postMessage(JSON.stringify({ type: type, value: value || '' }));
      }
    }
    window.__sfTurnstileLoad = function() {
      try {
        window.__sfWidgetId = window.turnstile.render('#cf-mount', {
          sitekey: $safeSitekey,
          action: $safeAction,
          theme: '$theme',
          size: 'flexible',
          callback: function(token) { postMsg('token', token); },
          'expired-callback': function() { postMsg('expired', ''); },
          'error-callback': function() { postMsg('error', 'challenge_error'); }
        });
        postMsg('ready', '');
      } catch (e) {
        postMsg('error', 'render_failed');
      }
    };
  </script>
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js?onload=__sfTurnstileLoad&render=explicit" async defer onerror="postMsg('error','script_load_failed')"></script>
</head>
<body>
  <div id="cf-mount" style="width:100%;"></div>
</body>
</html>
''';

    final ctrl = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setBackgroundColor(Colors.transparent)
      ..addJavaScriptChannel(
        'SmartFaceTurnstile',
        onMessageReceived: (message) {
          if (!mounted) return;
          try {
            final data = jsonDecode(message.message) as Map<String, dynamic>;
            final type = data['type']?.toString() ?? '';
            final value = data['value']?.toString() ?? '';
            switch (type) {
              case 'ready':
                setState(() {
                  _loading = false;
                  _hasError = false;
                });
              case 'token':
                setState(() {
                  _loading = false;
                  _hasError = false;
                  _verified = value.isNotEmpty;
                });
                widget.onToken(value);
              case 'expired':
                setState(() => _verified = false);
                widget.onToken('');
              case 'error':
                setState(() {
                  _loading = false;
                  _hasError = true;
                  _verified = false;
                });
                widget.onToken('');
                widget.onError?.call();
            }
          } catch (_) {
            // Ignore malformed channel messages.
          }
        },
      )
      ..setNavigationDelegate(
        NavigationDelegate(
          onNavigationRequest: (req) {
            final uri = Uri.tryParse(req.url);
            if (uri == null) return NavigationDecision.prevent;
            // Only allow Cloudflare Turnstile & configured embed origin inside the widget WebView.
            final host = uri.host.toLowerCase();
            if (req.url == 'about:blank' ||
                host.endsWith('cloudflare.com') ||
                baseUrl.contains(host)) {
              return NavigationDecision.navigate;
            }
            return NavigationDecision.prevent;
          },
          onWebResourceError: (_) {
            if (!mounted) return;
            setState(() {
              _loading = false;
              _hasError = true;
            });
            widget.onToken('');
            widget.onError?.call();
          },
        ),
      )
      ..loadHtmlString(html, baseUrl: baseUrl);

    _webView = ctrl;
  }

  void _retry() {
    setState(() {
      _loading = true;
      _hasError = false;
      _verified = false;
    });
    widget.onToken('');
    _initWebView();
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    if (widget.sitekey.trim().isEmpty) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          height: 74,
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: p.bg1,
            borderRadius: AppRadius.smAll,
            border: Border.all(
              color: _hasError
                  ? p.danger.withValues(alpha: 0.5)
                  : _verified
                  ? p.success.withValues(alpha: 0.45)
                  : p.hairlineStrong,
            ),
          ),
          child: Stack(
            alignment: Alignment.center,
            children: [
              if (_webView != null && !_hasError)
                WebViewWidget(controller: _webView!),
              if (_loading && !_hasError)
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: p.accent,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      'Loading security check…',
                      style: TextStyle(fontSize: 12, color: p.textMid),
                    ),
                  ],
                ),
              if (_hasError)
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                  child: Row(
                    children: [
                      Icon(LucideIcons.shieldAlert, size: 16, color: p.danger),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Verification unavailable. Check connection.',
                          style: TextStyle(fontSize: 11.5, color: p.textHi),
                        ),
                      ),
                      TextButton(
                        onPressed: _retry,
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}
