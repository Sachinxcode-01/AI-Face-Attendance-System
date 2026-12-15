'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Tabs } from '@/components/ui/Tabs';
import { MotionPage } from '@/lib/motion';
import {
  BellRing,
  Megaphone,
  CheckCheck,
  RefreshCw,
  AlertCircle,
  Pin,
  Archive,
  Trash2,
  ExternalLink,
  MailOpen,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/lib/api';
import { useAttendanceLive } from '@/hooks/useAttendanceLive';
import {
  useStudentNotificationsQuery,
  useMarkNotificationReadMutation,
  useMarkNotificationUnreadMutation,
  useArchiveNotificationMutation,
  useDeleteNotificationMutation,
  useMarkAllNotificationsReadMutation,
} from '../notifications.queries';

function resolveNotificationTarget(n: any): { href: string; label: string } | null {
  const extra = n?.extra_data || {};
  if (extra.leave_id) {
    return { href: `/student/leave?id=${encodeURIComponent(extra.leave_id)}`, label: 'View Leave Request' };
  }
  if (extra.dispute_id) {
    return { href: `/student/corrections?id=${encodeURIComponent(extra.dispute_id)}`, label: 'View Correction' };
  }
  if (extra.subject) {
    return { href: `/student/subjects?subject=${encodeURIComponent(extra.subject)}`, label: 'View Subject' };
  }
  if (extra.session_id || n.type === 'session_alert') {
    return { href: '/student/checkin', label: 'Open Check-In' };
  }
  if (n.type === 'leave_status') {
    return { href: '/student/leave', label: 'Open Leave Management' };
  }
  if (n.type === 'timetable') {
    return { href: '/student/timetable', label: 'Open Timetable' };
  }
  if (n.type === 'attendance') {
    return { href: '/student/analytics', label: 'Open Analytics' };
  }
  if (n.type === 'security') {
    return { href: '/student/security', label: 'Review Security' };
  }
  if (n.type === 'announcement') {
    return { href: '/student/announcements', label: 'View Announcements' };
  }
  return null;
}

export function StudentNotificationsView() {
  const { user } = useAuth();
  const [tab, setTab] = useState<'notifications' | 'announcements'>('notifications');
  const [typeFilter, setTypeFilter] = useState('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [search, setSearch] = useState('');

  const { data, isLoading: loading, error: queryError, refetch } = useStudentNotificationsQuery(user?.email, {
    type: typeFilter,
    unread: unreadOnly,
    search,
  });
  const markRead = useMarkNotificationReadMutation(user?.email);
  const markUnread = useMarkNotificationUnreadMutation(user?.email);
  const archiveMut = useArchiveNotificationMutation(user?.email);
  const deleteMut = useDeleteNotificationMutation(user?.email);
  const markAllRead = useMarkAllNotificationsReadMutation(user?.email);

  useAttendanceLive({
    channel: 'notifications',
    invalidateStudentCache: true,
  });

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;
  const announcements = data?.announcements ?? [];
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load notifications.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Communication"
          title="Notifications & Announcements"
          subtitle="Real-time attendance confirmations, shortage warnings, leave decisions, and resource deep links."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Tabs
                tabs={[
                  { value: 'notifications', label: `Notifications (${unreadCount})` },
                  { value: 'announcements', label: `Announcements (${announcements.length})` },
                ]}
                active={tab}
                onChange={setTab}
              />
              {tab === 'notifications' && unreadCount > 0 && (
                <Button variant="secondary" onClick={() => markAllRead.mutate()} loading={markAllRead.isPending} className="min-h-0 h-8 px-3 text-xs">
                  <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                </Button>
              )}
              <Link href="/student/preferences" className="btn-pill-glass min-h-0 h-8 px-3 text-xs flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5" /> Preferences
              </Link>
            </div>
          }
        />

        {error && (
          <Card className="mb-6 border-red-500/30 bg-red-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-200">
              <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 text-red-400" /> {error}</span>
              <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          </Card>
        )}

        {tab === 'notifications' ? (
          <Card className="p-6">
            <CardHeader
              icon={<BellRing className="h-5 w-5 text-accent" />}
              title="Notification Feed"
              right={
                <button
                  type="button"
                  onClick={() => setUnreadOnly((u) => !u)}
                  className={`chip-bytune h-7 px-3 text-[11px] ${unreadOnly ? 'chip-bytune-active' : ''}`}
                >
                  Unread only
                </button>
              }
            />
            <div className="mb-4 flex flex-wrap gap-2">
              {['all', 'attendance', 'leave_status', 'timetable', 'announcement', 'session_alert', 'security'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`chip-bytune h-7 px-3 text-[11px] ${typeFilter === t ? 'chip-bytune-active' : ''}`}
                >
                  {t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                </button>
              ))}
            </div>

            {loading ? (
              <p className="py-8 text-center font-mono text-xs text-faint">Loading notificationsâ€¦</p>
            ) : notifications.length === 0 ? (
              <p className="py-8 text-center font-mono text-xs text-faint">No notifications match your current filter.</p>
            ) : (
              <div className="space-y-3">
                {notifications.map((n: any) => {
                  const target = resolveNotificationTarget(n);
                  return (
                    <div
                      key={n.id}
                      className={`rounded-[8px] border p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
                        n.is_read ? 'border-white/[0.06] bg-white/[0.01]' : 'border-accent/30 bg-accent/5'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-hi">{n.title}</span>
                          <Badge tone={statusTone(String(n.priority || 'info').toLowerCase())}>{n.priority || 'Info'}</Badge>
                          {!n.is_read && <Badge tone="purple">Unread</Badge>}
                        </div>
                        <p className="mt-1 text-xs text-mid">{n.message}</p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3">
                          <span className="font-mono text-[10px] text-faint">
                            {n.created_at ? new Date(n.created_at).toLocaleString() : ''}
                          </span>
                          {target && (
                            <Link
                              href={target.href}
                              onClick={() => {
                                if (!n.is_read) markRead.mutate(n.id);
                              }}
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-accent hover:underline"
                            >
                              {target.label} <ExternalLink className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {!n.is_read ? (
                          <Button variant="ghost" onClick={() => markRead.mutate(n.id)} className="min-h-0 h-7 px-2.5 text-[11px]">
                            Mark read
                          </Button>
                        ) : (
                          <Button variant="ghost" onClick={() => markUnread.mutate(n.id)} className="min-h-0 h-7 px-2.5 text-[11px]" title="Mark unread">
                            <MailOpen className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        <Button variant="ghost" onClick={() => archiveMut.mutate(n.id)} className="min-h-0 h-7 px-2.5 text-[11px]" title="Archive notification">
                          <Archive className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" onClick={() => deleteMut.mutate(n.id)} className="min-h-0 h-7 px-2.5 text-[11px] text-red-300 hover:text-red-200" title="Delete notification">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        ) : (
          <Card className="p-6">
            <CardHeader
              icon={<Megaphone className="h-5 w-5 text-accent" />}
              title="Institutional Announcements"
              right={
                <Link href="/student/announcements" className="text-xs text-accent hover:underline">
                  Full Announcement Feed
                </Link>
              }
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search announcementsâ€¦"
              className="mb-4 w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3.5 py-2 text-base sm:text-xs text-hi placeholder:text-faint focus:border-accent focus:outline-none"
            />
            {loading ? (
              <p className="py-8 text-center font-mono text-xs text-faint">Loading announcementsâ€¦</p>
            ) : announcements.length === 0 ? (
              <p className="py-8 text-center font-mono text-xs text-faint">No institutional announcements posted yet.</p>
            ) : (
              <div className="space-y-3">
                {announcements.map((a: any) => (
                  <div key={a.id} className="rounded-[8px] border border-white/[0.08] bg-white/[0.02] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        {a.pinned && <Pin className="h-3.5 w-3.5 text-accent" />}
                        <span className="text-sm font-semibold text-hi">{a.title}</span>
                        <Badge tone={statusTone(String(a.priority || 'info').toLowerCase())}>{a.priority}</Badge>
                      </div>
                      <span className="font-mono text-[10.5px] text-faint">
                        {a.created_at ? new Date(a.created_at).toLocaleDateString() : ''}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-mid">{a.message}</p>
                    <p className="mt-1.5 font-mono text-[10px] text-faint">From: {a.sender}</p>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </MotionPage>
    </DashboardLayout>
  );
}
