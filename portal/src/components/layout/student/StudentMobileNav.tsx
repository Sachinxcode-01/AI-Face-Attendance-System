'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { X, ScanFace, LogOut } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { STUDENT_MOBILE_TABS, STUDENT_NAV_GROUPS } from './studentNavConfig';

interface StudentMobileNavProps {
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  badges?: {
    unread_notifications?: number;
    pending_leaves?: number;
    pending_disputes?: number;
  };
}

export function StudentMobileNav({
  drawerOpen,
  onCloseDrawer,
  badges = {},
}: StudentMobileNavProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();

  useEffect(() => {
    onCloseDrawer();
  }, [pathname, onCloseDrawer]);

  useEffect(() => {
    if (!drawerOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen, onCloseDrawer]);

  const isRouteActive = (href: string) => {
    if (href === '/student') return pathname === '/student';
    if (href === '/student/attendance') return pathname === '/student/attendance';
    return pathname === href || pathname.startsWith(href + '/');
  };

  return (
    <>
      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Student navigation drawer">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={onCloseDrawer} />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-white/[0.08] bg-[#08080d] shadow-2xl">
            <div className="flex h-14 items-center justify-between border-b border-white/[0.06] px-4">
              <Link href="/student" onClick={onCloseDrawer} className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-[8px] bg-gradient-to-br from-accent to-accent2 text-[#050507]">
                  <ScanFace className="h-4 w-4" strokeWidth={2.4} />
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-hi">SmartFace</p>
                  <p className="font-mono text-[9px] uppercase tracking-[0.16em] text-accent">Student Workspace</p>
                </div>
              </Link>
              <button
                type="button"
                onClick={onCloseDrawer}
                className="grid h-8 w-8 place-items-center rounded-[6px] border border-white/10 bg-white/[0.04] text-mid hover:text-hi"
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-label="All Student Destinations">
              {STUDENT_NAV_GROUPS.map((group) => (
                <div key={group.id}>
                  <p className="px-2.5 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-faint">
                    {group.label}
                  </p>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = isRouteActive(item.href);
                      const Icon = item.icon;
                      const badgeCount = item.badgeKey ? badges[item.badgeKey] || 0 : 0;
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={onCloseDrawer}
                          className={`flex items-center gap-3 rounded-[6px] px-3 py-2.5 text-xs font-medium transition-colors ${
                            active
                              ? 'bg-white/[0.08] text-hi border border-white/10'
                              : 'text-mid hover:bg-white/[0.04] hover:text-hi'
                          }`}
                        >
                          <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-accent' : 'text-faint'}`} />
                          <span className="flex-1 truncate">{item.label}</span>
                          {badgeCount > 0 && (
                            <span className="rounded-[4px] bg-accent/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-accent">
                              {badgeCount}
                            </span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>

            <div className="border-t border-white/[0.06] p-3">
              <div className="flex items-center gap-3 rounded-[8px] border border-white/[0.06] bg-white/[0.02] p-2.5">
                <Avatar src={user?.avatar} name={user?.name ?? 'Student'} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-hi">{user?.name || 'Student'}</p>
                  <p className="truncate font-mono text-[10px] text-faint">{user?.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onCloseDrawer();
                    logout();
                  }}
                  className="rounded-lg p-1.5 text-faint hover:text-red-400"
                  aria-label="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Primary Bottom Navigation */}
      <nav
        aria-label="Primary mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-white/[0.08] bg-[#07070c]/95 backdrop-blur-xl px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden"
      >
        {STUDENT_MOBILE_TABS.map((tab) => {
          const active = isRouteActive(tab.href);
          const Icon = tab.icon;
          const isScan = tab.href === '/student/checkin';
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={`flex min-w-[56px] flex-col items-center justify-center gap-1 rounded-[6px] px-2 py-1 text-[10px] font-medium transition-colors ${
                isScan
                  ? 'text-accent'
                  : active
                    ? 'text-hi'
                    : 'text-faint hover:text-mid'
              }`}
            >
              <span
                className={`flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors ${
                  isScan
                    ? 'bg-gradient-to-tr from-accent to-accent2 text-[#050507] shadow-md shadow-accent/30'
                    : active
                      ? 'bg-white/[0.09] text-accent'
                      : ''
                }`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="truncate">{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
