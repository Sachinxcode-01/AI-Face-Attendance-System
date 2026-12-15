'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search,
  ArrowRight,
  BookOpen,
  CalendarDays,
  FileCheck2,
  Megaphone,
  LifeBuoy,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useStudentDashboardQuery } from '@/features/student/dashboard/dashboard.queries';
import { api } from '@/lib/api';
import { STUDENT_ALL_ITEMS } from './studentNavConfig';

interface SearchResult {
  id: string;
  category: 'Pages' | 'Quick Actions' | 'Subjects' | 'Upcoming Classes' | 'Leave Requests' | 'Announcements' | 'Help Articles';
  title: string;
  subtitle: string;
  href: string;
}

export function StudentCommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [articles, setArticles] = useState<any[]>([]);
  const [loadingExtras, setLoadingExtras] = useState(false);

  const { data: dash } = useStudentDashboardQuery(open ? user?.email : null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIdx(0);
    setTimeout(() => inputRef.current?.focus(), 30);

    let cancelled = false;
    setLoadingExtras(true);
    Promise.allSettled([
      user?.email ? api.leave.student(user.email) : Promise.resolve([]),
      api.student.announcements(),
      api.student.support.articles(),
    ]).then(([lvRes, annRes, artRes]) => {
      if (cancelled) return;
      if (lvRes.status === 'fulfilled' && Array.isArray(lvRes.value)) setLeaves(lvRes.value.slice(0, 10));
      if (annRes.status === 'fulfilled' && Array.isArray(annRes.value?.data?.announcements)) {
        setAnnouncements(annRes.value.data.announcements.slice(0, 10));
      }
      if (artRes.status === 'fulfilled' && Array.isArray(artRes.value?.data?.articles)) {
        setArticles(artRes.value.data.articles);
      }
      setLoadingExtras(false);
    });

    return () => {
      cancelled = true;
    };
  }, [open, user?.email]);

  const results = useMemo<SearchResult[]>(() => {
    const q = query.trim().toLowerCase();
    const list: SearchResult[] = [];

    const quickActions: SearchResult[] = [
      { id: 'qa-checkin', category: 'Quick Actions', title: 'Mark Attendance Now', subtitle: 'Open QR & Face verification check-in', href: '/student/checkin' },
      { id: 'qa-calc', category: 'Quick Actions', title: 'Calculate 75% Recovery', subtitle: 'Plan required classes & allowable absences', href: '/student/calculator' },
      { id: 'qa-leave', category: 'Quick Actions', title: 'Apply for Leave', subtitle: 'Submit a new leave request with session preview', href: '/student/leave/apply' },
      { id: 'qa-nexa', category: 'Quick Actions', title: 'Ask Nexa AI', subtitle: 'Get policy-grounded answers on your attendance', href: '/student/ai-chat' },
      { id: 'qa-id', category: 'Quick Actions', title: 'Open Digital Student ID', subtitle: 'View campus badge and verification QR', href: '/student/digital-id' },
    ];
    for (const qa of quickActions) {
      if (!q || qa.title.toLowerCase().includes(q) || qa.subtitle.toLowerCase().includes(q)) list.push(qa);
    }

    for (const item of STUDENT_ALL_ITEMS) {
      if (
        !q ||
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords?.some((k) => k.includes(q))
      ) {
        list.push({
          id: `page-${item.href}`,
          category: 'Pages',
          title: item.label,
          subtitle: item.description,
          href: item.href,
        });
      }
    }

    const subjects: any[] = Array.isArray(dash?.subjects) ? dash.subjects : [];
    for (const s of subjects) {
      if (!q || String(s.subject || '').toLowerCase().includes(q) || String(s.subject_code || '').toLowerCase().includes(q)) {
        list.push({
          id: `sub-${s.subject}`,
          category: 'Subjects',
          title: s.subject,
          subtitle: `${s.percentage ?? 0}% (${s.attended ?? 0}/${s.conducted ?? 0}) · ${s.faculty_name || 'Faculty'}`,
          href: `/student/subjects?subject=${encodeURIComponent(s.subject)}`,
        });
      }
    }

    const upcoming: any[] = Array.isArray(dash?.today_classes) ? dash.today_classes : [];
    for (const c of upcoming) {
      if (!q || String(c.subject || '').toLowerCase().includes(q) || String(c.room || '').toLowerCase().includes(q)) {
        list.push({
          id: `cls-${c.id}`,
          category: 'Upcoming Classes',
          title: `${c.subject} · ${c.time}`,
          subtitle: `${c.room} · ${c.professor} (${c.status})`,
          href: '/student/timetable',
        });
      }
    }

    for (const lv of leaves) {
      const reason = String(lv.reason || '');
      if (q && (reason.toLowerCase().includes(q) || String(lv.category || '').toLowerCase().includes(q))) {
        list.push({
          id: `lv-${lv.id || lv._id}`,
          category: 'Leave Requests',
          title: `${lv.category || 'Leave'} (${lv.start_date} – ${lv.end_date})`,
          subtitle: `${lv.status} · ${reason.slice(0, 60)}`,
          href: `/student/leave?id=${encodeURIComponent(lv.id || lv._id)}`,
        });
      }
    }

    for (const ann of announcements) {
      if (q && (String(ann.title || '').toLowerCase().includes(q) || String(ann.message || '').toLowerCase().includes(q))) {
        list.push({
          id: `ann-${ann.id}`,
          category: 'Announcements',
          title: ann.title,
          subtitle: `${ann.priority} · ${String(ann.message || '').slice(0, 70)}`,
          href: '/student/announcements',
        });
      }
    }

    for (const art of articles) {
      if (q && (String(art.title || '').toLowerCase().includes(q) || String(art.summary || '').toLowerCase().includes(q))) {
        list.push({
          id: `art-${art.id}`,
          category: 'Help Articles',
          title: art.title,
          subtitle: art.summary,
          href: '/student/support',
        });
      }
    }

    return list.slice(0, 18);
  }, [query, dash, leaves, announcements, articles]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIdx((i) => (results.length ? (i + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
      } else if (e.key === 'Enter' && results[selectedIdx]) {
        e.preventDefault();
        router.push(results[selectedIdx].href);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, results, selectedIdx, router, onClose]);

  if (!open) return null;

  const iconForCategory = (cat: SearchResult['category']) => {
    switch (cat) {
      case 'Subjects': return <BookOpen className="h-3.5 w-3.5 text-accent2" />;
      case 'Upcoming Classes': return <CalendarDays className="h-3.5 w-3.5 text-emerald-400" />;
      case 'Leave Requests': return <FileCheck2 className="h-3.5 w-3.5 text-amber-400" />;
      case 'Announcements': return <Megaphone className="h-3.5 w-3.5 text-accent" />;
      case 'Help Articles': return <LifeBuoy className="h-3.5 w-3.5 text-mid" />;
      default: return <Sparkles className="h-3.5 w-3.5 text-accent" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-3 sm:px-4" role="dialog" aria-modal="true" aria-label="Global workspace search">
      <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-[8px] border border-white/[0.12] bg-[#0e0e14] shadow-2xl shadow-black/90">
        <div className="flex items-center gap-3 border-b border-white/[0.08] px-4 py-3">
          <Search className="h-4 w-4 text-accent shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, subjects, classes, leaves, or help articles…"
            className="flex-1 bg-transparent text-sm text-hi placeholder:text-faint focus:outline-none"
          />
          {loadingExtras && <span className="font-mono text-[10px] text-faint">Syncing…</span>}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-faint hover:bg-white/[0.06] hover:text-hi"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 space-y-1">
          {results.length === 0 ? (
            <div className="py-10 text-center text-xs text-faint font-mono">
              No matching destinations or student records found.
            </div>
          ) : (
            results.map((r, idx) => {
              const selected = idx === selectedIdx;
              return (
                <button
                  key={r.id}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => {
                    router.push(r.href);
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3 rounded-[6px] px-3 py-2.5 text-left transition-colors ${
                    selected ? 'bg-accent/15 border border-accent/30' : 'border border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border border-white/[0.08] bg-white/[0.03]">
                    {iconForCategory(r.category)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-xs font-semibold text-hi">{r.title}</span>
                      <span className="shrink-0 rounded bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9px] uppercase text-faint">
                        {r.category}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-faint">{r.subtitle}</p>
                  </div>
                  <ArrowRight className={`h-3.5 w-3.5 shrink-0 ${selected ? 'text-accent' : 'text-faint/50'}`} />
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.06] bg-black/30 px-4 py-2 font-mono text-[10px] text-faint">
          <span>↑↓ Navigate · ↵ Open · Esc Close</span>
          <span>Scoped to your student account</span>
        </div>
      </div>
    </div>
  );
}
