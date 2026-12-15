'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { MotionPage } from '@/lib/motion';
import { CalendarDays, RefreshCw, AlertCircle, CheckCircle2, XCircle, Clock, Sun, CalendarCheck2, Minus } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/lib/api';
import type { HeatmapDay } from '@/lib/types';
import { useStudentHeatmapQuery } from '../attendance.queries';

const STATUS_STYLE: Record<string, { cls: string; label: string; icon: React.ReactNode }> = {
  present: { cls: 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200', label: 'Present', icon: <CheckCircle2 className="h-3 w-3 text-emerald-400" /> },
  late: { cls: 'bg-amber-500/20 border-amber-500/40 text-amber-200', label: 'Late', icon: <Clock className="h-3 w-3 text-amber-400" /> },
  absent: { cls: 'bg-red-500/20 border-red-500/40 text-red-200', label: 'Absent', icon: <XCircle className="h-3 w-3 text-red-400" /> },
  approved_leave: { cls: 'bg-accent2/20 border-accent2/40 text-accent2', label: 'Approved Leave', icon: <CalendarCheck2 className="h-3 w-3 text-accent2" /> },
  holiday: { cls: 'bg-accent/20 border-accent/40 text-accent', label: 'Holiday', icon: <Sun className="h-3 w-3 text-accent" /> },
  non_teaching: { cls: 'bg-white/[0.02] border-white/[0.06] text-faint', label: 'Non-Teaching Day', icon: <Minus className="h-3 w-3 text-faint" /> },
  unrecorded: { cls: 'bg-white/[0.03] border-white/[0.06] text-faint', label: 'No Class Logged', icon: <Minus className="h-3 w-3 text-faint/60" /> },
};

export function StudentHeatmapView() {
  const { user } = useAuth();
  const [days, setDays] = useState(30);
  const [selectedDay, setSelectedDay] = useState<HeatmapDay | null>(null);
  const { data, isLoading: loading, error: queryError, refetch } = useStudentHeatmapQuery(user?.email, days);

  const heatmap: HeatmapDay[] = data && Array.isArray(data.heatmap) ? data.heatmap : [];
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load attendance heatmap.') : '';

  const total = heatmap.reduce((a, d) => a + d.count, 0);
  const activeDays = heatmap.filter((d) => d.count > 0).length;
  const holidayCount = heatmap.filter((d) => d.day_status === 'holiday').length;
  const leaveCount = heatmap.filter((d) => d.day_status === 'approved_leave').length;

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Attendance Calendar"
          title="Attendance Heatmap"
          subtitle={`Daily attendance status matrix across the last ${days} days. Holidays and non-teaching days are never marked absent.`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {[30, 60, 90, 365].map((d) => (
                <button
                  key={d}
                  onClick={() => setDays(d)}
                  className={`chip-bytune h-8 px-3 text-xs ${days === d ? 'chip-bytune-active' : ''}`}
                >
                  {d === 365 ? '1 Year' : `${d}d`}
                </button>
              ))}
            </div>
          }
        />

        {error && (
          <Card className="mb-6 border-red-500/30 bg-red-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-200">
              <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 text-red-400" /> {error}</span>
              <Button variant="secondary" onClick={() => refetch()} className="h-8 px-3 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          </Card>
        )}

        <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Card className="p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-faint">Check-ins ({days}d)</p>
            <p className="mt-2 font-display text-2xl font-semibold text-hi">{total}</p>
          </Card>
          <Card className="p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-faint">Active Present Days</p>
            <p className="mt-2 font-display text-2xl font-semibold text-emerald-400">{activeDays}</p>
          </Card>
          <Card className="p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-faint">Holidays</p>
            <p className="mt-2 font-display text-2xl font-semibold text-accent">{holidayCount}</p>
          </Card>
          <Card className="p-5">
            <p className="font-mono text-[11px] uppercase tracking-wider text-faint">Approved Leave Days</p>
            <p className="mt-2 font-display text-2xl font-semibold text-accent2">{leaveCount}</p>
          </Card>
        </div>

        <Card className="p-6">
          <CardHeader
            icon={<CalendarDays className="h-5 w-5 text-accent" />}
            title={`${days === 365 ? 'Yearly' : `Last ${days} Days`} Attendance Matrix`}
            subtitle="Accessible colour + icon status indicators â€” click any day to inspect details"
          />

          <div className="mb-5 flex flex-wrap gap-3 text-[11px] font-mono">
            {Object.entries(STATUS_STYLE).map(([key, cfg]) => (
              <span key={key} className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/[0.08] bg-white/[0.02] px-2.5 py-1 text-mid">
                {cfg.icon}
                <span>{cfg.label}</span>
              </span>
            ))}
          </div>

          {loading ? (
            <p className="py-10 text-center font-mono text-xs text-faint">Loading heatmap activityâ€¦</p>
          ) : (
            <>
              <div className={`grid gap-2 ${days === 365 ? 'grid-cols-7 sm:grid-cols-14 md:grid-cols-20' : 'grid-cols-5 sm:grid-cols-10 sm:gap-2.5'}`}>
                {heatmap.map((d) => {
                  const st = d.day_status || (d.count > 0 ? 'present' : 'unrecorded');
                  const cfg = STATUS_STYLE[st] || STATUS_STYLE.unrecorded;
                  const isSelected = selectedDay?.date === d.date;
                  return (
                    <button
                      key={d.date}
                      type="button"
                      onClick={() => setSelectedDay(d)}
                      aria-label={`${d.date} (${d.day}): ${cfg.label}, ${d.count} check-in(s)`}
                      title={`${d.date} (${d.day}): ${cfg.label}${d.holiday_title ? ` â€” ${d.holiday_title}` : ''} (${d.count} check-in)`}
                      className={`flex aspect-square flex-col items-center justify-center rounded-[6px] border text-xs transition-transform hover:scale-105 cursor-pointer ${
                        isSelected ? 'ring-2 ring-accent border-accent' : ''
                      } ${cfg.cls}`}
                    >
                      {days === 365 ? (
                        cfg.icon
                      ) : (
                        <>
                          <div className="flex items-center gap-1">
                            {cfg.icon}
                            <span className="font-mono text-[10.5px] font-semibold">{d.count}</span>
                          </div>
                          <span className="font-mono text-[9px] opacity-80">{d.date.slice(5)}</span>
                        </>
                      )}
                    </button>
                  );
                })}
              </div>

              {selectedDay && (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-white/[0.1] bg-white/[0.03] px-4 py-3 text-xs">
                  <div className="space-y-0.5">
                    <p className="font-mono font-semibold text-hi">
                      {selectedDay.date} ({selectedDay.day})
                    </p>
                    <p className="text-mid">
                      Status: {(STATUS_STYLE[selectedDay.day_status || 'unrecorded'] || STATUS_STYLE.unrecorded).label}
                      {selectedDay.holiday_title ? ` Â· ${selectedDay.holiday_title}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge tone="purple">{selectedDay.count} check-in{selectedDay.count === 1 ? '' : 's'}</Badge>
                    <Link href="/student/attendance" className="text-xs font-semibold text-accent hover:underline">
                      Open History â†’
                    </Link>
                  </div>
                </div>
              )}
            </>
          )}
        </Card>
      </MotionPage>
    </DashboardLayout>
  );
}
