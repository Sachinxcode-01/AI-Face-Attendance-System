'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { openNexaWithPrompt } from '@/features/student/nexa/nexaContext';
import {
  BookOpen,
  UserRound,
  Calculator,
  History,
  CalendarDays,
  FileDown,
  Bot,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';

export function StudentSubjectsView() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialSubject = searchParams.get('subject');
  const initialFilter = searchParams.get('filter') === 'shortage' ? 'shortage' : 'all';

  const [filterMode, setFilterMode] = useState<'all' | 'shortage' | 'eligible'>(initialFilter);
  const [selectedSubject, setSelectedSubject] = useState<any | null>(null);
  const [downloadingSub, setDownloadingSub] = useState<string | null>(null);

  const { data, isLoading, error: queryError, refetch } = useQuery({
    queryKey: studentKeys.subjects(user?.email),
    queryFn: ({ signal }) => api.student.subjects(signal),
    enabled: Boolean(user?.email),
    staleTime: 30_000,
    select: (res) => res?.data,
  });

  const subjects: any[] = useMemo(() => (Array.isArray(data?.subjects) ? data.subjects : []), [data]);

  useEffect(() => {
    if (initialSubject && subjects.length > 0) {
      const found = subjects.find((s) => s.subject_name.toLowerCase() === initialSubject.toLowerCase());
      if (found) setSelectedSubject(found);
    }
  }, [initialSubject, subjects]);

  const filtered = useMemo(() => {
    if (filterMode === 'shortage') return subjects.filter((s) => s.has_records && !s.eligible);
    if (filterMode === 'eligible') return subjects.filter((s) => !s.has_records || s.eligible);
    return subjects;
  }, [subjects, filterMode]);

  const handleDownloadSubjectReport = async (subjectName: string) => {
    setDownloadingSub(subjectName);
    try {
      const created = await api.student.reports.create({
        report_type: 'subject',
        format: 'csv',
        filters: { subject: subjectName },
      });
      const jobId = created?.data?.job?.id;
      if (jobId) {
        await api.student.reports.download(jobId, 'csv');
      }
    } finally {
      setDownloadingSub(null);
    }
  };

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load registered subjects.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Academics Â· Courses"
          title="My Registered Subjects"
          subtitle={
            data?.semester
              ? `${data.semester} Â· Institutional policy minimum: ${data.policy?.minPercentage ?? 75}%`
              : 'Authoritative subject enrolments, faculty assignments, attendance thresholds, and recovery plans.'
          }
          actions={
            <div className="flex flex-wrap gap-1.5 rounded-[8px] bg-white/[0.03] p-1 border border-white/[0.08]">
              {(
                [
                  ['all', `All (${subjects.length})`],
                  ['shortage', 'Below Threshold'],
                  ['eligible', 'On Track'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilterMode(k)}
                  className={`chip-bytune h-7 px-3 text-xs ${filterMode === k ? 'chip-bytune-active' : ''}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          }
        />

        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            <SkeletonCard />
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
        ) : filtered.length === 0 ? (
          <Card className="p-8">
            <EmptyState
              icon={<BookOpen className="h-6 w-6" />}
              title={filterMode === 'shortage' ? 'No subjects below threshold' : 'No registered subjects found'}
              body={
                filterMode === 'shortage'
                  ? 'All of your conducted subjects are currently meeting the institutional attendance threshold.'
                  : 'Your official subject registrations are managed by academic administration.'
              }
              action={
                filterMode !== 'all' ? (
                  <Button variant="secondary" onClick={() => setFilterMode('all')} className="min-h-0 h-8 px-3 text-xs">
                    Show All Subjects
                  </Button>
                ) : undefined
              }
            />
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((s) => {
              const isShort = s.has_records && !s.eligible;
              return (
                <Card key={s.id} className="p-5 flex flex-col justify-between gap-4 hover:border-accent/40 transition-all">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {s.subject_code && <Badge tone="neutral">{s.subject_code}</Badge>}
                          <Badge tone="purple">{s.subject_type || 'core'}</Badge>
                        </div>
                        <h3 className="mt-2 font-display text-base font-bold text-hi break-words">{s.subject_name}</h3>
                      </div>
                      {s.has_records ? (
                        <Badge tone={isShort ? 'danger' : 'success'}>
                          {isShort ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                          {s.percentage}%
                        </Badge>
                      ) : (
                        <Badge tone="neutral">No Classes</Badge>
                      )}
                    </div>

                    <p className="mt-2 flex items-center gap-1.5 text-xs text-mid">
                      <UserRound className="h-3.5 w-3.5 text-faint" />
                      <span className="truncate">{s.faculty_name}</span>
                    </p>

                    <div className="mt-4">
                      <div className="flex justify-between font-mono text-[11px] text-faint mb-1.5">
                        <span>{s.attended}/{s.conducted} conducted</span>
                        <span>Min {s.threshold}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            !s.has_records ? 'bg-white/20' : isShort ? 'bg-red-400' : 'bg-emerald-400'
                          }`}
                          style={{ width: `${s.has_records ? Math.min(100, s.percentage) : 0}%` }}
                        />
                      </div>
                    </div>

                    <p className="mt-3 text-xs text-mid leading-relaxed">{s.status_note}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-edge pt-3">
                    <Button variant="secondary" onClick={() => setSelectedSubject(s)} className="min-h-0 h-8 px-3 text-xs">
                      Subject Details
                    </Button>
                    <Link
                      href={`/student/calculator?subject=${encodeURIComponent(s.subject_name)}`}
                      className="btn-pill-glass min-h-0 h-8 px-3 text-xs flex items-center gap-1"
                    >
                      <Calculator className="h-3 w-3 text-accent" /> Plan
                    </Link>
                    <button
                      type="button"
                      onClick={() => openNexaWithPrompt(`Analyse my attendance and recovery strategy for ${s.subject_name}.`)}
                      className="chip-bytune h-8 px-2.5 text-xs flex items-center gap-1"
                      title="Ask Nexa about this subject"
                    >
                      <Bot className="h-3.5 w-3.5 text-accent" />
                    </button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <Modal open={Boolean(selectedSubject)} onClose={() => setSelectedSubject(null)} title={selectedSubject?.subject_name || 'Subject Details'} wide>
          {selectedSubject && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-[6px] border border-edge bg-surface/50 p-3">
                  <p className="font-mono text-[10px] uppercase text-faint">Attendance</p>
                  <p className="mt-1 font-display text-xl font-bold text-hi">{selectedSubject.has_records ? `${selectedSubject.percentage}%` : 'â€”'}</p>
                </div>
                <div className="rounded-[6px] border border-edge bg-surface/50 p-3">
                  <p className="font-mono text-[10px] uppercase text-faint">Attended</p>
                  <p className="mt-1 font-display text-xl font-bold text-hi">{selectedSubject.attended}/{selectedSubject.conducted}</p>
                </div>
                <div className="rounded-[6px] border border-edge bg-surface/50 p-3">
                  <p className="font-mono text-[10px] uppercase text-faint">Needed</p>
                  <p className="mt-1 font-display text-xl font-bold text-amber-300">{selectedSubject.classes_needed ?? 0}</p>
                </div>
                <div className="rounded-[6px] border border-edge bg-surface/50 p-3">
                  <p className="font-mono text-[10px] uppercase text-faint">Safe Margin</p>
                  <p className="mt-1 font-display text-xl font-bold text-emerald-400">{selectedSubject.allowable_absences ?? 0}</p>
                </div>
              </div>

              <div className="rounded-[6px] border border-edge bg-white/[0.02] p-4 text-xs text-mid space-y-1.5">
                <p><span className="font-semibold text-hi">Faculty:</span> {selectedSubject.faculty_name}</p>
                <p><span className="font-semibold text-hi">Term & Threshold:</span> {selectedSubject.semester} Â· {selectedSubject.threshold}% required</p>
                {selectedSubject.estimated_recovery_date && (
                  <p><span className="font-semibold text-hi">Estimated Recovery Date:</span> {selectedSubject.estimated_recovery_date}</p>
                )}
              </div>

              {Array.isArray(selectedSubject.scheduled_slots) && selectedSubject.scheduled_slots.length > 0 && (
                <div>
                  <h4 className="font-mono text-[11px] uppercase tracking-wider text-mid mb-2">Weekly Timetable Slots</h4>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {selectedSubject.scheduled_slots.map((sl: any) => (
                      <div key={sl.id} className="rounded-[6px] border border-edge bg-surface/40 p-3 text-xs">
                        <p className="font-semibold text-hi">{sl.day} Â· {sl.time}</p>
                        <p className="text-[11px] text-mid mt-0.5">{sl.room} Â· {sl.session_type}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2 border-t border-edge">
                <Link
                  href={`/student/attendance?subject=${encodeURIComponent(selectedSubject.subject_name)}`}
                  className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs flex items-center gap-1.5"
                >
                  <History className="h-3.5 w-3.5" /> View History
                </Link>
                <Link
                  href={`/student/calculator?subject=${encodeURIComponent(selectedSubject.subject_name)}`}
                  className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs flex items-center gap-1.5"
                >
                  <Calculator className="h-3.5 w-3.5" /> Calculate Recovery
                </Link>
                <Link
                  href="/student/timetable"
                  className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs flex items-center gap-1.5"
                >
                  <CalendarDays className="h-3.5 w-3.5" /> Timetable
                </Link>
                <Button
                  variant="secondary"
                  loading={downloadingSub === selectedSubject.subject_name}
                  onClick={() => handleDownloadSubjectReport(selectedSubject.subject_name)}
                  className="min-h-0 h-9 px-3.5 text-xs"
                >
                  <FileDown className="h-3.5 w-3.5" /> Export CSV
                </Button>
              </div>
            </div>
          )}
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}
