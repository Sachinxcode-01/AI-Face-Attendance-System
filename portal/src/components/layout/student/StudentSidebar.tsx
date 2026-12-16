'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ScanFace,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  LogOut,
  Building2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { WorkspaceSwitcher } from '@/components/auth/WorkspaceSwitcher';
import { STUDENT_NAV_GROUPS } from './studentNavConfig';

interface StudentSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  badges?: {
    unread_notifications?: number;
    pending_leaves?: number;
    pending_disputes?: number;
  };
  institutionName?: string | null;
}

export function StudentSidebar({
  collapsed,
  onToggleCollapse,
  badges = {},
  institutionName,
}: StudentSidebarProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    overview: true,
    attendance: true,
    academics: true,
    services: true,
    communication: true,
    intelligence: true,
    account: true,
  });

  useEffect(() => {
    try {
      const saved = localStorage.getItem('sf_student_nav_groups');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') setOpenGroups((prev) => ({ ...prev, ...parsed }));
      }
    } catch { }
  }, []);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem('sf_student_nav_groups', JSON.stringify(next));
      } catch { }
      return next;
    });
  };

  const isRouteActive = (href: string) => {
    if (href === '/student') return pathname === '/student';
    if (href === '/student/attendance') return pathname === '/student/attendance';
    return pathname === href || pathname.startsWith(href + '/');
  };

  return (
    <aside
      aria-label="Student Portal Navigation"
      className={`fixed inset-y-0 left-0 z-40 hidden lg:flex flex-col border-r border-white/[0.07] bg-[#07070b]/95 backdrop-blur-xl transition-[width] duration-250 ease-out ${
        collapsed ? 'w-[74px]' : 'w-[260px]'
      }`}
    >
      {/* Brand header */}
      <div className={`flex h-16 shrink-0 items-center border-b border-white/[0.06] ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
        <Link href="/student" className="flex items-center gap-2.5 min-w-0 group" title="SmartFace Student Workspace">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-accent to-accent2 text-[#050507] shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-150 group-hover:scale-105">
            <ScanFace className="h-4 w-4" strokeWidth={2.4} />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-display text-sm font-bold tracking-tight text-hi truncate">SmartFace</p>
              <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-accent truncate">Student Workspace</p>
            </div>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={onToggleCollapse}
            className="rounded-[6px] p-1.5 text-faint hover:bg-white/[0.06] hover:text-hi transition-colors"
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}
      </div>

      {collapsed && (
        <div className="flex justify-center border-b border-white/[0.05] py-2">
          <button
            type="button"
            onClick={onToggleCollapse}
            className="rounded-[6px] p-1.5 text-faint hover:bg-white/[0.06] hover:text-hi transition-colors"
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Institution context pill */}
      {!collapsed && (
        <div className="px-3.5 pt-3 pb-1">
          <div className="flex items-center gap-2 rounded-[8px] border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px]">
            <Building2 className="h-3.5 w-3.5 shrink-0 text-accent" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold text-hi">{institutionName || user?.college || 'SmartFace Campus'}</p>
              <p className="truncate font-mono text-[10px] text-faint">
                {[user?.department, user?.semester ? `Sem ${user.semester}` : null, user?.section ? `Sec ${user.section}` : null]
                  .filter(Boolean)
                  .join(' · ') || 'Student Account'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Grouped Navigation */}
      <nav className="flex-1 space-y-3 overflow-y-auto px-2.5 py-3 no-scrollbar" aria-label="Primary sections">
        {STUDENT_NAV_GROUPS.map((group) => {
          const isOpen = collapsed || openGroups[group.id] !== false;
          return (
            <div key={group.id} className="space-y-0.5">
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className="flex w-full items-center justify-between px-2.5 py-1 text-[10px] font-mono font-semibold uppercase tracking-[0.16em] text-faint hover:text-mid transition-colors"
                  aria-expanded={isOpen}
                >
                  <span>{group.label}</span>
                  <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${isOpen ? '' : '-rotate-90'}`} />
                </button>
              )}

              {isOpen && (
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isRouteActive(item.href);
                    const Icon = item.icon;
                    const badgeCount = item.badgeKey ? badges[item.badgeKey] || 0 : 0;

                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        title={collapsed ? `${item.label}${badgeCount > 0 ? ` (${badgeCount})` : ''}` : item.description}
                        aria-current={active ? 'page' : undefined}
                        className={`group relative flex items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-[12.5px] font-medium transition-all duration-150 ${
                          active
                            ? 'bg-white/[0.08] text-hi shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] border border-white/[0.08]'
                            : 'text-mid hover:bg-white/[0.04] hover:text-hi border border-transparent'
                        } ${collapsed ? 'justify-center px-0 py-2.5' : ''}`}
                      >
                        {active && (
                          <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-accent" aria-hidden="true" />
                        )}
                        <Icon className={`h-4 w-4 shrink-0 transition-colors ${active ? 'text-accent' : 'text-faint group-hover:text-mid'}`} />
                        {!collapsed && (
                          <>
                            <span className="truncate flex-1">{item.label}</span>
                            {badgeCount > 0 && (
                              <span className="inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-[4px] bg-accent/20 px-1.5 font-mono text-[10px] font-bold text-accent">
                                {badgeCount > 99 ? '99+' : badgeCount}
                              </span>
                            )}
                          </>
                        )}
                        {collapsed && badgeCount > 0 && (
                          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
                        )}
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Account Footer */}
      <div className="shrink-0 border-t border-white/[0.06] p-2.5 space-y-2">
        <WorkspaceSwitcher variant="sidebar" collapsed={collapsed} />
        <div
          className={`flex items-center rounded-[8px] border border-white/[0.06] bg-white/[0.025] ${
            collapsed ? 'flex-col gap-2 p-2' : 'gap-2.5 p-2.5'
          }`}
        >
          <Link href="/student/profile" className="flex items-center gap-2.5 min-w-0 flex-1" title="Open profile">
            <Avatar src={user?.avatar} name={user?.name ?? 'Student'} size="sm" />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-hi">{user?.name || 'Student'}</p>
                <p className="truncate font-mono text-[10px] text-faint">{user?.rollNo || user?.student_id || user?.email}</p>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={logout}
            className="rounded-lg p-1.5 text-faint hover:bg-red-500/10 hover:text-red-400 transition-colors"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </aside>
  );
}
