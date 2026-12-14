'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { Megaphone, Pin, Bookmark, Search, RefreshCw, Paperclip } from 'lucide-react';

export function StudentAnnouncementsView() {
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [selectedAnn, setSelectedAnn] = useState<any | null>(null);

  const storagePrefix = user?.email ? `sf_ann_${user.email}` : null;

  useEffect(() => {
    if (!storagePrefix || typeof localStorage === 'undefined') return;
    try {
      const bm = JSON.parse(localStorage.getItem(`${storagePrefix}_bm`) || '[]');
      const rd = JSON.parse(localStorage.getItem(`${storagePrefix}_rd`) || '[]');
      if (Array.isArray(bm)) setBookmarks(bm);
      if (Array.isArray(rd)) setReadIds(rd);
    } catch {}
  }, [storagePrefix]);

  const toggleBookmark = (id: string) => {
    const next = bookmarks.includes(id) ? bookmarks.filter((x) => x !== id) : [...bookmarks, id];
    setBookmarks(next);
    try {
      if (storagePrefix) localStorage.setItem(`${storagePrefix}_bm`, JSON.stringify(next));
    } catch {}
  };

  const markRead = (id: string) => {
    if (readIds.includes(id)) return;
    const next = [...readIds, id];
    setReadIds(next);
    try {
      if (storagePrefix) localStorage.setItem(`${storagePrefix}_rd`, JSON.stringify(next));
    } catch {}
  };

  const { data: announcements = [], isLoading, error: queryError, refetch } = useQuery({
    queryKey: studentKeys.announcements(user?.email, { category, search }),
    queryFn: ({ signal }) => api.student.announcements({ category, search }, signal),
    enabled: Boolean(user?.email),
    staleTime: 30_000,
    select: (res) => res?.data?.announcements || [],
  });

  const visible = useMemo(() => {
    if (!bookmarkedOnly) return announcements;
    return announcements.filter((a: any) => bookmarks.includes(a.id));
  }, [announcements, bookmarkedOnly, bookmarks]);

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load announcements.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Communication · Notices"
          title="Institutional Announcements"
          subtitle="Published institution, department, programme, and section updates scoped to your academic enrolment."
          actions={
            <button
              type="button"
              onClick={() => setBookmarkedOnly((v) => !v)}
              className={`chip-bytune h-8 px-3 text-xs flex items-center gap-1.5 ${bookmarkedOnly ? 'chip-bytune-active' : ''}`}
            >
              <Bookmark className="h-3.5 w-3.5" /> Bookmarked ({bookmarks.length})
            </button>
          }
        />

        <Card className="mb-6 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search announcements…"
              className="input-bytune w-full pl-9 text-xs h-9"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'general', 'schedule_update', 'exam', 'attendance_reminder', 'holiday'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`chip-bytune h-8 px-3 text-xs capitalize ${category === cat ? 'chip-bytune-active' : ''}`}
              >
                {cat.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        </Card>

        {isLoading ? (
          <div className="space-y-4">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : error ? (
          <Card className="border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </Card>
        ) : visible.length === 0 ? (
          <Card className="p-8">
            <EmptyState
              icon={<Megaphone className="h-6 w-6" />}
              title="No matching announcements"
              body="Announcements published for your institution, department, programme, or section will appear here."
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {visible.map((a: any) => {
              const isBookmarked = bookmarks.includes(a.id);
              const isRead = readIds.includes(a.id);
              return (
                <Card key={a.id} className={`p-5 transition hover:border-accent/40 ${!isRead ? 'border-accent/25' : ''}`}>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {a.pinned && <Pin className="h-3.5 w-3.5 text-accent" />}
                        <h3 className="font-display text-base font-semibold text-hi">{a.title}</h3>
                        <Badge tone={statusTone(String(a.priority || 'info').toLowerCase())}>{a.priority || 'Normal'}</Badge>
                        <Badge tone="neutral">{a.target_scope || a.category}</Badge>
                      </div>
                      <p className="text-xs text-mid leading-relaxed line-clamp-3">{a.message}</p>
                      <p className="font-mono text-[10.5px] text-faint">
                        From {a.sender} · {a.created_at ? new Date(a.created_at).toLocaleDateString() : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleBookmark(a.id)}
                        aria-label="Toggle bookmark"
                        className={`chip-bytune h-8 px-2.5 text-xs ${isBookmarked ? 'chip-bytune-active' : ''}`}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                      </button>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          markRead(a.id);
                          setSelectedAnn(a);
                        }}
                        className="min-h-0 h-8 px-3 text-xs"
                      >
                        Read Notice
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <Modal open={Boolean(selectedAnn)} onClose={() => setSelectedAnn(null)} title={selectedAnn?.title || 'Announcement'} wide>
          {selectedAnn && (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={statusTone(String(selectedAnn.priority || 'info').toLowerCase())}>{selectedAnn.priority}</Badge>
                <Badge tone="neutral">{selectedAnn.category}</Badge>
                <span className="font-mono text-faint">
                  {selectedAnn.created_at ? new Date(selectedAnn.created_at).toLocaleString() : ''}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-hi whitespace-pre-wrap">{selectedAnn.message}</p>
              {Array.isArray(selectedAnn.attachments) && selectedAnn.attachments.length > 0 && (
                <div className="space-y-1.5 border-t border-edge pt-3">
                  <p className="font-mono text-[10px] uppercase text-faint">Attachments</p>
                  {selectedAnn.attachments.map((att: any, i: number) => (
                    <a
                      key={i}
                      href={att.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-accent underline mr-3"
                    >
                      <Paperclip className="h-3.5 w-3.5" /> {att.name || 'Download attachment'}
                    </a>
                  ))}
                </div>
              )}
            </div>
          )}
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}
