import 'package:flutter/material.dart';
import 'package:forui/forui.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_router.dart';
import 'package:smartface_attendance/app/theme/theme_controller.dart';
import 'package:smartface_attendance/design_system/design_system.dart';

/// Root SmartFace AI application widget binding Material 3 + Forui FTheme + GoRouter.
class SmartFaceApp extends StatelessWidget {
  const SmartFaceApp({super.key});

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
      routerConfig: appRouter,
      builder: (context, child) => FTheme(
        data: fTheme,
        child: FToaster(child: child ?? const SizedBox.shrink()),
      ),
    );
  }
}
