'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge, statusTone } from '@/components/ui/Badge';
import { ProgressRing } from '@/components/ui/ProgressRing';
import { SkeletonCard, SkeletonChart } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { MotionPage, MotionStagger, MotionItem, AnimatedNumber } from '@/lib/motion';
import { openNexaWithPrompt } from '@/features/student/nexa/nexaContext';
import {
  Flame,
  CheckCircle2,
  Clock,
  TrendingUp,
  UserCheck,
  Sparkles,
  Bot,
  CalendarDays,
  MapPin,
  ArrowRight,
  ScanFace,
  QrCode,
  RefreshCw,
  AlertTriangle,
  BellRing,
  FileCheck2,
  WifiOff,
  Calculator,
  IdCard,
  FileSpreadsheet,
  MessageSquareWarning,
  Megaphone,
  BookOpen,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, api } from '@/lib/api';
import { useStudentDashboardQuery } from '../dashboard.queries';

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

export function StudentDashboardView() {
  const { user } = useAuth();
  const [isOnline, setIsOnline] = useState(true);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const {
    data: dashboardStats,
    isLoading: loading,
    isFetching: refreshing,
    error: queryError,
    refetch,
  } = useStudentDashboardQuery(user?.email);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!user?.email) return;
    let cancelled = false;
    api.student
      .announcements()
      .then((res) => {
        if (!cancelled && Array.isArray(res?.data?.announcements)) {
          setAnnouncements(res.data.announcements.slice(0, 3));
        }
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [user?.email]);

  const error = queryError
    ? queryError instanceof ApiError
      ? queryError.message
      : 'Failed to synchronize dashboard data.'
    : '';

  const studentMeta = dashboardStats?.student;
  const profileName = studentMeta?.name || user?.name || user?.email?.split('@')[0] || 'Student';
  const streakCount = dashboardStats?.streak ?? null;
  const conducted = dashboardStats?.total_conducted ?? 0;
  const attended = dashboardStats?.total_present ?? 0;
  const missed = dashboardStats?.total_missed ?? 0;
  const attendancePercentage = conducted > 0 ? dashboardStats?.overall_attendance : null;
  const minThreshold = dashboardStats?.policy?.minPercentage ?? 75;
  const studentRoll = studentMeta?.student_id || studentMeta?.roll_number || user?.rollNo || null;
  const studentDept = studentMeta?.department || user?.department || null;
  const studentProgramme = studentMeta?.course || user?.course || null;
  const semesterLabel = studentMeta?.semester || dashboardStats?.policy?.currentSemester || null;
  const sectionLabel = studentMeta?.section || user?.section || null;
  const academicYear = studentMeta?.academic_year || dashboardStats?.policy?.academicYear || null;
  const institutionName = studentMeta?.college || user?.college || 'SmartFace Campus';

  const todaySlots: any[] = Array.isArray(dashboardStats?.today_classes) ? dashboardStats.today_classes : [];
  const upcomingSlots: any[] = Array.isArray(dashboardStats?.upcoming_classes) ? dashboardStats.upcoming_classes : [];
  const subjectsList: any[] = Array.isArray(dashboardStats?.subjects) ? dashboardStats.subjects : [];
  const recentLogs: any[] = Array.isArray(dashboardStats?.recent_logs) ? dashboardStats.recent_logs : [];
  const weeklyTrends: any[] = Array.isArray(dashboardStats?.weekly_trends) ? dashboardStats.weekly_trends : [];
  const activeSessions: any[] = Array.isArray(dashboardStats?.active_sessions) ? dashboardStats.active_sessions : [];
  const counts = dashboardStats?.counts || { pending_leaves: 0, pending_disputes: 0, unread_notifications: 0 };
  const forecast = dashboardStats?.forecast;
  const risk = dashboardStats?.risk;
  const bioAcc = dashboardStats?.biometric_accuracy;

  const belowThresholdSubjects = subjectsList.filter((s) => (s.conducted ?? 0) > 0 && (s.percentage ?? 0) < minThreshold);
  const nextUpcoming = upcomingSlots[0] || null;
  const todayFormatted = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
  const standingValue = dashboardStats?.standing || (conducted === 0 ? 'No Records' : 'Unavailable');
  const projectionPct = forecast?.maxPossiblePercentage ?? attendancePercentage ?? 0;
  const weeklyMax = Math.max(...weeklyTrends.map((w) => w.total || 0), 1);

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker={institutionName}
          title={`${getGreeting()}, ${profileName.split(' ')[0]}`}
          subtitle={`${todayFormatted} Â· ${[studentProgramme, studentDept, semesterLabel, sectionLabel ? `Sec ${sectionLabel}` : null].filter(Boolean).join(' Â· ') || 'Academic Command Centre'}`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {!isOnline && (
                <Badge tone="danger">
                  <WifiOff className="h-3 w-3" /> Offline
                </Badge>
              )}
              <Button variant="secondary" onClick={() => refetch()} loading={refreshing} className="h-9 px-3.5 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Sync
              </Button>
              <Link href="/student/checkin" className="btn-pill-accent text-[#050507] font-semibold flex items-center gap-2 min-h-0 h-9 px-4 text-xs">
                <ScanFace className="h-4 w-4" /> Mark Attendance
              </Link>
            </div>
          }
        />

        {error && (
          <Card className="mb-6 border-red-500/30 bg-red-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs text-red-200">
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
                <span>{error}</span>
              </div>
              <Button variant="secondary" onClick={() => refetch()} className="h-8 px-3 text-xs">
                Retry
              </Button>
            </div>
          </Card>
        )}

        {/* Active Session / Next Class Banner */}
        <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card elevated className="lg:col-span-2 p-5 sm:p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-mid">
                  <span className="rounded-[6px] border border-white/10 bg-white/[0.04] px-2.5 py-0.5">
                    ID: {studentRoll ?? 'Not Assigned'}
                  </span>
                  {academicYear && (
                    <span className="rounded-[6px] border border-white/10 bg-white/[0.04] px-2.5 py-0.5">
                      AY {academicYear}
                    </span>
                  )}
                  {activeSessions.length > 0 && (
                    <Badge tone="success" pulse>
                      {activeSessions.length} Live Session{activeSessions.length === 1 ? '' : 's'}
                    </Badge>
                  )}
                </div>

                {activeSessions.length > 0 ? (
                  <>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-hi">
                      Active Check-in: {activeSessions[0].subject}
                    </h2>
                    <p className="text-xs text-mid">
                      Room {activeSessions[0].room || 'Campus'} Â· Methods:{' '}
                      {(activeSessions[0].verification_methods || ['qr', 'face']).join(', ').toUpperCase()}
                    </p>
                  </>
                ) : nextUpcoming ? (
                  <>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-hi">
                      Next Class: {nextUpcoming.subject}
                    </h2>
                    <p className="text-xs text-mid">
                      {nextUpcoming.time} Â· {nextUpcoming.room} Â· {nextUpcoming.professor}
                      {nextUpcoming.minutes_until_start != null ? ` (starts in ${nextUpcoming.minutes_until_start} min)` : ''}
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-hi">
                      {dashboardStats?.today_status?.is_holiday
                        ? 'Institutional Holiday Today'
                        : conducted === 0
                          ? 'Ready for Your First Session'
                          : 'All Scheduled Classes Complete'}
                    </h2>
                    <p className="text-xs text-mid">
                      {dashboardStats?.last_synced_at
                        ? `Last synced ${new Date(dashboardStats.last_synced_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                        : 'Live backend telemetry active'}
                    </p>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Link
                  href="/student/checkin"
                  className="btn-pill-white min-h-0 h-9 px-4 text-xs font-semibold flex items-center gap-1.5"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  {activeSessions.length > 0 ? 'Check In Now' : 'Open Scanner'}
                </Link>
                <Link href="/student/timetable" className="chip-bytune h-9 px-3.5 text-xs">
                  Timetable
                </Link>
              </div>
            </div>
          </Card>

          {/* Actionable Streak Card */}
          <Link href="/student/streaks" className="block group">
            <Card className="h-full p-5 sm:p-6 flex items-center justify-between gap-4 border-amber-500/20 bg-gradient-to-br from-amber-500/[0.08] via-surface to-surface group-hover:border-amber-500/40 transition-colors">
              <div className="min-w-0">
                <p className="font-mono text-[10.5px] uppercase tracking-wider text-amber-300/90">Attendance Streak</p>
                <p className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-hi">
                  {streakCount !== null ? <><AnimatedNumber value={streakCount} /> Days</> : 'â€”'}
                </p>
                <p className="mt-1 text-xs text-faint group-hover:text-mid transition-colors">
                  View milestones &amp; policy â†’
                </p>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-tr from-amber-500 to-orange-500 text-white shadow-lg shadow-orange-500/25">
                <Flame className="h-6 w-6" />
              </div>
            </Card>
          </Link>
        </div>

        {/* KPI Grid (Every card actionable) */}
        {loading ? (
          <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        ) : (
          <MotionStagger className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MotionItem>
              <Link href={belowThresholdSubjects.length > 0 ? '/student/subjects?filter=shortage' : '/student/analytics'} className="block group">
                <Card className="p-5 group-hover:border-accent/40 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Overall Attendance</span>
                    <TrendingUp className={`h-4 w-4 ${attendancePercentage === null ? 'text-mid' : attendancePercentage >= minThreshold ? 'text-spotify' : 'text-red-400'}`} />
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2.5">
                    <span className="font-display text-2xl sm:text-3xl font-bold text-hi">
                      {attendancePercentage !== null ? <AnimatedNumber value={attendancePercentage} decimals={1} suffix="%" /> : 'â€”'}
                    </span>
                    <Badge tone={attendancePercentage === null ? 'neutral' : attendancePercentage >= minThreshold ? 'success' : 'danger'}>
                      {attendancePercentage !== null ? (attendancePercentage >= minThreshold ? 'Eligible' : 'Shortage') : '0 Conducted'}
                    </Badge>
                  </div>
                  <p className="mt-2 font-mono text-[11px] text-faint">
                    Target {minThreshold}% Â· {belowThresholdSubjects.length} subject{belowThresholdSubjects.length === 1 ? '' : 's'} below threshold
                  </p>
                </Card>
              </Link>
            </MotionItem>

            <MotionItem>
              <Link href="/student/attendance" className="block group">
                <Card className="p-5 group-hover:border-accent/40 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Classes Attended</span>
                    <UserCheck className="h-4 w-4 text-accent" />
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="font-display text-2xl sm:text-3xl font-bold text-hi">
                      {dashboardStats ? <AnimatedNumber value={attended} /> : 'â€”'}
                    </span>
                    <span className="font-mono text-xs text-mid">/ {conducted} conducted</span>
                  </div>
                  <p className="mt-2 font-mono text-[11px] text-faint">
                    {missed} missed Â· Today {dashboardStats?.today_status?.attended_count ?? 0}/{dashboardStats?.today_status?.scheduled_count ?? 0} logged
                  </p>
                </Card>
              </Link>
            </MotionItem>

            <MotionItem>
              <Link href="/student/checkin" className="block group">
                <Card className="p-5 group-hover:border-accent/40 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Biometric Readiness</span>
                    <Sparkles className="h-4 w-4 text-accent2" />
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="font-display text-2xl sm:text-3xl font-bold text-hi">
                      {bioAcc != null ? `${bioAcc}%` : studentMeta?.biometric_registered ? 'Ready' : 'Pending'}
                    </span>
                    <Badge tone={studentMeta?.biometric_registered ? 'success' : 'warning'}>
                      {studentMeta?.biometric_registered ? 'ArcFace Enrolled' : 'Optional'}
                    </Badge>
                  </div>
                  <p className="mt-2 font-mono text-[11px] text-faint">
                    {studentMeta?.biometric_registered ? 'Encrypted 512-D template active' : 'QR check-in available anytime'}
                  </p>
                </Card>
              </Link>
            </MotionItem>

            <MotionItem>
              <Link href="/student/calculator" className="block group">
                <Card className="p-5 group-hover:border-accent/40 transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider text-faint">Academic Standing</span>
                    <Calculator className="h-4 w-4 text-amber" />
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2">
                    <span className="font-display text-2xl sm:text-3xl font-bold text-hi">{standingValue}</span>
                    <Badge tone={!risk || risk.riskLevel === 'Safe' ? 'success' : risk.riskLevel === 'Critical shortage' ? 'danger' : 'warning'}>
                      {risk?.riskLevel || 'Evaluated'}
                    </Badge>
                  </div>
                  <p className="mt-2 font-mono text-[11px] text-faint">
                    {forecast?.classesNeeded && forecast.classesNeeded > 0
                      ? `Need ${forecast.classesNeeded} consecutive for ${minThreshold}%`
                      : `Buffer: ${forecast?.allowableAbsences ?? 0} safe absence(s)`}
                  </p>
                </Card>
              </Link>
            </MotionItem>
          </MotionStagger>
        )}

        {/* Pending Items & Alerts Bar */}
        {!loading && dashboardStats && (
          <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Link href="/student/notifications" className="flex items-center justify-between rounded-[8px] border border-white/[0.08] bg-white/[0.02] px-4 py-3 hover:border-accent/40 transition-colors">
              <span className="flex items-center gap-2 text-xs font-medium text-hi">
                <BellRing className="h-4 w-4 text-accent" /> Unread Notifications
              </span>
              <Badge tone={counts.unread_notifications > 0 ? 'warning' : 'neutral'}>{counts.unread_notifications}</Badge>
            </Link>
            <Link href="/student/leave" className="flex items-center justify-between rounded-[8px] border border-white/[0.08] bg-white/[0.02] px-4 py-3 hover:border-accent/40 transition-colors">
              <span className="flex items-center gap-2 text-xs font-medium text-hi">
                <FileCheck2 className="h-4 w-4 text-accent2" /> Pending Leave Requests
              </span>
              <Badge tone={counts.pending_leaves > 0 ? 'info' : 'neutral'}>{counts.pending_leaves}</Badge>
            </Link>
            <Link href="/student/corrections" className="flex items-center justify-between rounded-[8px] border border-white/[0.08] bg-white/[0.02] px-4 py-3 hover:border-accent/40 transition-colors">
              <span className="flex items-center gap-2 text-xs font-medium text-hi">
                <MessageSquareWarning className="h-4 w-4 text-amber-400" /> Pending Corrections
              </span>
              <Badge tone={counts.pending_disputes > 0 ? 'warning' : 'neutral'}>{counts.pending_disputes}</Badge>
            </Link>
          </div>
        )}

        {/* Quick Actions Strip */}
        <div className="mb-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-8">
          {[
            { label: 'Mark Attendance', href: '/student/checkin', icon: ScanFace },
            { label: "Today's Schedule", href: '/student/timetable', icon: CalendarDays },
            { label: 'Calculator', href: '/student/calculator', icon: Calculator },
            { label: 'Apply Leave', href: '/student/leave/apply', icon: FileCheck2 },
            { label: 'Corrections', href: '/student/corrections', icon: MessageSquareWarning },
            { label: 'Reports', href: '/student/reports', icon: FileSpreadsheet },
            { label: 'Digital ID', href: '/student/digital-id', icon: IdCard },
          ].map((qa) => (
            <Link
              key={qa.href}
              href={qa.href}
              className="min-w-0 flex items-center gap-2 rounded-[6px] border border-white/[0.07] bg-white/[0.02] px-3 py-2.5 text-xs font-medium text-mid hover:border-accent/40 hover:bg-white/[0.05] hover:text-hi transition-all"
            >
              <qa.icon className="h-3.5 w-3.5 shrink-0 text-accent" />
              <span className="truncate">{qa.label}</span>
            </Link>
          ))}
          <button
            type="button"
            onClick={() => openNexaWithPrompt('Give me a quick briefing on my attendance, next class, and recovery status.')}
            className="min-w-0 flex items-center gap-2 rounded-[6px] border border-accent/30 bg-accent/10 px-3 py-2.5 text-xs font-semibold text-hi hover:bg-accent/20 transition-all"
          >
            <Bot className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="truncate">Ask Nexa</span>
          </button>
        </div>

        {/* Main Workspace Grid */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            {/* Subject Breakdown + Weekly Trend */}
            <Card>
              <CardHeader
                icon={<BookOpen className="h-5 w-5 text-accent" />}
                title="Subject Attendance"
                subtitle={`Minimum institutional requirement: ${minThreshold}%`}
                right={
                  <Link href="/student/subjects" className="text-xs font-semibold text-accent hover:text-accent2 transition-colors">
                    All subjects â†’
                  </Link>
                }
              />
              <div className="space-y-3">
                {subjectsList.length === 0 ? (
                  <div className="rounded-[8px] border border-white/5 bg-white/[0.02] p-5 text-center text-xs text-faint">
                    No subject attendance records available yet.
                  </div>
                ) : (
                  subjectsList.map((sub: any) => {
                    const subAttended = sub.attended ?? sub.present ?? 0;
                    const subTotal = sub.conducted ?? sub.total ?? 0;
                    const pct = sub.percentage ?? (subTotal > 0 ? Math.round((subAttended / subTotal) * 100) : 0);
                    const isEligible = pct >= minThreshold;
                    return (
                      <Link
                        key={sub.subject}
                        href={`/student/subjects?subject=${encodeURIComponent(sub.subject)}`}
                        className="block rounded-[8px] border border-white/[0.06] bg-white/[0.02] p-3.5 sm:p-4 transition-all hover:border-accent/40 hover:bg-white/[0.04]"
                      >
                        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-sm font-semibold text-hi">{sub.subject}</span>
                            {sub.subject_code && <span className="ml-2 font-mono text-[10.5px] text-faint">{sub.subject_code}</span>}
                            {sub.faculty_name && <span className="ml-2 text-[11px] text-faint">Â· {sub.faculty_name}</span>}
                          </div>
                          <span className="font-mono text-sm font-bold text-hi shrink-0">{pct}%</span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{ width: `${Math.min(100, pct)}%`, backgroundColor: sub.color || '#8F8BFF' }}
                          />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-faint">
                          <span>{subAttended} of {subTotal} conducted classes attended</span>
                          <span className={isEligible ? 'text-spotify' : 'text-red-400'}>
                            {isEligible
                              ? `Eligible (${sub.allowable_absences ?? 0} safe skip${sub.allowable_absences === 1 ? '' : 's'})`
                              : `Shortage â€” attend ${sub.classes_needed ?? 'more'} consecutive`}
                          </span>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </Card>

            {/* Weekly Trend */}
            {loading ? (
              <SkeletonChart />
            ) : (
              <Card>
                <CardHeader
                  icon={<TrendingUp className="h-5 w-5 text-accent2" />}
                  title="Weekly Attendance Trend"
                  subtitle="Confirmed sessions attended across the last 7 weeks"
                  right={<Link href="/student/analytics" className="text-xs font-semibold text-accent hover:text-accent2">Full analytics â†’</Link>}
                />
                {weeklyTrends.length === 0 ? (
                  <p className="py-6 text-center text-xs text-faint">No weekly trend records yet.</p>
                ) : (
                  <div className="flex h-36 items-end gap-2 sm:gap-3 pt-2">
                    {weeklyTrends.map((w, idx) => {
                      const att = w.attended ?? 0;
                      const tot = w.total ?? 0;
                      const hPct = tot > 0 ? Math.max(10, Math.min(100, (att / weeklyMax) * 100)) : 6;
                      return (
                        <div key={w.label || idx} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                          <span className="font-mono text-[10px] text-mid">{att}/{tot}</span>
                          <div className="flex w-full flex-1 items-end">
                            <div
                              className="w-full rounded-t-[4px] bg-gradient-to-t from-accent to-accent2 transition-all duration-500"
                              style={{ height: `${hPct}%`, opacity: tot > 0 ? 1 : 0.25 }}
                            />
                          </div>
                          <span className="font-mono text-[10px] text-faint">{w.label}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            )}

            {/* Recent Activity */}
            <Card>
              <CardHeader
                icon={<Clock className="h-5 w-5 text-spotify" />}
                title="Recent Attendance Activity"
                right={
                  <Link href="/student/attendance" className="text-xs font-semibold text-accent hover:text-accent2 transition-colors">
                    View history â†’
                  </Link>
                }
              />
              <div className="overflow-x-auto -mx-1 px-1">
                <table className="w-full min-w-[480px] text-left text-xs">
                  <thead className="border-b border-white/5 text-mid">
                    <tr>
                      <th className="pb-3 px-2 first:pl-0 font-semibold">Subject</th>
                      <th className="pb-3 px-2 font-semibold whitespace-nowrap">Date &amp; Time</th>
                      <th className="pb-3 px-2 font-semibold">Location</th>
                      <th className="pb-3 px-2 last:pr-0 font-semibold">Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {recentLogs.length > 0 ? (
                      recentLogs.slice(0, 6).map((rec: any, idx: number) => (
                        <tr key={rec.id || `rec-${idx}`} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-2 first:pl-0 font-medium text-hi">{rec.subject || 'Class Session'}</td>
                          <td className="py-3 px-2 text-mid whitespace-nowrap font-mono text-[11px]">{rec.date} Â· {rec.time}</td>
                          <td className="py-3 px-2 text-mid">{rec.room || 'Campus'}</td>
                          <td className="py-3 px-2 last:pr-0">
                            {rec.status === 'Absent' ? (
                              <Badge tone="danger">Absent</Badge>
                            ) : rec.status === 'Late' ? (
                              <Badge tone="warning">Late</Badge>
                            ) : rec.verified_by === 'qr' ? (
                              <Badge tone="info"><QrCode className="h-3 w-3" /> QR Verified</Badge>
                            ) : rec.verified_by === 'face' ? (
                              <Badge tone="success">
                                <ScanFace className="h-3 w-3" /> ArcFace{typeof rec.confidence === 'number' ? ` ${(rec.confidence * 100).toFixed(0)}%` : ''}
                              </Badge>
                            ) : (
                              <Badge tone={statusTone(String(rec.status || 'present').toLowerCase())}>{rec.status || 'Present'}</Badge>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-xs text-faint">
                          No recent attendance logs recorded yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {/* Right Column */}
          <div className="space-y-6">
            <Card>
              <CardHeader
                icon={<CalendarDays className="h-5 w-5 text-accent" />}
                title="Today's Timetable"
                right={<Link href="/student/timetable" className="text-xs text-accent hover:text-accent2">Full week â†’</Link>}
              />
              <div className="space-y-3">
                {todaySlots.length === 0 ? (
                  <div className="rounded-[8px] border border-white/5 bg-white/[0.02] p-4 text-center text-xs text-faint">
                    {dashboardStats?.today_status?.is_holiday
                      ? 'Institutional holiday today â€” no scheduled classes.'
                      : 'No classes scheduled for today.'}
                  </div>
                ) : (
                  todaySlots.map((slot) => (
                    <Link
                      key={slot.id}
                      href="/student/timetable"
                      className={`block rounded-[8px] border p-3.5 transition-all hover:border-accent/40 ${
                        slot.is_cancelled ? 'border-red-500/20 bg-red-500/5 opacity-75' : 'border-white/[0.06] bg-white/[0.02]'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold text-accent">{slot.time}</span>
                        {slot.status === 'live' ? (
                          <span className="flex items-center gap-1 text-[10px] font-bold text-spotify animate-pulse">
                            <span className="h-1.5 w-1.5 rounded-full bg-spotify" /> LIVE NOW
                          </span>
                        ) : slot.is_cancelled ? (
                          <Badge tone="danger">Cancelled</Badge>
                        ) : slot.today_attendance_status ? (
                          <Badge tone={statusTone(String(slot.today_attendance_status).toLowerCase())}>{slot.today_attendance_status}</Badge>
                        ) : null}
                      </div>
                      <h4 className="text-sm font-bold text-hi">{slot.subject}</h4>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-mid">
                        <span className="truncate">{slot.professor}</span>
                        <span className="flex items-center gap-1 shrink-0"><MapPin className="h-3 w-3" /> {slot.room}</span>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </Card>

            {/* Recovery Insights */}
            <Card>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-mono text-[10.5px] uppercase tracking-wider text-faint">
                    {forecast?.maxPossiblePercentage != null ? 'Max Semester Projection' : 'Recovery Insights'}
                  </p>
                  <p className="mt-1 font-display text-2xl font-bold text-hi">
                    {conducted > 0 ? `${projectionPct}%` : 'â€”'}
                  </p>
                </div>
                <ProgressRing
                  percentage={conducted > 0 ? Math.round(projectionPct) : 0}
                  size={80}
                  stroke={8}
                  color={attendancePercentage !== null && attendancePercentage < minThreshold ? '#F59E0B' : '#1ED760'}
                  label={conducted > 0 ? (forecast?.eligible ? 'safe' : 'recover') : 'none'}
                />
              </div>
              <p className="mt-3 text-[11px] text-mid">
                {forecast?.statusNote || 'Attendance forecast computes automatically once classes are conducted.'}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <Link href="/student/calculator" className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:text-accent2">
                  Open Planner <ArrowRight className="h-3 w-3" />
                </Link>
                <button
                  type="button"
                  onClick={() => openNexaWithPrompt('Explain my attendance recovery options and which subject needs attention first.')}
                  className="text-[11px] font-mono text-mid hover:text-hi"
                >
                  Ask Nexa â†’
                </button>
              </div>
            </Card>

            {/* Announcements Feed Preview */}
            <Card>
              <CardHeader
                icon={<Megaphone className="h-4 w-4 text-accent" />}
                title="Announcements"
                right={<Link href="/student/announcements" className="text-xs text-accent hover:text-accent2">All â†’</Link>}
              />
              {announcements.length === 0 ? (
                <p className="py-3 text-center text-xs text-faint">No recent institutional announcements.</p>
              ) : (
                <div className="space-y-2.5">
                  {announcements.map((a) => (
                    <Link
                      key={a.id}
                      href="/student/announcements"
                      className="block rounded-[6px] border border-white/[0.06] bg-white/[0.02] p-3 hover:border-accent/30 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-hi">{a.title}</span>
                        <Badge tone={statusTone(String(a.priority || 'normal').toLowerCase())}>{a.priority}</Badge>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-mid">{a.message}</p>
                    </Link>
                  ))}
                </div>
              )}
            </Card>

            {/* Nexa Copilot Card */}
            <Card>
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[6px] bg-gradient-to-tr from-accent to-accent2 text-[#050507]">
                  <Bot className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-display text-sm font-bold text-hi">Nexa AI Insights</h3>
                  <p className="mt-1 text-xs leading-relaxed text-mid">
                    {risk?.recommendations?.[0] || 'Ask Nexa about your attendance threshold, timetable changes, or leave status.'}
                  </p>
                  <Link href="/student/ai-chat" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:text-accent2">
                    Open Nexa Workspace <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </Card>
          </div>
        </div>
      </MotionPage>
    </DashboardLayout>
  );
}
