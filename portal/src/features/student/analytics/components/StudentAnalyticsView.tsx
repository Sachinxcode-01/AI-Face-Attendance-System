'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { SkeletonCard, SkeletonChart } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { openNexaWithPrompt } from '@/features/student/nexa/nexaContext';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/lib/api';
import { Calculator, RefreshCw, AlertTriangle, TrendingUp, Bot, BarChart3 } from 'lucide-react';
import { useStudentAnalyticsQuery } from '../analytics.queries';

export function StudentAnalyticsView() {
  const { user } = useAuth();
  const [target, setTarget] = useState<number>(75);
  const [subjectFilter, setSubjectFilter] = useState<string>('all');

  const { data, isLoading: loading, error: queryError, refetch } = useStudentAnalyticsQuery(user?.email, target);
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load attendance analytics.') : '';

  const overallPct = data
    ? Math.round((data.overall_percentage <= 1 && data.overall_percentage > 0 && !data.has_records ? data.overall_percentage * 100 : data.overall_percentage) * 10) / 10
    : 0;
  const weekly: any[] = data?.weekly_trends || [];
  const allSubjects: any[] = data?.subjects || [];
  const subjects = subjectFilter === 'all' ? allSubjects : allSubjects.filter((s) => s.subject === subjectFilter);
  const monthly: any[] = data?.monthly_trends || [];
  const weeklyMax = Math.max(...weekly.map((w) => w.total || 0), 1);
  const forecast = data?.forecast;
  const risk = data?.risk;

  const presentCnt = data?.total_present ?? 0;
  const lateCnt = data?.total_late ?? 0;
  const excusedCnt = data?.total_excused ?? 0;
  const missedCnt = data?.total_missed ?? 0;
  const distTotal = Math.max(1, presentCnt + excusedCnt + missedCnt);

  const riskTone =
    risk?.riskLevel === 'Critical shortage'
      ? 'danger'
      : risk?.riskLevel === 'At risk' || risk?.riskLevel === 'Attention required'
        ? 'warning'
        : 'success';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Analytics"
          title="Attendance Analytics"
          subtitle="Authoritative attendance trends, distribution breakdown, subject recovery outlook, and risk intelligence."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {[75, 80, 85].map((t) => (
                <button
                  key={t}
                  onClick={() => setTarget(t)}
                  className={`chip-bytune h-8 px-3 text-xs ${target === t ? 'chip-bytune-active' : ''}`}
                >
                  {t}% Target
                </button>
              ))}
              <Link href="/student/calculator" className="btn-pill-accent min-h-0 h-8 px-3.5 text-xs font-semibold flex items-center gap-1.5">
                <Calculator className="h-3.5 w-3.5" /> Open Planner
              </Link>
            </div>
          }
        />

        {loading ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
              <SkeletonCard />
              <div className="lg:col-span-2"><SkeletonChart /></div>
            </div>
          </div>
        ) : error ? (
          <Card className="border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300 flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </Card>
        ) : !data ? (
          <Card className="p-8 text-center text-sm text-mid">No attendance analytics available yet.</Card>
        ) : (
          <>
            <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card className="flex flex-col items-center justify-center p-6 text-center">
                <ProgressRing percentage={data.has_records ? overallPct : 0} size={140} stroke={12} color="#8F8BFF" label="overall" />
                <p className="mt-3 font-display text-sm font-semibold text-hi">
                  {data.has_records ? `${overallPct}% (${data.total_present}/${data.total_conducted})` : 'No Conducted Classes'}
                </p>
                <div className="mt-2 flex flex-wrap justify-center items-center gap-2">
                  {risk && <Badge tone={riskTone}>{risk.riskLevel}</Badge>}
                  <Badge tone="neutral">Policy: {data.policy?.minPercentage ?? 75}%</Badge>
                </div>
                {forecast && <p className="mt-2.5 font-mono text-[11px] text-mid">{forecast.statusNote}</p>}
                <button
                  type="button"
                  onClick={() => openNexaWithPrompt(`Analyze my overall attendance (${overallPct}%) and explain how to stay above ${target}%.`)}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:text-accent2"
                >
                  <Bot className="h-3.5 w-3.5" /> Ask Nexa to explain â†’
                </button>
              </Card>

              <Card className="p-6 lg:col-span-2">
                <CardHeader icon={<BarChart3 className="h-4 w-4 text-accent" />} title="Weekly Attendance Pattern" subtitle="Confirmed attended vs conducted sessions per week" />
                {weekly.length === 0 ? (
                  <p className="py-10 text-center text-xs text-faint">No weekly pattern data recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto no-scrollbar">
                    <div className="flex h-44 min-w-[320px] items-end gap-2.5 sm:gap-3 pt-4" role="img" aria-label="Weekly attendance bar chart">
                      {weekly.map((d, idx) => {
                        const att = d.attended ?? d.present ?? 0;
                        const tot = d.total ?? att;
                        const barPct = tot > 0 ? Math.max(8, Math.min(100, (att / weeklyMax) * 100)) : 4;
                        return (
                          <div key={d.label || idx} className="flex h-full flex-1 flex-col items-center justify-end gap-2 min-w-[36px]">
                            <span className="font-mono text-[10.5px] font-semibold text-mid whitespace-nowrap">{att}/{tot}</span>
                            <div className="flex w-full flex-1 items-end">
                              <div
                                className="w-full rounded-t-[4px] bg-gradient-to-t from-accent to-accent2 transition-all duration-500"
                                style={{ height: `${barPct}%`, opacity: tot > 0 ? 1 : 0.25 }}
                              />
                            </div>
                            <span className="font-mono text-[11px] text-faint whitespace-nowrap">{d.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Card>
            </div>

            <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-6">
                <CardHeader title="Attendance Distribution" subtitle="Breakdown of present, late, excused, and absent sessions" />
                <div className="h-4 w-full overflow-hidden rounded-full bg-white/[0.05] flex" role="img" aria-label="Stacked attendance distribution">
                  <div style={{ width: `${(Math.max(0, presentCnt - lateCnt) / distTotal) * 100}%` }} className="bg-emerald-500 transition-all duration-500" title="On-time Present" />
                  <div style={{ width: `${(lateCnt / distTotal) * 100}%` }} className="bg-amber-400 transition-all duration-500" title="Late" />
                  <div style={{ width: `${(excusedCnt / distTotal) * 100}%` }} className="bg-accent2 transition-all duration-500" title="Excused" />
                  <div style={{ width: `${(missedCnt / distTotal) * 100}%` }} className="bg-red-500 transition-all duration-500" title="Absent" />
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                  <div className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <p className="font-mono text-[10px] text-faint">Present</p>
                    <p className="mt-1 font-display text-lg font-bold text-emerald-400">{presentCnt}</p>
                  </div>
                  <div className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <p className="font-mono text-[10px] text-faint">Late</p>
                    <p className="mt-1 font-display text-lg font-bold text-amber-400">{lateCnt}</p>
                  </div>
                  <div className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <p className="font-mono text-[10px] text-faint">Excused</p>
                    <p className="mt-1 font-display text-lg font-bold text-accent2">{excusedCnt}</p>
                  </div>
                  <div className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <p className="font-mono text-[10px] text-faint">Missed</p>
                    <p className="mt-1 font-display text-lg font-bold text-red-400">{missedCnt}</p>
                  </div>
                </div>
                <p className="mt-3 font-mono text-[11px] text-faint">
                  Approved leave treatment: {data.policy?.approvedLeaveCountsAsPresent ? 'Counts toward present credit' : 'Tracked separately from present credit'}.
                </p>
              </Card>

              <Card className="p-6">
                <CardHeader
                  icon={<AlertTriangle className="h-5 w-5 text-amber-400" />}
                  title="Explainable Risk Intelligence"
                  subtitle="Rule-based early warning & recovery plan"
                />
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <span className="text-mid">Risk Classification</span>
                    <Badge tone={riskTone}>{risk?.riskLevel || 'Safe'}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <span className="text-mid">Trend &amp; Consecutive Absences</span>
                    <span className="font-mono text-hi">{risk?.trendDirection || 'stable'} Â· {risk?.consecutiveAbsences ?? 0} consecutive</span>
                  </div>
                  {risk?.reasons?.map((r: string, i: number) => (
                    <p key={i} className="text-mid">â€¢ {r}</p>
                  ))}
                  {risk?.recommendations?.map((rec: string, i: number) => (
                    <p key={i} className="font-mono text-[11px] text-accent flex items-center gap-1.5">
                      <TrendingUp className="h-3.5 w-3.5 shrink-0" /> {rec}
                    </p>
                  ))}
                </div>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-6">
                <CardHeader
                  title="Subject Attendance Bars"
                  subtitle={`Compared against ${target}% target`}
                  right={
                    <select
                      value={subjectFilter}
                      onChange={(e) => setSubjectFilter(e.target.value)}
                      className="rounded-[6px] border border-white/10 bg-surface px-2.5 py-1 text-[11px] text-hi"
                      aria-label="Filter subject analytics"
                    >
                      <option value="all">All Subjects</option>
                      {allSubjects.map((s) => <option key={s.subject} value={s.subject}>{s.subject}</option>)}
                    </select>
                  }
                />
                {subjects.length === 0 ? (
                  <p className="py-8 text-center text-xs text-faint">No subject-level attendance records yet.</p>
                ) : (
                  <div className="space-y-4 pt-2">
                    {subjects.map((s) => {
                      const pct = Math.round((s.percentage <= 1 && s.percentage > 0 && !s.conducted ? s.percentage * 100 : s.percentage) * 10) / 10;
                      return (
                        <div key={s.subject}>
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <Link href={`/student/subjects?subject=${encodeURIComponent(s.subject)}`} className="font-semibold text-hi hover:text-accent">
                              {s.subject}
                            </Link>
                            <span className="font-mono text-mid">{pct}% ({s.attended ?? 0}/{s.conducted ?? 0})</span>
                          </div>
                          <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/[0.05]">
                            <div className="absolute inset-y-0 left-0 border-r-2 border-amber-400/80" style={{ width: `${target}%` }} title={`${target}% threshold`} />
                            <div className="h-full rounded-full transition-all duration-700 bg-gradient-to-r from-accent to-accent2" style={{ width: `${Math.min(100, pct)}%` }} />
                          </div>
                          {s.status_note && <p className="mt-1 font-mono text-[10.5px] text-faint">{s.status_note}</p>}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card className="p-6">
                <CardHeader title="Monthly Trajectory" subtitle="Aggregate confirmed attendance rate across recent months" />
                {monthly.length === 0 ? (
                  <p className="py-8 text-center text-xs text-faint">No monthly trajectory data yet.</p>
                ) : (
                  <div className="overflow-x-auto no-scrollbar">
                    <div className="flex h-44 min-w-[320px] items-end gap-2 sm:gap-2.5 pt-4">
                      {monthly.map((m, i) => {
                        const pct = Math.min(100, Math.round(m.percentage ?? m.rate ?? 0));
                        const tot = m.total ?? 0;
                        return (
                          <div key={m.month || m.label || i} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 min-w-[34px]">
                            <span className="font-mono text-[10px] text-mid">{tot > 0 ? `${pct}%` : 'â€”'}</span>
                            <div className="flex w-full flex-1 items-end">
                              <div
                                className="w-full rounded-t-[4px] bg-gradient-to-t from-accent/70 to-accent transition-all duration-500"
                                style={{ height: `${tot > 0 ? Math.max(8, pct) : 4}%`, opacity: tot > 0 ? 1 : 0.2 }}
                              />
                            </div>
                            <span className="font-mono text-[10.5px] text-faint">{m.month || m.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </Card>
            </div>
          </>
        )}
      </MotionPage>
    </DashboardLayout>
  );
}
