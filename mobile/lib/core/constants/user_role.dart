import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

/// Canonical RBAC roles aligned with backend/api/src/shared/security/rbac.js.
enum UserRole {
  superAdmin,
  admin,
  principal,
  management,
  hod,
  teacher,
  parent,
  staff,
  student,
}

/// Top-level workspace shells mirroring portal/src/app/.
enum RoleWorkspace { student, teacher, admin, parent, management }

extension UserRoleX on UserRole {
  String get apiValue => switch (this) {
    UserRole.superAdmin => 'super_admin',
    UserRole.admin => 'admin',
    UserRole.principal => 'principal',
    UserRole.management => 'management',
    UserRole.hod => 'hod',
    UserRole.teacher => 'teacher',
    UserRole.parent => 'parent',
    UserRole.staff => 'staff',
    UserRole.student => 'student',
  };

  /// Hierarchy weight matching ROLE_HIERARCHY in backend rbac.js.
  int get hierarchy => switch (this) {
    UserRole.superAdmin => 100,
    UserRole.admin => 80,
    UserRole.principal => 70,
    UserRole.management => 60,
    UserRole.hod => 50,
    UserRole.teacher => 30,
    UserRole.parent => 20,
    UserRole.staff => 15,
    UserRole.student => 10,
  };

  String get label => switch (this) {
    UserRole.superAdmin => 'Super Admin',
    UserRole.admin => 'Admin',
    UserRole.principal => 'Principal',
    UserRole.management => 'Management',
    UserRole.hod => 'HOD',
    UserRole.teacher => 'Teacher',
    UserRole.parent => 'Parent',
    UserRole.staff => 'Staff',
    UserRole.student => 'Student',
  };

  RoleWorkspace get workspace => switch (this) {
    UserRole.superAdmin || UserRole.admin => RoleWorkspace.admin,
    UserRole.principal ||
    UserRole.management ||
    UserRole.hod => RoleWorkspace.management,
    UserRole.teacher => RoleWorkspace.teacher,
    UserRole.parent => RoleWorkspace.parent,
    UserRole.staff || UserRole.student => RoleWorkspace.student,
  };

  bool isAtLeast(UserRole minimum) => hierarchy >= minimum.hierarchy;

  static UserRole fromApi(String? raw) => switch (raw?.trim().toLowerCase()) {
    'super_admin' => UserRole.superAdmin,
    'admin' => UserRole.admin,
    'principal' => UserRole.principal,
    'management' => UserRole.management,
    'hod' => UserRole.hod,
    'teacher' || 'faculty' || 'lecturer' => UserRole.teacher,
    'parent' || 'guardian' => UserRole.parent,
    'staff' => UserRole.staff,
    _ => UserRole.student,
  };
}

extension RoleWorkspaceX on RoleWorkspace {
  String get label => switch (this) {
    RoleWorkspace.student => 'Student',
    RoleWorkspace.teacher => 'Teacher',
    RoleWorkspace.admin => 'Admin',
    RoleWorkspace.parent => 'Parent',
    RoleWorkspace.management => 'Management',
  };

  String get shortTag => switch (this) {
    RoleWorkspace.student => 'STUDENT PORTAL',
    RoleWorkspace.teacher => 'FACULTY CONSOLE',
    RoleWorkspace.admin => 'ADMIN COMMAND',
    RoleWorkspace.parent => 'GUARDIAN VIEW',
    RoleWorkspace.management => 'EXEC SUITE',
  };

  String get routePath => '/$name';

  IconData get icon => switch (this) {
    RoleWorkspace.student => LucideIcons.graduationCap,
    RoleWorkspace.teacher => LucideIcons.presentation,
    RoleWorkspace.admin => LucideIcons.shieldCheck,
    RoleWorkspace.parent => LucideIcons.users,
    RoleWorkspace.management => LucideIcons.building2,
  };

  Color get accent => switch (this) {
    RoleWorkspace.student => const Color(0xFF8F8BFF),
    RoleWorkspace.teacher => const Color(0xFF6FD8FF),
    RoleWorkspace.admin => const Color(0xFFF3C64F),
    RoleWorkspace.parent => const Color(0xFF1ED760),
    RoleWorkspace.management => const Color(0xFFA78BFA),
  };
}
