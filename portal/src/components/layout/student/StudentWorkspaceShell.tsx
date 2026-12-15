'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Rocket, ArrowRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useAttendanceLive } from '@/hooks/useAttendanceLive';
import { useStudentDashboardQuery } from '@/features/student/dashboard/dashboard.queries';
import { StudentSidebar } from './StudentSidebar';
import { StudentTopBar } from './StudentTopBar';
import { StudentMobileNav } from './StudentMobileNav';
import { StudentCommandPalette } from './StudentCommandPalette';
import { StudentFloatingNexa } from './StudentFloatingNexa';

export function StudentWorkspaceShell({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const { data: dash } = useStudentDashboardQuery(user?.email);
  const { isConnected: liveConnected } = useAttendanceLive({
    channel: 'notifications',
    invalidateStudentCache: true,
  });

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem('sf_student_sidebar_collapsed') === 'true');
    } catch { }
  }, []);

  const toggleCollapse = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('sf_student_sidebar_collapsed', String(next));
      } catch { }
      return next;
    });
  }, []);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((s) => !s);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const closeDrawer = useCallback(() => setMobileDrawerOpen(false), []);

  const counts = dash?.counts || {};
  const termLabel = [dash?.student?.semester || user?.semester, dash?.student?.academic_year || user?.academic_year]
    .filter(Boolean)
    .join(' · ') || null;
  const showOnboardingBanner = Boolean(user && !user.email_verified && pathname !== '/student/onboarding');

  return (
    <div className="theme-vercel min-h-screen overflow-x-hidden bg-[#050507] text-[#B6B6C2]">
      <StudentSidebar
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
        badges={{
          unread_notifications: counts.unread_notifications || 0,
          pending_leaves: counts.pending_leaves || 0,
          pending_disputes: counts.pending_disputes || 0,
        }}
        institutionName={dash?.student?.college || user?.college}
      />

      <div className={`min-w-0 flex flex-col min-h-screen transition-[padding] duration-250 ease-out ${collapsed ? 'lg:pl-[74px]' : 'lg:pl-[260px]'}`}>
        <StudentTopBar
          onOpenMobileDrawer={() => setMobileDrawerOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
          unreadNotifications={counts.unread_notifications || 0}
          termLabel={termLabel}
          liveConnected={liveConnected}
        />

        {showOnboardingBanner && (
          <div className="border-b border-amber-500/20 bg-amber-500/[0.06] px-4 py-2 sm:px-6 lg:px-8">
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 text-amber-200">
                <Rocket className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                Complete your student onboarding checklist (email verification &amp; attendance preferences).
              </span>
              <Link href="/student/onboarding" className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-300 hover:underline">
                Resume setup <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        )}

        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-3.5 py-5 pb-24 sm:px-6 sm:py-6 lg:px-8 lg:pb-10">
          {children}
        </main>
      </div>

      <StudentMobileNav
        drawerOpen={mobileDrawerOpen}
        onCloseDrawer={closeDrawer}
        badges={{
          unread_notifications: counts.unread_notifications || 0,
          pending_leaves: counts.pending_leaves || 0,
          pending_disputes: counts.pending_disputes || 0,
        }}
      />

      <StudentCommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />

      <Suspense fallback={null}>
        <StudentFloatingNexa />
      </Suspense>
    </div>
  );
}
