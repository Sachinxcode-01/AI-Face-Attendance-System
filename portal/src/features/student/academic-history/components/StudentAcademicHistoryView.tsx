'use client';

import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { GraduationCap, FileDown, Lock, RefreshCw } from 'lucide-react';

export function StudentAcademicHistoryView() {
  const { user } = useAuth();
  const [selectedSemester, setSelectedSemester] = useState<string>('all');
  const [downloading, setDownloading] = useState(false);

  const { data, isLoading, error: queryError, refetch } = useQuery({
    queryKey: studentKeys.academicHistory(user?.email),
    queryFn: ({ signal }) => api.student.academicHistory(signal),
    enabled: Boolean(user?.email),
    staleTime: 60_000,
    select: (res) => res?.data,
  });

  const enrolments: any[] = useMemo(() => data?.enrolments || [], [data]);
  const semSummaries: any[] = useMemo(() => data?.attendance_by_semester || [], [data]);
  const sectionHistory: any[] = useMemo(() => data?.section_history || [], [data]);
  const progressions: any[] = useMemo(() => data?.progressions || [], [data]);

  const termOptions = useMemo(() => {
    const keys = new Set<string>();
    enrolments.forEach((e) => keys.add(`Sem ${e.semester_number}`));
    semSummaries.forEach((s) => keys.add(s.semester));
    return [...keys];
  }, [enrolments, semSummaries]);

  const filteredEnrolments = useMemo(
    () => (selectedSemester === 'all' ? enrolments : enrolments.filter((e) => `Sem ${e.semester_number}` === selectedSemester)),
    [enrolments, selectedSemester]
  );

  const handleDownloadRecord = async () => {
    setDownloading(true);
    try {
      const created = await api.student.reports.create({
        report_type: 'historical',
        format: 'csv',
        filters: selectedSemester !== 'all' ? { semester: selectedSemester } : {},
      });
      if (created?.data?.job?.id) {
        await api.student.reports.download(created.data.job.id, 'csv');
      }
    } finally {
      setDownloading(false);
    }
  };

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load academic history.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Academics Â· Records"
          title="Academic History"
          subtitle="Read-only historical record of term enrolments, section assignments, semester promotions, and attendance summaries."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter academic term"
                value={selectedSemester}
                onChange={(e) => setSelectedSemester(e.target.value)}
                className="input-bytune h-9 px-3 text-xs"
              >
                <option value="all">All Academic Terms</option>
                {termOptions.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <Button variant="secondary" loading={downloading} onClick={handleDownloadRecord} className="min-h-0 h-9 px-3.5 text-xs">
                <FileDown className="h-3.5 w-3.5" /> Download Authorised Record
              </Button>
            </div>
          }
        />

        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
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
        ) : !data ? null : (
          <div className="space-y-6">
            <Card className="p-5">
              <CardHeader
                title="Official Institutional Context"
                subtitle="Managed exclusively by academic administration"
                right={<Badge tone="neutral"><Lock className="h-3 w-3 mr-1" /> Read-only</Badge>}
              />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                <div><span className="text-faint block font-mono text-[10px] uppercase">Programme</span><span className="font-semibold text-hi">{data.student?.programme || 'â€”'}</span></div>
                <div><span className="text-faint block font-mono text-[10px] uppercase">Department</span><span className="font-semibold text-hi">{data.student?.department || 'â€”'}</span></div>
                <div><span className="text-faint block font-mono text-[10px] uppercase">Current Term</span><span className="font-semibold text-hi">{data.student?.current_semester || 'â€”'}</span></div>
                <div><span className="text-faint block font-mono text-[10px] uppercase">Completion</span><span className="font-semibold text-hi">{data.completion?.status || 'In Progress'}</span></div>
              </div>
            </Card>

            <Card className="p-6">
              <CardHeader title="Attendance Summary by Semester" subtitle="Preserved term attendance totals" />
              {semSummaries.length === 0 ? (
                <p className="text-xs text-mid">No semester attendance records yet.</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {semSummaries.map((s) => (
                    <div key={s.semester} className="rounded-[6px] border border-edge bg-surface/50 p-4">
                      <div className="flex items-center justify-between">
                        <span className="font-display text-sm font-semibold text-hi">{s.semester}</span>
                        <Badge tone={s.percentage >= 75 ? 'success' : 'warning'}>{s.percentage}%</Badge>
                      </div>
                      <p className="mt-2 font-mono text-xs text-mid">{s.attended}/{s.conducted} classes attended Â· {s.excused} excused</p>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-6">
                <CardHeader title="Term Enrolments & Registered Subjects" subtitle="Preserved academic registrations" />
                {filteredEnrolments.length === 0 ? (
                  <EmptyState
                    icon={<GraduationCap className="h-6 w-6" />}
                    title="No formal enrolment records yet"
                    body="Historical term enrolments appear as terms are recorded by administration."
                  />
                ) : (
                  <div className="space-y-3">
                    {filteredEnrolments.map((enr) => (
                      <div key={enr.id} className="rounded-[6px] border border-edge bg-surface/50 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-semibold text-hi">Semester {enr.semester_number} Â· {enr.academic_year}</span>
                          <Badge tone={enr.status === 'active' ? 'success' : 'neutral'}>{enr.status}</Badge>
                        </div>
                        {enr.subjects?.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {enr.subjects.map((sub: any) => (
                              <span key={sub.id} className="chip-bytune px-2 py-0.5 text-[10px]">
                                {sub.subject_name}{sub.subject_code ? ` (${sub.subject_code})` : ''}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-6">
                <CardHeader title="Section & Progression Audit" subtitle="Official section assignments and term promotions" />
                <div className="space-y-3">
                  {sectionHistory.length === 0 && progressions.length === 0 ? (
                    <p className="text-xs text-mid">No historical section transfers or semester promotions logged yet.</p>
                  ) : (
                    <>
                      {sectionHistory.map((sa) => (
                        <div key={sa.id} className="rounded-[6px] border border-edge bg-surface/40 p-3 text-xs">
                          <div className="flex justify-between">
                            <span className="font-semibold text-hi">Section {sa.section_name}</span>
                            <Badge tone="neutral">{sa.status}</Badge>
                          </div>
                          <p className="text-mid mt-0.5">{sa.reason || 'Administrative assignment'}</p>
                        </div>
                      ))}
                      {progressions.map((pr) => (
                        <div key={pr.id} className="rounded-[6px] border border-edge bg-surface/40 p-3 text-xs">
                          <div className="flex justify-between">
                            <span className="font-semibold text-hi">Promoted: Sem {pr.from_semester} â†’ Sem {pr.to_semester}</span>
                            <Badge tone="info">{pr.status}</Badge>
                          </div>
                          <p className="text-faint font-mono text-[10.5px] mt-0.5">{pr.target_academic_year}</p>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}
      </MotionPage>
    </DashboardLayout>
  );
}
