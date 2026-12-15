'use client';

import React, { useState, useMemo } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { DataTable } from '@/components/ui/DataTable';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Tabs } from '@/components/ui/Tabs';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import {
  ScanFace,
  QrCode,
  Clock,
  Download,
  Filter,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  AlertCircle,
  MessageSquareWarning,
  Eye,
  RotateCcw,
  Upload,
  Paperclip,
} from 'lucide-react';
import type { AttendanceRecord } from '@/lib/types';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, api } from '@/lib/api';
import { studentAttendanceApi } from '../attendance.api';
import { useStudentAttendanceQuery, useStudentDisputesQuery } from '../attendance.queries';
import { useCreateDisputeMutation } from '../attendance.mutations';

const FILTERS = [
  'all',
  'present',
  'verified_face',
  'verified_qr',
  'late',
  'absent',
  'excused',
  'medical leave',
  'approved leave',
  'pending verification',
  'cancelled session',
] as const;

const DISPUTE_REASONS = [
  { value: 'facial_recognition_failure', label: 'Facial recognition failure' },
  { value: 'qr_scanning_failure', label: 'QR scanning failure' },
  { value: 'incorrect_absence', label: 'Incorrect absence' },
  { value: 'incorrect_late_marking', label: 'Incorrect late marking' },
  { value: 'network_failure', label: 'Network failure' },
  { value: 'faculty_recording_error', label: 'Faculty recording error' },
  { value: 'institutional_activity', label: 'Approved institutional activity' },
  { value: 'technical_issue', label: 'Technical issue' },
  { value: 'other', label: 'Other valid reason' },
];

