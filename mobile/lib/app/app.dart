import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_router.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';

/// Root SmartFace AI application binding Material 3 + Forui FTheme + auth-guarded GoRouter.
class SmartFaceApp extends StatefulWidget {
  const SmartFaceApp({super.key});

  @override
  State<SmartFaceApp> createState() => _SmartFaceAppState();
}

class _SmartFaceAppState extends State<SmartFaceApp> {
  GoRouter? _router;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _router ??= createAppRouter(context.read<SessionController>());
  }

  @override
  void dispose() {
    _router?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final themeCtrl = context.watch<ThemeController>();
    final fTheme = themeCtrl.isDark ? AppTheme.foruiDark : AppTheme.foruiLight;

    return MaterialApp.router(
      title: 'SmartFace AI',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: themeCtrl.mode,
      routerConfig: _router!,
      builder: (context, child) => FTheme(
        data: fTheme,
        child: FToaster(child: child ?? const SizedBox.shrink()),
      ),
    );
  }
}
