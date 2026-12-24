import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:forui/forui.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:provider/provider.dart';
import 'package:smartface_attendance/app/router/app_routes.dart';
import 'package:smartface_attendance/core/constants/user_role.dart';
import 'package:smartface_attendance/design_system/design_system.dart';
import 'package:smartface_attendance/features/auth/controllers/session_controller.dart';

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  UserRole _selectedRole = UserRole.student;
  bool _obscure = true;

  static const _selfRegisterRoles = [
    UserRole.student,
    UserRole.teacher,
    UserRole.parent,
  ];

  @override
  void dispose() {
    _nameCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    HapticFeedback.lightImpact();
    final session = context.read<SessionController>();
    final ok = await session.register(
      fullName: _nameCtrl.text,
      email: _emailCtrl.text,
      password: _passwordCtrl.text,
      role: _selectedRole,
    );
    if (!mounted) return;
    if (ok) {
      context.go(
        session.status == SessionStatus.workspaceSelection
            ? AppRoutes.selectWorkspace
            : AppRoutes.home,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPalette.of(context);
    final session = context.watch<SessionController>();

    return Scaffold(
      backgroundColor: p.bg0,
      appBar: AppBar(
        leading: IconButton(
          tooltip: 'Back to Sign In',
          icon: const Icon(LucideIcons.arrowLeft),
          onPressed: () {
            session.clearError();
            context.go(AppRoutes.login);
          },
        ),
        title: const Text('Create Account'),
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(AppSpacing.md),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: GlassSurface(
                elevated: true,
                padding: const EdgeInsets.all(AppSpacing.lg),
                child: AutofillGroup(
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (session.error != null) ...[
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.sm),
                            decoration: BoxDecoration(
                              color: p.danger.withValues(alpha: 0.14),
                              borderRadius: AppRadius.smAll,
                              border: Border.all(
                                color: p.danger.withValues(alpha: 0.45),
                              ),
                            ),
                            child: Text(
                              session.error!,
                              style: TextStyle(fontSize: 12.5, color: p.textHi),
                            ),
                          ),
                          const SizedBox(height: AppSpacing.md),
                        ],
                        Text(
                          'Account Role',
                          style: Theme.of(context).textTheme.labelMedium,
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Row(
                          children: [
                            for (final role in _selfRegisterRoles) ...[
                              Expanded(
                                child: InkWell(
                                  borderRadius: AppRadius.smAll,
                                  onTap: () =>
                                      setState(() => _selectedRole = role),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 10,
                                    ),
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      color: _selectedRole == role
                                          ? p.accentSoft
                                          : p.panel,
                                      borderRadius: AppRadius.smAll,
                                      border: Border.all(
                                        color: _selectedRole == role
                                            ? p.accent
                                            : p.hairline,
                                      ),
                                    ),
                                    child: Text(
                                      role.label,
                                      style: TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w600,
                                        color: _selectedRole == role
                                            ? p.accent
                                            : p.textMid,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              if (role != _selfRegisterRoles.last)
                                const SizedBox(width: AppSpacing.xs),
                            ],
                          ],
                        ),
                        const SizedBox(height: AppSpacing.md),
                        TextFormField(
                          controller: _nameCtrl,
                          autofillHints: const [AutofillHints.name],
                          style: TextStyle(color: p.textHi),
                          decoration: _dec(p, 'Full Name', LucideIcons.user),
                          validator: (v) => (v?.trim().length ?? 0) < 2
                              ? 'Enter your full name'
                              : null,
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        TextFormField(
                          controller: _emailCtrl,
                          keyboardType: TextInputType.emailAddress,
                          autofillHints: const [AutofillHints.email],
                          style: TextStyle(color: p.textHi),
                          decoration: _dec(p, 'Email', LucideIcons.mail),
                          validator: (v) =>
                              !(v?.contains('@') ?? false)
                              ? 'Enter a valid email'
                              : null,
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        TextFormField(
                          controller: _passwordCtrl,
                          obscureText: _obscure,
                          autofillHints: const [AutofillHints.newPassword],
                          style: TextStyle(color: p.textHi),
                          decoration: _dec(
                            p,
                            'Password (min 8 chars)',
                            LucideIcons.lock,
                            suffix: IconButton(
                              tooltip: _obscure ? 'Show' : 'Hide',
                              icon: Icon(
                                _obscure ? LucideIcons.eye : LucideIcons.eyeOff,
                                size: 18,
                                color: p.textLow,
                              ),
                              onPressed: () =>
                                  setState(() => _obscure = !_obscure),
                            ),
                          ),
                          validator: (v) => (v?.length ?? 0) < 8
                              ? 'Use at least 8 characters'
                              : null,
                        ),
                        const SizedBox(height: AppSpacing.lg),
                        FButton(
                          onPress: session.isBusy ? null : _submit,
                          child: session.isBusy
                              ? const SizedBox(
                                  width: 18,
                                  height: 18,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Text('Create Account'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  InputDecoration _dec(
    AppPalette p,
    String label,
    IconData icon, {
    Widget? suffix,
  }) => InputDecoration(
    labelText: label,
    labelStyle: TextStyle(color: p.textLow, fontSize: 13),
    prefixIcon: Icon(icon, size: 18, color: p.textLow),
    suffixIcon: suffix,
    filled: true,
    fillColor: p.panel,
    enabledBorder: OutlineInputBorder(
      borderRadius: AppRadius.smAll,
      borderSide: BorderSide(color: p.hairlineStrong),
    ),
    focusedBorder: OutlineInputBorder(
      borderRadius: AppRadius.smAll,
      borderSide: BorderSide(color: p.accent, width: 1.4),
    ),
    errorBorder: OutlineInputBorder(
      borderRadius: AppRadius.smAll,
      borderSide: BorderSide(color: p.danger),
    ),
  );
}