export function StudentAttendanceView() {
  const { user } = useAuth();
  const [viewMode, setViewMode] = useState<'list' | 'calendar' | 'subjects' | 'monthly'>('list');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedCalendarDate, setSelectedCalendarDate] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);

  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [disputeTarget, setDisputeTarget] = useState<AttendanceRecord | null>(null);
  const [disputeCategory, setDisputeCategory] = useState('facial_recognition_failure');
  const [disputeRequestedStatus, setDisputeRequestedStatus] = useState<'Present' | 'Excused' | 'Late'>('Present');
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeEvidenceUrl, setDisputeEvidenceUrl] = useState('');
  const [disputeEvidenceName, setDisputeEvidenceName] = useState('');
  const [uploadingEv, setUploadingEv] = useState(false);
  const [disputeMsg, setDisputeMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const filters = useMemo(
    () => ({
      limit: 200,
      status: filter,
      subject: subjectFilter,
      semester: semesterFilter,
      start_date: startDate,
      end_date: endDate,
    }),
    [filter, subjectFilter, semesterFilter, startDate, endDate]
  );

  const { data: attData, isLoading: loading, error: queryError, refetch: refetchAttendance } = useStudentAttendanceQuery(user?.email, filters);
  const { data: disputes = [], refetch: refetchDisputes } = useStudentDisputesQuery(user?.email);
  const createDispute = useCreateDisputeMutation(user?.email);

  const records = attData?.records ?? [];
  const allSubjects = attData?.allSubjects ?? [];
  const allSemesters = attData?.allSemesters ?? [];
  const summary = attData?.summary ?? null;

  const error = exportError || (queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load attendance ledger.') : '');

  const rows = useMemo(() => {
    const q = search.toLowerCase();
    return records.filter((r) => {
      if (selectedCalendarDate && r.date !== selectedCalendarDate) return false;
      if (!q) return true;
      return (
        r.subject.toLowerCase().includes(q) ||
        (r.subject_code || '').toLowerCase().includes(q) ||
        (r.faculty_name || '').toLowerCase().includes(q) ||
        r.room.toLowerCase().includes(q) ||
        (r.receipt_id || '').toLowerCase().includes(q)
      );
    });
  }, [records, search, selectedCalendarDate]);

  const calendarGroups = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const r of records) {
      if (!r.date || r.date === 'â€”') continue;
      if (!map.has(r.date)) map.set(r.date, []);
      map.get(r.date)!.push(r);
    }
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [records]);

  const subjectGroups = useMemo(() => {
    const map = new Map<string, { subject: string; total: number; present: number; absent: number; late: number }>();
    for (const r of records) {
      if (!map.has(r.subject)) map.set(r.subject, { subject: r.subject, total: 0, present: 0, absent: 0, late: 0 });
      const g = map.get(r.subject)!;
      g.total += 1;
      if (r.status === 'absent') g.absent += 1;
      else if (r.status === 'late') {
        g.late += 1;
        g.present += 1;
      } else if (r.status !== 'cancelled_session') g.present += 1;
    }
    return [...map.values()];
  }, [records]);

  const monthlyGroups = useMemo(() => {
    const map = new Map<string, { month: string; total: number; present: number; absent: number }>();
    for (const r of records) {
      const m = r.date ? r.date.slice(0, 7) : 'Unknown';
      if (!map.has(m)) map.set(m, { month: m, total: 0, present: 0, absent: 0 });
      const g = map.get(m)!;
      g.total += 1;
      if (r.status === 'absent') g.absent += 1;
      else if (r.status !== 'cancelled_session') g.present += 1;
    }
    return [...map.values()].sort((a, b) => (a.month < b.month ? 1 : -1));
  }, [records]);

  const resetAllFilters = () => {
    setFilter('all');
    setSubjectFilter('all');
    setSemesterFilter('all');
    setStartDate('');
    setEndDate('');
    setSelectedCalendarDate(null);
    setSearch('');
  };

  const handleRefresh = () => {
    refetchAttendance();
    refetchDisputes();
  };

  const handleBackendExport = async (format: 'csv' | 'excel' | 'html') => {
    if (!user?.email) return;
    setExporting(true);
    setExportError('');
    try {
      await studentAttendanceApi.downloadReport(user.email, {
        format,
        subject: subjectFilter !== 'all' ? subjectFilter : '',
        status: filter !== 'all' ? filter : '',
        start_date: startDate,
        end_date: endDate,
      });
    } catch (err: unknown) {
      setExportError(err instanceof ApiError ? err.message : 'Report export failed.');
    } finally {
      setExporting(false);
    }
  };

  const handleEvidenceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setDisputeMsg({ ok: false, text: 'Evidence file must be under 5 MB.' });
      return;
    }
    setUploadingEv(true);
    setDisputeMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.attendance.disputes.uploadEvidence(fd);
      setDisputeEvidenceUrl(res.evidence_url);
      setDisputeEvidenceName(res.evidence_name || file.name);
    } catch (err: unknown) {
      setDisputeMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Failed to upload evidence.' });
    } finally {
      setUploadingEv(false);
      e.target.value = '';
    }
  };

  const submitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeTarget) return;
    if (disputeReason.trim().length < 5) {
      setDisputeMsg({ ok: false, text: 'Please provide a detailed explanation (minimum 5 characters).' });
      return;
    }
    setDisputeMsg(null);
    try {
      await createDispute.mutateAsync({
        session_id: disputeTarget.session_id || disputeTarget.id,
        attendance_id: disputeTarget.id,
        subject: disputeTarget.subject,
        reason_category: disputeCategory,
        requested_status: disputeRequestedStatus,
        reason: disputeReason.trim(),
        ...(disputeEvidenceUrl ? { evidence_url: disputeEvidenceUrl, evidence_name: disputeEvidenceName } : {}),
      } as any);
      setDisputeMsg({ ok: true, text: 'Correction request submitted to faculty for review.' });
      setDisputeReason('');
      setDisputeEvidenceUrl('');
      setDisputeEvidenceName('');
      setTimeout(() => {
        setDisputeTarget(null);
        setDisputeMsg(null);
      }, 1200);
    } catch (err: unknown) {
      setDisputeMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Failed to submit correction request.' });
    }
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Attendance Ledger"
          title="Attendance History"
          subtitle="Browse list, calendar, subject-wise, and monthly attendance records with correction requests and authorised exports."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => handleBackendExport('csv')} disabled={exporting} className="btn-pill-glass h-8 px-3 text-xs font-medium flex items-center gap-1.5">
                <Download className="h-3.5 w-3.5 text-accent" /> CSV
              </button>
              <button onClick={() => handleBackendExport('excel')} disabled={exporting} className="btn-pill-glass h-8 px-3 text-xs font-medium flex items-center gap-1.5">
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" /> Excel
              </button>
              <button onClick={() => handleBackendExport('html')} disabled={exporting} className="btn-pill-glass h-8 px-3 text-xs font-medium flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-amber-400" /> Printable
              </button>
            </div>
          }
        />

        {error && (
          <Card className="mb-6 border-red-500/30 bg-red-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-red-200">
              <span className="flex items-center gap-2"><AlertCircle className="h-4 w-4 text-red-400" /> {error}</span>
              <Button variant="secondary" onClick={handleRefresh} className="h-8 px-3 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Retry
              </Button>
            </div>
          </Card>
        )}

        <div className="mb-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            { label: 'Conducted', value: String(summary?.conducted ?? records.length), cls: 'text-hi' },
            { label: 'Verified Attended', value: String(summary?.attended ?? records.filter((r) => r.status !== 'absent').length), cls: 'text-emerald-400' },
            { label: 'Late Arrivals', value: String(summary?.late ?? records.filter((r) => r.status === 'late').length), cls: 'text-amber-400' },
            { label: 'Absences', value: String(summary?.missed ?? records.filter((r) => r.status === 'absent').length), cls: 'text-red-400' },
          ].map((s) => (
            <Card key={s.label} className="p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-faint">{s.label}</p>
              <p className={`mt-2 font-display text-2xl font-semibold tracking-tight ${s.cls}`}>{s.value}</p>
            </Card>
          ))}
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Tabs
            tabs={[
              { value: 'list', label: 'List Ledger' },
              { value: 'calendar', label: 'By Date' },
              { value: 'subjects', label: 'Subject-Wise' },
              { value: 'monthly', label: 'Monthly' },
            ]}
            active={viewMode}
            onChange={(m) => { setViewMode(m); if (m !== 'list') setSelectedCalendarDate(null); }}
          />
          <div className="flex items-center gap-2">
            {selectedCalendarDate && (
              <Badge tone="purple">Date: {selectedCalendarDate}</Badge>
            )}
            <Button variant="ghost" onClick={resetAllFilters} className="h-8 px-3 text-xs">
              <RotateCcw className="h-3 w-3" /> Reset Filters
            </Button>
          </div>
        </div>

        {loading ? (
          <SkeletonTable rows={6} />
        ) : viewMode === 'calendar' ? (
          <Card className="p-6">
            <CardHeader title="Attendance by Date" subtitle="Click any date to inspect its individual session records" />
            {calendarGroups.length === 0 ? (
              <p className="py-8 text-center font-mono text-xs text-faint">No dated attendance records found.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {calendarGroups.map(([dateStr, list]) => {
                  const presentCount = list.filter((x) => x.status !== 'absent' && x.status !== 'cancelled_session').length;
                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() => { setSelectedCalendarDate(dateStr); setViewMode('list'); }}
                      className="rounded-[8px] border border-white/[0.08] bg-white/[0.02] p-4 text-left hover:border-accent/40 transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-hi">{dateStr}</span>
                        <Badge tone={presentCount === list.length ? 'success' : 'warning'}>
                          {presentCount}/{list.length} Present
                        </Badge>
                      </div>
                      <p className="mt-2 truncate text-[11px] text-mid">
                        {list.map((i) => i.subject).join(', ')}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        ) : viewMode === 'subjects' ? (
          <Card className="p-6">
            <CardHeader title="Subject-Wise History Summary" subtitle="Click a subject to open its dedicated subject attendance page" />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {subjectGroups.map((g) => {
                const pct = g.total > 0 ? Math.round((g.present / g.total) * 100) : 0;
                return (
                  <Link
                    key={g.subject}
                    href={`/student/subjects?subject=${encodeURIComponent(g.subject)}`}
                    className="rounded-[8px] border border-white/[0.08] bg-white/[0.02] p-4 hover:border-accent/40 transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm text-hi">{g.subject}</span>
                      <span className="font-mono text-sm font-bold text-accent">{pct}%</span>
                    </div>
                    <p className="mt-1.5 font-mono text-[11px] text-faint">
                      {g.present} present Â· {g.late} late Â· {g.absent} absent ({g.total} records)
                    </p>
                  </Link>
                );
              })}
            </div>
          </Card>
        ) : viewMode === 'monthly' ? (
          <Card className="p-6">
            <CardHeader title="Monthly Attendance History" subtitle="Aggregated session records grouped by calendar month" />
            <div className="space-y-3">
              {monthlyGroups.map((m) => {
                const pct = m.total > 0 ? Math.round((m.present / m.total) * 100) : 0;
                return (
                  <div key={m.month} className="rounded-[8px] border border-white/[0.08] bg-white/[0.02] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono text-sm font-semibold text-hi">{m.month}</p>
                      <p className="text-xs text-faint">{m.present} attended Â· {m.absent} missed Â· {m.total} total</p>
                    </div>
                    <Badge tone={pct >= 75 ? 'success' : 'warning'}>{pct}%</Badge>
                  </div>
                );
              })}
            </div>
          </Card>
        ) : (
          <Card className="p-6">
            <CardHeader
              icon={<Filter className="h-5 w-5 text-accent" />}
              title="Filter Records"
              right={
                <button onClick={handleRefresh} className="text-xs font-mono text-accent hover:text-accent2 flex items-center gap-1">
                  <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} /> Refresh
                </button>
              }
            />

            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                aria-label="Filter by subject"
                className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-xs text-hi focus:border-accent focus:outline-none"
              >
                <option value="all">All Subjects</option>
                {allSubjects.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select
                value={semesterFilter}
                onChange={(e) => setSemesterFilter(e.target.value)}
                aria-label="Filter by semester"
                className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-xs text-hi focus:border-accent focus:outline-none"
              >
                <option value="all">All Semesters</option>
                {allSemesters.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} aria-label="Start date" className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-xs text-hi focus:border-accent focus:outline-none" />
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} aria-label="End date" className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-xs text-hi focus:border-accent focus:outline-none" />
            </div>

            <div className="mb-5 flex flex-wrap gap-2">
              {FILTERS.map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`chip-bytune text-xs h-8 px-3.5 ${filter === f ? 'chip-bytune-active' : ''}`}
                >
                  {f === 'all' ? 'All' : f.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                </button>
              ))}
            </div>

            <DataTable<AttendanceRecord>
              rowKey={(r) => r.id}
              columns={[
                {
                  key: 'subject',
                  header: 'Subject',
                  sortable: true,
                  sortValue: (r) => r.subject,
                  render: (r) => (
                    <div>
                      <Link href={`/student/subjects?subject=${encodeURIComponent(r.subject)}`} className="font-semibold text-hi hover:text-accent">
                        {r.subject}
                      </Link>
                      {r.faculty_name && <p className="text-[10.5px] text-faint">{r.faculty_name}</p>}
                    </div>
                  ),
                },
                {
                  key: 'when',
                  header: 'Date & Time',
                  sortable: true,
                  sortValue: (r) => `${r.date} ${r.time}`,
                  render: (r) => <span className="font-mono text-mid text-[11.5px]">{r.date} Â· {r.time}</span>,
                },
                {
                  key: 'room',
                  header: 'Location',
                  render: (r) => <span className="font-mono text-mid text-[11.5px]">{r.room}</span>,
                },
                {
                  key: 'status',
                  header: 'Status & Verification',
                  render: (r) => {
                    if (r.status === 'verified_face') {
                      return <Badge tone="success"><ScanFace className="h-3 w-3" /> ArcFace {typeof r.confidence === 'number' ? `${(r.confidence * 100).toFixed(1)}%` : ''}</Badge>;
                    }
                    if (r.status === 'verified_qr') return <Badge tone="info"><QrCode className="h-3 w-3" /> QR Verified</Badge>;
                    if (r.status === 'present' || r.status === 'manually_recorded') return <Badge tone="success"><CheckCircle2 className="h-3 w-3" /> {r.raw_status || 'Present'}</Badge>;
                    if (r.status === 'late') return <Badge tone="warning"><Clock className="h-3 w-3" /> Late</Badge>;
                    return <Badge tone={statusTone(r.status)}>{r.raw_status || r.status.replace(/_/g, ' ')}</Badge>;
                  },
                },
                {
                  key: 'actions',
                  header: 'Actions',
                  render: (r) => (
                    <div className="flex items-center gap-2">
                      <button onClick={() => setSelectedRecord(r)} className="chip-bytune h-7 px-2.5 text-[10.5px]">
                        <Eye className="h-3 w-3" /> Details
                      </button>
                      {r.correction_status ? (
                        <Link href={`/student/corrections?id=${encodeURIComponent(r.correction_id || '')}`}>
                          <Badge tone={statusTone(r.correction_status.toLowerCase())}>{r.correction_status}</Badge>
                        </Link>
                      ) : (
                        <button
                          onClick={() => { setDisputeTarget(r); setDisputeMsg(null); }}
                          className="chip-bytune h-7 px-2.5 text-[10.5px] text-amber-300"
                        >
                          <MessageSquareWarning className="h-3 w-3" /> Correct
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
              rows={rows}
              search={search}
              onSearch={setSearch}
              searchPlaceholder="Search subject, faculty, room, or receipt IDâ€¦"
              pageSize={10}
              emptyTitle="No attendance records match your filters."
            />
          </Card>
        )}

        <Card className="mt-6 p-6">
          <CardHeader
            icon={<MessageSquareWarning className="h-5 w-5 text-amber-400" />}
            title="Recent Correction Requests"
            subtitle="Formal dispute resolution trail reviewed by faculty or administration"
            right={<Link href="/student/corrections" className="text-xs font-semibold text-accent hover:text-accent2">Open Correction Centre â†’</Link>}
          />
          {disputes.length === 0 ? (
            <p className="py-4 text-center text-xs font-mono text-faint">No attendance correction requests submitted.</p>
          ) : (
            <div className="space-y-3">
              {disputes.slice(0, 4).map((d: any) => (
                <Link
                  key={d.id}
                  href={`/student/corrections?id=${encodeURIComponent(d.id)}`}
                  className="block rounded-[8px] border border-white/[0.06] bg-white/[0.02] p-4 hover:border-accent/30 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-hi">{d.subject || `Session ${d.session_id}`}</span>
                      <Badge tone={statusTone(String(d.status || 'pending').toLowerCase())}>{d.status}</Badge>
                      <span className="font-mono text-[10px] text-faint">Requested: {d.requested_status}</span>
                    </div>
                    <span className="font-mono text-[10.5px] text-faint">
                      {d.created_at ? new Date(d.created_at).toLocaleDateString() : ''}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-mid">{d.reason}</p>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Modal open={Boolean(selectedRecord)} onClose={() => setSelectedRecord(null)} title="Attendance Record Details">
          {selectedRecord && (
            <div className="space-y-2.5 text-xs">
              {[
                ['Subject', `${selectedRecord.subject}${selectedRecord.subject_code ? ` (${selectedRecord.subject_code})` : ''}`],
                ['Faculty', selectedRecord.faculty_name || 'Faculty'],
                ['Date & Time', `${selectedRecord.date} Â· ${selectedRecord.time}`],
                ['Scheduled Slot', selectedRecord.scheduled_time || 'Session window'],
                ['Room / Location', selectedRecord.room],
                ['Status', selectedRecord.raw_status || selectedRecord.status],
                ['Verification Method', selectedRecord.verified_by || 'â€”'],
                ['Receipt Reference', selectedRecord.receipt_id || 'â€”'],
                ['Correction Status', selectedRecord.correction_status || 'None'],
                ['Remarks', selectedRecord.remarks || 'None'],
              ].map(([k, v]) => (
                <div key={k} className="flex flex-wrap items-start justify-between gap-2 border-b border-white/5 pb-2">
                  <span className="font-mono text-[11px] text-faint shrink-0">{k}</span>
                  <span className="min-w-0 break-all text-right font-mono text-hi">{v}</span>
                </div>
              ))}
            </div>
          )}
        </Modal>

        <Modal open={Boolean(disputeTarget)} onClose={() => setDisputeTarget(null)} title="Request Attendance Correction">
          {disputeTarget && (
            <form onSubmit={submitDispute} className="space-y-4 text-xs">
              <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
                <p className="font-semibold text-hi">{disputeTarget.subject}</p>
                <p className="mt-0.5 font-mono text-[11px] text-faint">{disputeTarget.date} Â· {disputeTarget.time} Â· Current: {disputeTarget.raw_status}</p>
              </div>
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase text-mid">Reason Category</label>
                <select value={disputeCategory} onChange={(e) => setDisputeCategory(e.target.value)} className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-xs text-hi">
                  {DISPUTE_REASONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </div>
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase text-mid">Requested Status</label>
                <select value={disputeRequestedStatus} onChange={(e) => setDisputeRequestedStatus(e.target.value as 'Present' | 'Excused' | 'Late')} className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-xs text-hi">
                  <option value="Present">Present</option>
                  <option value="Late">Late</option>
                  <option value="Excused">Excused</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase text-mid">Explanation</label>
                <textarea rows={3} value={disputeReason} onChange={(e) => setDisputeReason(e.target.value)} placeholder="Explain what happened during this sessionâ€¦" className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3 py-2 text-xs text-hi" />
              </div>
              <div>
                <label className="mb-1 block font-mono text-[11px] uppercase text-mid">Supporting Evidence (Optional)</label>
                <div className="flex items-center gap-2">
                  <label className="btn-pill-glass h-8 px-3 text-[11px] cursor-pointer flex items-center gap-1.5">
                    <Upload className="h-3 w-3 text-accent" />
                    <span>{uploadingEv ? 'Uploadingâ€¦' : 'Attach File'}</span>
                    <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={handleEvidenceUpload} className="hidden" disabled={uploadingEv} />
                  </label>
                  {disputeEvidenceName && (
                    <span className="flex items-center gap-1 font-mono text-[11px] text-emerald-400 truncate">
                      <Paperclip className="h-3 w-3" /> {disputeEvidenceName}
                    </span>
                  )}
                </div>
              </div>
              {disputeMsg && (
                <p className={`rounded-[6px] border px-3 py-2 font-mono ${disputeMsg.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' : 'border-red-500/30 bg-red-500/10 text-red-300'}`}>
                  {disputeMsg.text}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setDisputeTarget(null)}>Cancel</Button>
                <Button type="submit" loading={createDispute.isPending}>Submit Request</Button>
              </div>
            </form>
          )}
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}
