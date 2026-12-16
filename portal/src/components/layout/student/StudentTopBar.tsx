'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Menu,
  Search,
  BellRing,
  ScanFace,
  ChevronRight,
  UserRound,
  ShieldCheck,
  SlidersHorizontal,
  IdCard,
  LogOut,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { WorkspaceSwitcher } from '@/components/auth/WorkspaceSwitcher';
import { resolveStudentRouteMeta } from './studentNavConfig';

interface StudentTopBarProps {
  onOpenMobileDrawer: () => void;
  onOpenSearch: () => void;
  unreadNotifications?: number;
  termLabel?: string | null;
  liveConnected?: boolean;
}

export function StudentTopBar({
  onOpenMobileDrawer,
  onOpenSearch,
  unreadNotifications = 0,
  termLabel,
  liveConnected = false,
}: StudentTopBarProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const meta = resolveStudentRouteMeta(pathname);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  return (
    <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-3 border-b border-white/[0.07] bg-[#050507]/85 backdrop-blur-xl px-3.5 sm:px-6 lg:px-8">
      {/* Left: Mobile Drawer Trigger + Breadcrumbs */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileDrawer}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-white/[0.08] bg-white/[0.03] text-mid hover:bg-white/[0.08] hover:text-hi lg:hidden"
          aria-label="Open navigation menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono text-faint">
            <span className="text-[10px] uppercase tracking-wider text-accent">{meta.groupLabel}</span>
            <ChevronRight className="h-3 w-3 shrink-0 text-white/20" />
            {meta.breadcrumbs.map((crumb, i) => (
              <React.Fragment key={crumb.label}>
                {i > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-white/20" />}
                {crumb.href ? (
                  <Link href={crumb.href} className="hover:text-hi transition-colors truncate">
                    {crumb.label}
                  </Link>
                ) : (
                  <span className="text-mid font-semibold truncate">{crumb.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
          <p className="sm:hidden font-display text-sm font-semibold text-hi truncate">{meta.item.label}</p>
        </div>
      </div>

      {/* Right: Search, Term Pill, Live Indicator, Notifications, Quick Check-in, Profile Menu */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenSearch}
          className="inline-flex h-8 sm:h-9 items-center gap-2 rounded-[6px] border border-white/[0.08] bg-white/[0.03] px-3 text-xs text-mid hover:border-white/20 hover:text-hi transition-colors"
          aria-label="Global search (Ctrl+K)"
        >
          <Search className="h-3.5 w-3.5 text-accent" />
          <span className="hidden md:inline">Search workspace…</span>
          <kbd className="hidden md:inline-flex items-center rounded border border-white/10 bg-black/40 px-1.5 py-0.5 font-mono text-[9.5px] text-faint">
            Ctrl K
          </kbd>
        </button>

        {termLabel && (
          <div className="hidden xl:flex items-center gap-1.5 rounded-[6px] border border-white/[0.07] bg-white/[0.025] px-3 h-8 font-mono text-[10.5px] text-mid">
            <span className={`h-1.5 w-1.5 rounded-full ${liveConnected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className="truncate max-w-[180px]">{termLabel}</span>
          </div>
        )}

        <span
          className="hidden sm:inline-flex items-center gap-1 rounded-[6px] border border-white/[0.06] bg-white/[0.02] px-2.5 h-8 font-mono text-[10px] text-faint"
          title={liveConnected ? 'Real-time updates connected' : 'Real-time socket reconnecting'}
        >
          {liveConnected ? <Wifi className="h-3 w-3 text-emerald-400" /> : <WifiOff className="h-3 w-3 text-faint" />}
          <span className="hidden xl:inline">{liveConnected ? 'Live' : 'Sync'}</span>
        </span>

        <Link
          href="/student/notifications"
          className="relative inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-[6px] border border-white/[0.08] bg-white/[0.03] text-mid hover:border-white/20 hover:text-hi transition-colors"
          aria-label={`Notifications${unreadNotifications > 0 ? `, ${unreadNotifications} unread` : ''}`}
          title="Notifications"
        >
          <BellRing className="h-4 w-4" />
          {unreadNotifications > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 font-mono text-[9px] font-bold text-[#050507]">
              {unreadNotifications > 9 ? '9+' : unreadNotifications}
            </span>
          )}
        </Link>

        <WorkspaceSwitcher variant="compact" />

        <Link
          href="/student/checkin"
          className="hidden sm:inline-flex btn-pill-accent min-h-0 h-8 px-3.5 text-xs font-semibold items-center gap-1.5"
        >
          <ScanFace className="h-3.5 w-3.5" />
          <span>Check-in</span>
        </Link>

        {/* Profile Dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="flex items-center gap-2 rounded-[6px] border border-white/[0.08] bg-white/[0.03] p-1 pr-2 hover:border-white/20 transition-colors"
          >
            <Avatar src={user?.avatar} name={user?.name ?? 'Student'} size="sm" />
            <span className="hidden md:inline max-w-[100px] truncate text-xs font-semibold text-hi">
              {(user?.name || 'Student').split(' ')[0]}
            </span>
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-56 rounded-[8px] border border-white/[0.1] bg-[#101016] p-1.5 shadow-2xl shadow-black/80 backdrop-blur-xl animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="border-b border-white/[0.06] px-3 py-2 mb-1">
                <p className="truncate text-xs font-semibold text-hi">{user?.name || 'Student'}</p>
                <p className="truncate font-mono text-[10px] text-faint">{user?.email}</p>
              </div>
              <Link
                href="/student/profile"
                role="menuitem"
                className="flex items-center gap-2.5 rounded-[6px] px-3 py-2 text-xs text-mid hover:bg-white/[0.05] hover:text-hi"
              >
                <UserRound className="h-3.5 w-3.5 text-accent" /> Profile
              </Link>
              <Link
                href="/student/digital-id"
                role="menuitem"
                className="flex items-center gap-2.5 rounded-[6px] px-3 py-2 text-xs text-mid hover:bg-white/[0.05] hover:text-hi"
              >
                <IdCard className="h-3.5 w-3.5 text-accent" /> Digital Student ID
              </Link>
              <Link
                href="/student/security"
                role="menuitem"
                className="flex items-center gap-2.5 rounded-[6px] px-3 py-2 text-xs text-mid hover:bg-white/[0.05] hover:text-hi"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-accent" /> Security &amp; Devices
              </Link>
              <Link
                href="/student/preferences"
                role="menuitem"
                className="flex items-center gap-2.5 rounded-[6px] px-3 py-2 text-xs text-mid hover:bg-white/[0.05] hover:text-hi"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-accent" /> Preferences
              </Link>
              <div className="my-1 border-t border-white/[0.06]" />
              <button
                type="button"
                role="menuitem"
                onClick={logout}
                className="flex w-full items-center gap-2.5 rounded-[6px] px-3 py-2 text-xs text-red-400 hover:bg-red-500/10"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
