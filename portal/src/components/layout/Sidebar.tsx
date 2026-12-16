'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  CalendarDays,
  ClipboardCheck,
  BarChart3,
  Bot,
  UserRound,
  ScanFace,
  QrCode,
  MonitorPlay,
  UsersRound,
  FileCheck2,
  ShieldAlert,
  Cpu,
  FileTerminal,
  FileSpreadsheet,
  Settings2,
  BellRing,
  UserRoundCheck,
  HeartHandshake,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Menu,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { getRoleRedirectPath } from '@/lib/auth';
import { Avatar } from '@/components/ui/Avatar';
import { WorkspaceSwitcher } from '@/components/auth/WorkspaceSwitcher';

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

const NAV: Record<string, NavItem[]> = {
  student: [
    { label: 'Dashboard', href: '/student', icon: LayoutDashboard },
    { label: 'Attendance', href: '/student/attendance', icon: ClipboardCheck },
    { label: 'Heatmap', href: '/student/attendance/heatmap', icon: CalendarDays },
    { label: 'Timetable', href: '/student/timetable', icon: CalendarDays },
    { label: 'Leave Requests', href: '/student/leave', icon: FileCheck2 },
    { label: 'Apply Leave', href: '/student/leave/apply', icon: ClipboardCheck },
    { label: 'Analytics', href: '/student/analytics', icon: BarChart3 },
    { label: 'Nexa AI Chat', href: '/student/ai-chat', icon: Bot },
    { label: 'Face Check-in', href: '/student/checkin', icon: ScanFace },
    { label: 'Notifications', href: '/student/notifications', icon: BellRing },
    { label: 'Profile', href: '/student/profile', icon: UserRound },
  ],
  teacher: [
    { label: 'Dashboard', href: '/teacher', icon: LayoutDashboard },
    { label: 'Sessions', href: '/teacher/sessions', icon: MonitorPlay },
    { label: 'New Session', href: '/teacher/sessions/create', icon: ClipboardCheck },
    { label: 'QR Projector', href: '/teacher/qr-projector', icon: QrCode },
    { label: 'Kiosk Mode', href: '/teacher/kiosk', icon: ScanFace },
    { label: 'Roster', href: '/teacher/roster', icon: UsersRound },
    { label: 'Leave Approvals', href: '/teacher/leave-approvals', icon: FileCheck2 },
    { label: 'Disputes', href: '/teacher/disputes', icon: ShieldAlert },
    { label: 'Analytics', href: '/teacher/analytics', icon: BarChart3 },
    { label: 'Timetable', href: '/teacher/timetable', icon: CalendarDays },
    { label: 'Notifications', href: '/teacher/notifications', icon: BellRing },
    { label: 'Reports', href: '/teacher/reports', icon: FileSpreadsheet },
    { label: 'Nexa AI Chat', href: '/teacher/ai-chat', icon: Bot },
    { label: 'Profile', href: '/teacher/profile', icon: UserRound },
  ],
  admin: [
    { label: 'Command Centre', href: '/admin', icon: LayoutDashboard },
    { label: 'User Management', href: '/admin/users', icon: UsersRound },
    { label: 'Students', href: '/admin/students', icon: UsersRound },
    { label: 'Faculty & Parents', href: '/admin/faculty', icon: UserRoundCheck },
    { label: 'Academics', href: '/admin/academics', icon: CalendarDays },
    { label: 'Attendance & Policy', href: '/admin/attendance', icon: ClipboardCheck },
    { label: 'Biometrics & AI', href: '/admin/biometrics', icon: ScanFace },
    { label: 'Devices', href: '/admin/devices', icon: Cpu },
    { label: 'Security Sentinel', href: '/admin/security', icon: ShieldAlert },
    { label: 'Analytics & Reports', href: '/admin/analytics', icon: BarChart3 },
    { label: 'Communications', href: '/admin/communications', icon: BellRing },
    { label: 'Governance & Audit', href: '/admin/governance', icon: FileTerminal },
    { label: 'Nexa AI Copilot', href: '/admin/ai-chat', icon: Bot },
  ],
  super_admin: [
    { label: 'Super Admin Console', href: '/admin/super-admin', icon: Settings2 },
    { label: 'Admin Sentinel', href: '/admin', icon: LayoutDashboard },
    { label: 'User Management', href: '/admin/users', icon: UsersRound },
    { label: 'Students', href: '/admin/students', icon: UsersRound },
    { label: 'Faculty & Parents', href: '/admin/faculty', icon: UserRoundCheck },
    { label: 'Security Sentinel', href: '/admin/security', icon: ShieldAlert },
    { label: 'Analytics & Reports', href: '/admin/analytics', icon: BarChart3 },
    { label: 'Governance & Audit', href: '/admin/governance', icon: FileTerminal },
    { label: 'Nexa AI Copilot', href: '/admin/ai-chat', icon: Bot },
  ],
  parent: [
    { label: 'Dashboard', href: '/parent', icon: LayoutDashboard },
    { label: 'Children', href: '/parent#children', icon: HeartHandshake },
    { label: 'Notifications', href: '/parent#notifications', icon: BellRing },
    { label: 'Absence Notice', href: '/parent#leave', icon: FileCheck2 },
  ],
};

const ROLE_LABEL: Record<string, string> = {
  student: 'Student Portal',
  teacher: 'Teacher Portal',
  admin: 'Admin Sentinel',
  parent: 'Parent Portal',
  super_admin: 'Super Admin Console',
};

