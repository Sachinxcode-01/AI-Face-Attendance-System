'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ScanFace, LogOut } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { WorkspaceSwitcher } from '@/components/auth/WorkspaceSwitcher';

interface NavbarProps {
  currentRole?: 'student' | 'teacher' | 'admin' | 'parent' | 'super_admin';
}

export function Navbar({ currentRole = 'student' }: NavbarProps) {
  const pathname = usePathname();
  const { user, role, logout } = useAuth();
  const profile = {
    name: user?.name || 'SmartFace User',
    role: role || currentRole,
    avatar: user?.avatar,
  };

  const activeRole = (role || currentRole).toLowerCase();
  const canSwitchRoles = activeRole === 'admin' || activeRole === 'super_admin';

  const roleNavItems = canSwitchRoles
    ? [
        { label: 'Student', href: '/student', active: pathname.startsWith('/student') },
        { label: 'Teacher', href: '/teacher', active: pathname.startsWith('/teacher') },
        { label: 'Admin Sentinel', href: '/admin', active: pathname.startsWith('/admin') && !pathname.startsWith('/admin/super-admin') },
        { label: 'Super Admin', href: '/admin/super-admin', active: pathname.startsWith('/admin/super-admin') },
        { label: 'Parent', href: '/parent', active: pathname.startsWith('/parent') },
      ]
    : [
        {
          label: `${activeRole.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())} Portal`,
          href: activeRole === 'super_admin' ? '/admin/super-admin' : `/${activeRole}`,
          active: true,
        },
      ];

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[rgba(255,255,255,0.08)] bg-[#050507]/85 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-3.5 sm:px-6 lg:px-8">

        {/* Brand Logo */}
        <div className="flex items-center gap-4 lg:gap-6 min-w-0">
          <Link href={roleNavItems[0]?.href || '/'} className="group flex items-center gap-2.5 shrink-0">
            <div className="relative flex h-8 w-8 items-center justify-center rounded-[8px] bg-accent text-[#050507] shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-200 group-hover:scale-105">
              <ScanFace className="h-4 w-4" strokeWidth={2.4} />
              <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500"></span>
              </span>
            </div>
            <div>
              <span className="font-display text-base font-semibold tracking-tight text-white">SmartFace</span>
              <span className="block text-[9px] font-mono uppercase tracking-[0.2em] text-accent">Portal Suite</span>
            </div>
          </Link>

          {/* Role Navigation Pills */}
          <nav className="hidden md:flex items-center gap-1 rounded-[8px] bg-white/[0.03] p-1 border border-white/[0.08]" aria-label="Portal Navigation">
            {roleNavItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`whitespace-nowrap px-3.5 py-1.5 text-xs font-semibold rounded-[6px] transition-all ${item.active
                    ? 'bg-white text-[#050507] font-bold shadow-sm'
                    : 'text-mid hover:text-white hover:bg-white/5'
                  }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Right Status & User Profile */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">

          {/* Live Telemetry Pill */}
          <div className="hidden sm:flex items-center gap-2 chip-bytune h-7 text-xs text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="font-mono text-[10.5px]">ArcFace 512d Online</span>
          </div>

          <WorkspaceSwitcher variant="compact" />

          {/* User Profile Pill */}
          <div className="flex items-center gap-2 rounded-[8px] border border-white/10 bg-white/[0.03] pl-2 pr-2.5 sm:pr-3 py-1">
            <Avatar src={profile.avatar} name={profile.name} size="sm" />
            <div className="hidden lg:block text-left text-xs leading-none max-w-[140px]">
              <p className="font-semibold text-white truncate">{profile.name}</p>
              <p className="text-[10px] text-faint capitalize truncate">{profile.role.replace('_', ' ')}</p>
            </div>
            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              aria-label="Sign Out"
              className="ml-0.5 text-faint hover:text-red-400 transition-colors p-1 rounded-[6px]"
            >
              <LogOut className="h-4 w-4" />
          </button>
        </div>

      </div>

    </div>

      {/* Mobile Role Switcher Bar (only when multiple role routes are accessible) */}
      {canSwitchRoles && (
        <nav className="flex md:hidden border-t border-white/5 bg-[#050507] px-3.5 py-2 overflow-x-auto no-scrollbar gap-2" aria-label="Mobile Role Navigation">
          {roleNavItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`whitespace-nowrap shrink-0 px-3 py-1 text-xs font-medium rounded-[6px] ${item.active ? 'bg-white text-[#050507] font-bold' : 'text-mid bg-white/5'
                }`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header >
  );
}
