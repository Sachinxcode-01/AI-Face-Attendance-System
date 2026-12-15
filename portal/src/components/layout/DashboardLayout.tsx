'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Sidebar } from './Sidebar';
import { StudentWorkspaceShell } from './student/StudentWorkspaceShell';
import { useAuth } from '@/contexts/AuthContext';
import gsap from 'gsap';

const ROLE_PATHS: Record<string, string> = {
  student: '/student',
  teacher: '/teacher',
  admin: '/admin',
  parent: '/parent',
  super_admin: '/admin',
};

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { authed, role, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const contentRef = useRef<HTMLDivElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!authed) {
      router.replace('/auth/login');
      return;
    }
    if (role && !pathname.startsWith(ROLE_PATHS[role])) {
      router.replace(role === 'super_admin' ? '/admin/super-admin' : ROLE_PATHS[role]);
    }
  }, [authed, role, loading, pathname, router]);

  // GSAP page transition on route change (honoring prefers-reduced-motion)
  useEffect(() => {
    if (!contentRef.current) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.page-enter',
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.38, ease: 'power3.out', stagger: 0.04 }
      );
    }, contentRef);
    return () => ctx.revert();
  }, [pathname]);

  if (loading || !authed) return null;

  if (pathname.startsWith('/student')) {
    return <StudentWorkspaceShell>{children}</StudentWorkspaceShell>;
  }

  return (
    <div className="theme-vercel min-h-screen bg-[#050507] text-[#B6B6C2]">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />
      <div className={`min-w-0 transition-[padding] duration-300 ${sidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-60'}`}>
        <main ref={contentRef} className="mx-auto min-w-0 max-w-7xl px-3.5 py-5 sm:px-6 sm:py-6 lg:px-8">
          <div key={pathname} className="min-w-0">{children}</div>
        </main>
      </div>
    </div>
  );
}
