'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/lib/api';
import { openNexaWithPrompt } from '@/features/student/nexa/nexaContext';
import { useSimulateForecastMutation, useStudentAnalyticsQuery } from '@/features/student/analytics/analytics.queries';
import {
  Calculator,
  RotateCcw,
  Plus,
  Minus,
  Bot,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';

export function StudentCalculatorView() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialSubject = searchParams.get('subject') || 'overall';

  const [selectedSubject, setSelectedSubject] = useState<string>(initialSubject);
  const [target, setTarget] = useState<number>(75);
  const [attendUpcoming, setAttendUpcoming] = useState<number>(5);
  const [missUpcoming, setMissUpcoming] = useState<number>(0);

  const { data, isLoading, error: queryError, refetch } = useStudentAnalyticsQuery(user?.email, target);
  const simulateMut = useSimulateForecastMutation();

  useEffect(() => {
    const paramSub = searchParams.get('subject');
    if (paramSub) setSelectedSubject(paramSub);
  }, [searchParams]);

  useEffect(() => {
    if (data?.policy?.min_percentage && target === 75) {
      setTarget(Math.round(Number(data.policy.min_percentage)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.policy?.min_percentage]);

  const subjects: any[] = useMemo(() => (Array.isArray(data?.subjects) ? data.subjects : []), [data]);

  const activeScopeMetrics = useMemo(() => {
    if (!data) return null;
    if (selectedSubject === 'overall') {
      const attended = Number(data.total_present ?? 0);
      const conducted = Number(data.total_conducted ?? 0);
      const pct = data.has_records ? Number(data.overall_percentage ?? 0) : null;
      return {
        label: 'Overall Semester Attendance',
        attended,
        conducted,
        percentage: pct,
        classesNeeded: Number(data.forecast?.classes_needed ?? 0),
        allowableAbsences: Number(data.forecast?.allowable_absences ?? 0),
        remainingClasses: data.forecast?.remaining_classes ?? null,
        maxPossible: data.forecast?.max_possible_percentage ?? null,
        achievable: data.forecast?.achievable_before_semester_end ?? true,
        statusNote: data.forecast?.status_note || 'Live authoritative calculation.',
      };
    }
    const found = subjects.find((s) => s.subject.toLowerCase() === selectedSubject.toLowerCase());
    if (!found) return null;
    return {
      label: found.subject,
      attended: Number(found.attended ?? 0),
      conducted: Number(found.conducted ?? 0),
      percentage: found.has_records ? Number(found.percentage ?? 0) : null,
      classesNeeded: Number(found.classes_needed ?? 0),
      allowableAbsences: Number(found.allowable_absences ?? 0),
      remainingClasses: found.remaining_classes ?? null,
      maxPossible: found.max_possible_percentage ?? null,
      achievable: found.achievable_before_semester_end ?? true,
      statusNote: found.status_note || 'Subject policy projection.',
    };
  }, [data, selectedSubject, subjects]);

  useEffect(() => {
    if (!user?.email) return;
    simulateMut.mutate({
      target,
      attend_upcoming: attendUpcoming,
      miss_upcoming: missUpcoming,
      subject: selectedSubject === 'overall' ? undefined : selectedSubject,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.email, target, attendUpcoming, missUpcoming, selectedSubject]);

  const sim = simulateMut.data?.simulation;
  const simPct = sim?.currentPercentage;
  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load attendance metrics.') : '';

  const resetScenario = () => {
    setTarget(Math.round(Number(data?.policy?.min_percentage || 75)));
    setAttendUpcoming(5);
    setMissUpcoming(0);
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Attendance Planner"
          title="Intelligent Attendance Calculator"
          subtitle="Policy-aware target planner powered by the authoritative SmartFace forecast engine. Scenarios below are hypothetical and never alter official records."
          backTo="/student/analytics"
          backLabel="Back to Analytics"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={resetScenario} className="min-h-0 h-9 px-3.5 text-xs">
                <RotateCcw className="h-3.5 w-3.5" /> Reset Scenario
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  openNexaWithPrompt(
                    selectedSubject === 'overall'
                      ? `Explain my current attendance recovery plan for a ${target}% target.`
                      : `What is my exact attendance recovery plan for ${selectedSubject} with a ${target}% target?`
                  )
                }
                className="min-h-0 h-9 px-3.5 text-xs"
              >
                <Bot className="h-3.5 w-3.5 text-accent" /> Ask Nexa
              </Button>
            </div>
          }
        />

        {isLoading ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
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
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Controls */}
            <Card className="lg:col-span-5 p-6 space-y-5">
              <CardHeader
                title="Scenario Parameters"
                subtitle="Choose scope, target threshold, and upcoming attendance plan"
                right={<Badge tone="info">Simulation Only</Badge>}
              />

              <div>
                <label htmlFor="calc-subject" className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-2">
                  Planning Scope
                </label>
                <select
                  id="calc-subject"
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="input-bytune w-full text-sm"
                >
                  <option value="overall">Overall Semester Attendance</option>
                  {subjects.map((s) => (
                    <option key={s.subject} value={s.subject}>
                      {s.subject} ({s.attended}/{s.conducted})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="calc-target" className="font-mono text-[11px] uppercase tracking-wider text-mid">
                    Target Attendance
                  </label>
                  <span className="font-mono text-sm font-bold text-accent">{target}%</span>
                </div>
                <input
                  id="calc-target"
                  type="range"
                  min={50}
                  max={100}
                  step={1}
                  value={target}
                  onChange={(e) => setTarget(Number(e.target.value))}
                  className="w-full accent-[#8F8BFF] cursor-pointer"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[65, 75, 80, 85, 90, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setTarget(preset)}
                      className={`chip-bytune h-7 px-2.5 text-[11px] ${target === preset ? 'chip-bytune-active' : ''}`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="rounded-[6px] border border-edge bg-surface/50 p-3.5">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-mid">Attend Next</span>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-label="Decrease upcoming attended classes"
                      onClick={() => setAttendUpcoming((v) => Math.max(0, v - 1))}
                      className="grid h-8 w-8 place-items-center rounded-[6px] border border-edge bg-base text-hi hover:border-edge-strong"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-display text-xl font-bold text-hi">{attendUpcoming}</span>
                    <button
                      type="button"
                      aria-label="Increase upcoming attended classes"
                      onClick={() => setAttendUpcoming((v) => Math.min(200, v + 1))}
                      className="grid h-8 w-8 place-items-center rounded-[6px] border border-edge bg-base text-hi hover:border-edge-strong"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="rounded-[6px] border border-edge bg-surface/50 p-3.5">
                  <span className="block font-mono text-[10px] uppercase tracking-wider text-mid">Miss Next</span>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-label="Decrease upcoming missed classes"
                      onClick={() => setMissUpcoming((v) => Math.max(0, v - 1))}
                      className="grid h-8 w-8 place-items-center rounded-[6px] border border-edge bg-base text-hi hover:border-edge-strong"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-display text-xl font-bold text-hi">{missUpcoming}</span>
                    <button
                      type="button"
                      aria-label="Increase upcoming missed classes"
                      onClick={() => setMissUpcoming((v) => Math.min(200, v + 1))}
                      className="grid h-8 w-8 place-items-center rounded-[6px] border border-edge bg-base text-hi hover:border-edge-strong"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {data?.policy && (
                <div className="rounded-[6px] border border-edge bg-white/[0.02] p-3.5 text-xs text-mid space-y-1">
                  <p className="font-semibold text-hi">Institutional Policy Applied</p>
                  <p>Minimum eligibility: {data.policy.min_percentage}% Â· Approved leave treatment: {data.policy.approved_leave_policy || 'Tracked per institution policy'}.</p>
                </div>
              )}
            </Card>

            {/* Right Results Comparison */}
            <div className="lg:col-span-7 space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Card className="p-5 flex flex-col items-center text-center">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-faint mb-3">
                    Current Official Status
                  </span>
                  <ProgressRing
                    percentage={activeScopeMetrics?.percentage ?? 0}
                    size={122}
                    stroke={10}
                    color="#6FD8FF"
                    label="official"
                  />
                  <p className="mt-3 font-display text-base font-semibold text-hi">
                    {activeScopeMetrics?.conducted
                      ? `${activeScopeMetrics.percentage}% (${activeScopeMetrics.attended}/${activeScopeMetrics.conducted})`
                      : 'No Classes Conducted'}
                  </p>
                  <p className="mt-1 text-xs text-mid">{activeScopeMetrics?.statusNote}</p>
                </Card>

                <Card className="p-5 flex flex-col items-center text-center border-accent/30 bg-accent/[0.04]">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-accent mb-3">
                    Simulated Projection
                  </span>
                  <ProgressRing
                    percentage={simPct ?? 0}
                    size={122}
                    stroke={10}
                    color={sim?.eligible ? '#4ade80' : '#f59e0b'}
                    label="simulated"
                  />
                  <p className="mt-3 font-display text-base font-semibold text-hi">
                    {sim
                      ? `${simPct ?? 0}% (${sim.attended}/${sim.conducted})`
                      : 'Calculatingâ€¦'}
                  </p>
                  <p className="mt-1 text-xs text-mid">
                    {sim?.statusNote || 'Adjust controls to run server forecast.'}
                  </p>
                </Card>
              </div>

              <Card className="p-6">
                <CardHeader
                  title="Target Recovery & Buffer Breakdown"
                  subtitle={activeScopeMetrics?.label || 'Scenario summary'}
                  right={
                    sim?.eligible ? (
                      <Badge tone="success">
                        <CheckCircle2 className="h-3 w-3 mr-1 inline" /> Eligible at {target}%
                      </Badge>
                    ) : (
                      <Badge tone="warning">
                        <AlertTriangle className="h-3 w-3 mr-1 inline" /> Below {target}%
                      </Badge>
                    )
                  }
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-[6px] border border-edge bg-surface/50 p-4">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Consecutive Needed</p>
                    <p className="mt-1.5 font-display text-2xl font-bold text-hi">
                      {activeScopeMetrics?.classesNeeded ?? 0}
                    </p>
                    <p className="text-[11px] text-mid mt-0.5">To reach {target}% right now</p>
                  </div>
                  <div className="rounded-[6px] border border-edge bg-surface/50 p-4">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Allowable Absences</p>
                    <p className="mt-1.5 font-display text-2xl font-bold text-emerald-400">
                      {activeScopeMetrics?.allowableAbsences ?? 0}
                    </p>
                    <p className="text-[11px] text-mid mt-0.5">Current safe margin</p>
                  </div>
                  <div className="rounded-[6px] border border-edge bg-surface/50 p-4">
                    <p className="font-mono text-[10px] uppercase tracking-wider text-faint">Remaining Term Classes</p>
                    <p className="mt-1.5 font-display text-2xl font-bold text-hi">
                      {activeScopeMetrics?.remainingClasses ?? 'â€”'}
                    </p>
                    <p className="text-[11px] text-mid mt-0.5">
                      {activeScopeMetrics?.maxPossible !== null && activeScopeMetrics?.maxPossible !== undefined
                        ? `Max achievable: ${activeScopeMetrics.maxPossible}%`
                        : 'Term schedule end estimate'}
                    </p>
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-edge pt-4">
                  <p className="text-xs text-mid flex items-center gap-1.5">
                    <Calculator className="h-3.5 w-3.5 text-accent" />
                    Need to check upcoming sessions before planning leave?
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link href="/student/timetable" className="btn-pill-glass min-h-0 h-8 px-3 text-xs flex items-center gap-1">
                      View Timetable <ArrowRight className="h-3 w-3" />
                    </Link>
                    <Link href="/student/leave/apply" className="btn-pill-accent min-h-0 h-8 px-3 text-xs font-semibold flex items-center gap-1">
                      Apply for Leave
                    </Link>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        )}
      </MotionPage>
    </DashboardLayout>
  );
}