interface SidebarProps {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function Sidebar({ collapsed: controlledCollapsed, onToggleCollapse }: SidebarProps = {}) {
  const pathname = usePathname();
  const { user, role, logout } = useAuth();
  const [internalCollapsed, setInternalCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const collapsed = controlledCollapsed !== undefined ? controlledCollapsed : internalCollapsed;
  const toggleCollapse = onToggleCollapse || (() => setInternalCollapsed((c) => !c));

  const items = (role && NAV[role]) || NAV.student;
  const homePath = getRoleRedirectPath(role);

  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileOpen]);

  const activeHref = useMemo(() => {
    const matches = items
      .filter((item) => !item.href.includes('#'))
      .filter((item) => pathname === item.href || pathname.startsWith(item.href + '/'));
    if (matches.length === 0) return '';
    return matches.sort((a, b) => b.href.length - a.href.length)[0].href;
  }, [items, pathname]);

  const isActive = (href: string) => {
    if (href.includes('#')) return false;
    return href === activeHref;
  };

  const renderContent = (isMobileDrawer: boolean) => {
    const isCollapsed = isMobileDrawer ? false : collapsed;
    return (
      <div className="flex h-full flex-col">
        {/* Brand */}
        <div className={`flex h-16 items-center gap-3 border-b border-white/5 ${isCollapsed ? 'justify-center px-2' : 'px-4'}`}>
          <Link href={homePath} onClick={() => setMobileOpen(false)} className="flex items-center gap-3 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-accent text-[#050507] shadow-[0_1px_2px_rgba(0,0,0,0.2)]">
              <ScanFace className="h-4 w-4" strokeWidth={2.4} />
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <p className="font-display text-sm font-bold text-white truncate">SmartFace</p>
                <p className="text-[9px] font-mono uppercase tracking-[0.16em] text-accent truncate">
                  {ROLE_LABEL[role ?? 'student']}
                </p>
              </div>
            )}
          </Link>
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="ml-auto grid h-8 w-8 shrink-0 place-items-center rounded-[6px] border border-white/10 bg-white/[0.04] text-gray-400 hover:bg-white/10 hover:text-white"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapse}
              className={`${isCollapsed ? 'hidden' : 'ml-auto'} hidden rounded-[6px] p-1 text-faint hover:bg-white/5 hover:text-white lg:block`}
              aria-label="Collapse sidebar"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          )}
        </div>

        {!isMobileDrawer && isCollapsed && (
          <div className="hidden lg:flex justify-center pt-2">
            <button
              type="button"
              onClick={toggleCollapse}
              className="rounded-[6px] p-1.5 text-faint hover:bg-white/5 hover:text-white"
              aria-label="Expand sidebar"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Nav */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Role navigation">
          {items.map((item) => {
            const active = isActive(item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`group flex items-center gap-3 rounded-[6px] px-3 py-2 text-xs font-semibold transition-all ${active
                  ? 'bg-white/[0.08] text-white shadow-[0_1px_2px_rgba(0,0,0,0.18)] border border-white/10'
                  : 'text-mid hover:bg-white/[0.04] hover:text-white border border-transparent'
                  } ${isCollapsed ? 'justify-center px-0' : ''}`}
                title={item.label}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-accent' : 'text-faint group-hover:text-mid'}`} />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* User & Workspace Switcher */}
        <div className="border-t border-white/5 p-3 space-y-2">
          <WorkspaceSwitcher variant="sidebar" collapsed={isCollapsed} />
          <div className={`flex rounded-[8px] bg-white/[0.03] border border-white/[0.07] ${isCollapsed ? 'flex-col items-center gap-2 p-2' : 'items-center gap-3 p-3'}`}>
            <Avatar src={user?.avatar} name={user?.name ?? 'User'} size="sm" />
            {!isCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-hi">{user?.name}</p>
                <p className="truncate text-[10px] text-faint capitalize">{user?.role?.replace('_', ' ')}</p>
              </div>
            )}
            <button
              type="button"
              onClick={logout}
              className="rounded-[6px] p-1.5 text-faint transition-colors hover:bg-red-500/10 hover:text-red-400 shrink-0"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden border-r border-white/[0.08] bg-[#050507]/95 backdrop-blur-xl transition-all duration-300 lg:block ${collapsed ? 'w-[72px]' : 'w-60'
          }`}
      >
        {renderContent(false)}
      </aside>

      {/* Mobile top bar */}
      <div className="sticky top-0 z-40 flex h-14 items-center justify-between gap-3 border-b border-white/[0.08] bg-[#050507]/90 px-3.5 backdrop-blur-xl lg:hidden">
        <Link href={homePath} className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-[#050507] shadow-lg shadow-accent/25">
            <ScanFace className="h-4 w-4" strokeWidth={2.4} />
          </div>
          <div className="min-w-0">
            <span className="font-display text-sm font-bold text-white block leading-tight truncate">SmartFace</span>
            <span className="text-[9px] font-mono uppercase tracking-[0.14em] text-accent block leading-tight truncate">
              {ROLE_LABEL[role ?? 'student']}
            </span>
          </div>
        </Link>
        <div className="flex items-center gap-2 shrink-0">
          <Avatar src={user?.avatar} name={user?.name ?? 'User'} size="sm" />
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-[6px] border border-white/10 bg-white/5 text-gray-200 hover:bg-white/10 transition-colors"
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
          >
            <Menu className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Role Navigation">
          <div className="absolute inset-0 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-white/[0.08] bg-[#050507] shadow-2xl animate-in slide-in-from-left duration-200">
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
