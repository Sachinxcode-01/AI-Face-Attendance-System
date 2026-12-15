'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage, AnimatedNumber } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { Flame, Trophy, CalendarCheck2, ShieldCheck, RefreshCw, ArrowRight, Sparkles } from 'lucide-react';

export function StudentStreaksView() {
  const { user } = useAuth();
  const { data, isLoading, error: queryError, refetch } = useQuery({
    queryKey: studentKeys.streaks(user?.email),
    queryFn: ({ signal }) => api.student.streaks(signal),
    enabled: Boolean(user?.email),
    staleTime: 30_000,
    select: (res) => res?.data,
  });

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load attendance streaks.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Consistency"
          title="Attendance Streaks & Milestones"
          subtitle="Track sustained attendance consistency across conducted teaching days with fair handling for holidays and approved leave."
          actions={
            <Link href="/student/attendance/heatmap" className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs flex items-center gap-1.5">
              Open Heatmap <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          }
        />

        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        ) : error ? (
          <Card className="border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300 flex items-center justify-between gap-3">
            <span>{error}</span>
            <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </Card>
        ) : !data ? (
          <Card className="p-8 text-center text-sm text-mid">No streak data recorded yet.</Card>
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Card className="p-5 flex items-center gap-4 border-amber-400/20 bg-amber-400/[0.04]">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-amber-400/15 text-amber-300">
                  <Flame className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-mid">Current Streak</p>
                  <p className="font-display text-3xl font-bold text-hi">
                    <AnimatedNumber value={data.current_streak} /> <span className="text-sm font-normal text-mid">days</span>
                  </p>
                </div>
              </Card>

              <Card className="p-5 flex items-center gap-4">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-accent/15 text-accent">
                  <Trophy className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-mid">Longest Streak</p>
                  <p className="font-display text-3xl font-bold text-hi">
                    <AnimatedNumber value={data.longest_streak} /> <span className="text-sm font-normal text-mid">days</span>
                  </p>
                </div>
              </Card>

              <Card className="p-5 flex items-center gap-4">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[8px] bg-emerald-400/15 text-emerald-300">
                  <CalendarCheck2 className="h-6 w-6" />
                </div>
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-wider text-mid">Total Present Days</p>
                  <p className="font-display text-3xl font-bold text-hi">
                    <AnimatedNumber value={data.total_present_days} /> <span className="text-sm font-normal text-mid">days</span>
                  </p>
                </div>
              </Card>
            </div>

            {data.next_milestone && (
              <Card className="p-5 border-accent/25 bg-accent/[0.04]">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-accent" />
                    <span className="font-display text-sm font-semibold text-hi">
                      Next Milestone: {data.next_milestone.label} ({data.next_milestone.days} days)
                    </span>
                  </div>
                  <Badge tone="info">{data.next_milestone.progress}% progress</Badge>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-500"
                    style={{ width: `${data.next_milestone.progress}%` }}
                  />
                </div>
              </Card>
            )}

            <Card className="p-6">
              <CardHeader title="Consistency Milestones" subtitle="Unlocked privately from your verified academic attendance records" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(data.milestones || []).map((m: any) => (
                  <div
                    key={m.id}
                    className={`rounded-[8px] border p-4 transition-colors ${
                      m.unlocked ? 'border-emerald-500/35 bg-emerald-500/[0.05]' : 'border-edge bg-surface/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-display text-sm font-semibold text-hi">{m.label}</p>
                      <Badge tone={m.unlocked ? 'success' : 'neutral'}>
                        {m.unlocked ? 'Unlocked' : `${m.days}d goal`}
                      </Badge>
                    </div>
                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className={`h-full rounded-full ${m.unlocked ? 'bg-emerald-400' : 'bg-accent/70'}`}
                        style={{ width: `${m.progress}%` }}
                      />
                    </div>
                    <p className="mt-2 font-mono text-[11px] text-mid">{m.progress}% completed</p>
                  </div>
                ))}
              </div>
            </Card>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-6">
                <CardHeader title="Recent Active Teaching Days" subtitle="Most recent dates with verified attendance" />
                {(!data.recent_active_dates || data.recent_active_dates.length === 0) ? (
                  <p className="text-xs text-mid">No verified attendance dates recorded yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {data.recent_active_dates.map((d: string) => (
                      <Link
                        key={d}
                        href={`/student/attendance?date=${encodeURIComponent(d)}`}
                        className="chip-bytune h-8 px-3 text-xs font-mono hover:border-accent/40"
                      >
                        {d}
                      </Link>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-6">
                <CardHeader
                  title="Fair Streak Rules"
                  subtitle="Private consistency tracking without punitive comparison"
                  right={<ShieldCheck className="h-4 w-4 text-accent" />}
                />
                <ul className="space-y-2.5 text-xs text-mid">
                  {(data.policy_notes || []).map((note: string, idx: number) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        )}
      </MotionPage>
    </DashboardLayout>
  );
}
