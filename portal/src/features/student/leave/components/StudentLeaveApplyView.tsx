'use client';

import React, { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { MotionPage } from '@/lib/motion';
import { FileCheck2, Send, Upload, Paperclip, Save, CalendarDays } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { studentKeys } from '@/core/query/queryKeys';
import { useAuth } from '@/contexts/AuthContext';
import { useStudentDashboardQuery } from '@/features/student/dashboard/dashboard.queries';
import { studentLeaveApi } from '../leave.api';
import { useApplyLeaveMutation, useStudentLeavesQuery, useUploadLeaveDocMutation } from '../leave.queries';

const CATEGORIES = [
  'Medical',
  'Personal',
  'Emergency',
  'Academic',
  'Sports',
  'Institutional Activity',
  'Other',
] as const;

export function StudentLeaveApplyView() {
  const router = useRouter();
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit');

  const { user } = useAuth();
  const draftKey = user?.email ? `sf_leave_draft_${user.email}` : null;

  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('Medical');
  const [reason, setReason] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [docName, setDocName] = useState('');
  const [error, setError] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);

  const [previewData, setPreviewData] = useState<{
    duration_days: number;
    affected_count: number;
    affected_sessions: any[];
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const { data: dash } = useStudentDashboardQuery(user?.email);
  const { data: leaves = [] } = useStudentLeavesQuery(user?.email);
  const applyLeave = useApplyLeaveMutation(user?.email);
  const uploadDoc = useUploadLeaveDocMutation();

  const policyInfo = dash
    ? {
        safeSlots: dash?.forecast?.allowableAbsences ?? null,
        leaveCountsAsPresent: Boolean(dash?.policy?.approvedLeaveCountsAsPresent),
        minPct: dash?.policy?.minPercentage ?? 75,
      }
    : null;

  useEffect(() => {
    if (editId && leaves.length > 0) {
      const target = leaves.find((l) => l.id === editId);
      if (target) {
        if (CATEGORIES.includes(target.category as any)) setCategory(target.category as any);
        setReason(target.reason || '');
        setStart(target.startDate || '');
        setEnd(target.endDate || '');
        setDocUrl(target.documentUrl || '');
        setDocName(target.documentName || '');
      }
      return;
    }

    if (!draftKey || typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const d = JSON.parse(raw);
        if (d.category && CATEGORIES.includes(d.category)) setCategory(d.category);
        if (typeof d.reason === 'string') setReason(d.reason);
        if (typeof d.start === 'string') setStart(d.start);
        if (typeof d.end === 'string') setEnd(d.end);
      }
    } catch {}
  }, [editId, leaves, draftKey]);

  useEffect(() => {
    if (editId || !draftKey || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ category, reason, start, end }));
    } catch {}
  }, [editId, draftKey, category, reason, start, end]);

  useEffect(() => {
    if (!start || !end || new Date(end) < new Date(start)) {
      setPreviewData(null);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    studentLeaveApi
      .previewSessions(start, end)
      .then((res) => {
        if (!active) return;
        setPreviewData({
          duration_days: res.duration_days,
          affected_count: res.affected_count,
          affected_sessions: Array.isArray(res.affected_sessions) ? res.affected_sessions : [],
        });
      })
      .catch(() => {
        if (active) setPreviewData(null);
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [start, end]);

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('Supporting document must be under 5 MB.');
      return;
    }
    setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await uploadDoc.mutateAsync(fd);
      setDocUrl(res.document_url);
      setDocName(res.document_name || file.name);
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Document upload failed.');
    } finally {
      e.target.value = '';
    }
  };

  const handlePersist = async (asDraft: boolean) => {
    setError('');
    if (!user?.email) return setError('You must be authenticated to save or submit a leave application.');
    if (reason.trim().length < 5) return setError('Please provide a detailed reason (minimum 5 characters).');
    if (!start || !end) return setError('Select both start and end dates.');
    if (new Date(end) < new Date(start)) return setError('End date must be on or after the start date.');

    if (asDraft) setSavingDraft(true);
    try {
      if (editId) {
        await studentLeaveApi.update(editId, {
          reason: reason.trim(),
          start_date: start,
          end_date: end,
          category,
          document_url: docUrl || undefined,
          document_name: docName || undefined,
          submit: !asDraft,
        });
        await qc.invalidateQueries({ queryKey: studentKeys.leaves(user.email) });
        await qc.invalidateQueries({ queryKey: studentKeys.dashboard(user.email) });
      } else {
        await applyLeave.mutateAsync({
          user_id: user.email,
          reason: reason.trim(),
          start_date: start,
          end_date: end,
          category,
          document_url: docUrl || undefined,
          document_name: docName || undefined,
          save_as_draft: asDraft,
        });
      }
      if (draftKey && typeof localStorage !== 'undefined') {
        localStorage.removeItem(draftKey);
      }
      router.push('/student/leave');
    } catch (err: unknown) {
      setError(err instanceof ApiError ? err.message : 'Failed to save leave application. Please try again.');
    } finally {
      setSavingDraft(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handlePersist(false);
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Leave Management"
          title={editId ? 'Update Leave Application' : 'Apply for Leave'}
          subtitle="Applications route to your department faculty and administration for digital review."
          backTo="/student/leave"
          backLabel="Back to leave list"
        />

        <Card className="mx-auto max-w-2xl p-5 sm:p-7">
          <CardHeader icon={<FileCheck2 className="h-5 w-5 text-accent" />} title={editId ? 'Edit Draft / Clarification Request' : 'New Leave Application'} />
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">Leave Type</label>
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((c) => {
                  const isSelected = category === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCategory(c)}
                      className={`rounded-[6px] border px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${
                        isSelected
                          ? 'border-accent bg-accent/15 text-white shadow-[0_0_12px_rgba(143,139,255,0.2)]'
                          : 'border-white/[0.08] bg-white/[0.03] text-mid hover:border-white/20'
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">Reason</label>
              <textarea
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Medical appointment supported by clinic documentationâ€¦"
                className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3.5 py-2.5 text-base sm:text-xs text-hi placeholder:text-faint transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/30"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">Start date</label>
                <input
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3.5 py-2 text-base sm:text-xs text-hi focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">End date</label>
                <input
                  type="date"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3.5 py-2 text-base sm:text-xs text-hi focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            {(previewLoading || previewData) && (
              <div className="rounded-[6px] border border-edge bg-surface/60 p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-accent">
                    <CalendarDays className="h-3.5 w-3.5" /> Affected Academic Sessions Preview
                  </span>
                  {previewData && (
                    <Badge tone="info">
                      {previewData.duration_days} day{previewData.duration_days === 1 ? '' : 's'} Â· {previewData.affected_count} class{previewData.affected_count === 1 ? '' : 'es'}
                    </Badge>
                  )}
                </div>
                {previewLoading ? (
                  <p className="text-xs text-faint">Calculating affected published timetable sessionsâ€¦</p>
                ) : previewData && previewData.affected_sessions.length > 0 ? (
                  <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                    {previewData.affected_sessions.map((s, idx) => (
                      <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
                        <span className="font-semibold text-hi">{s.subject}</span>
                        <span className="font-mono text-mid">{s.date} ({s.day}) Â· {s.time}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-mid">No scheduled published lectures fall within this date range (weekends/holidays excluded).</p>
                )}
              </div>
            )}

            <div>
              <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">
                Supporting Document (Optional Â· PDF/JPG/PNG/WebP Â· Max 5MB)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="btn-pill-glass cursor-pointer text-xs h-9 px-3.5 flex items-center gap-2 font-medium">
                  <Upload className="h-3.5 w-3.5 text-accent" />
                  <span>{uploadDoc.isPending ? 'Uploadingâ€¦' : 'Attach Document'}</span>
                  <input
                    type="file"
                    accept=".pdf,image/jpeg,image/png,image/webp"
                    onChange={handleDocUpload}
                    className="hidden"
                    disabled={uploadDoc.isPending}
                  />
                </label>
                {docName && (
                  <span className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-400">
                    <Paperclip className="h-3.5 w-3.5" /> {docName}
                  </span>
                )}
              </div>
            </div>

            {error && <p className="rounded-[6px] border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 font-mono">{error}</p>}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Button
                type="button"
                variant="secondary"
                loading={savingDraft}
                onClick={() => handlePersist(true)}
                className="w-full py-3"
              >
                <Save className="h-4 w-4" /> Save Draft
              </Button>
              <Button type="submit" loading={applyLeave.isPending && !savingDraft} className="w-full py-3">
                <Send className="h-4 w-4" /> Submit Application
              </Button>
            </div>

            <p className="text-center font-mono text-[11px] text-faint">
              {policyInfo?.safeSlots != null ? (
                <>
                  Safe absence buffer at {policyInfo.minPct}% policy:{' '}
                  <Badge tone={policyInfo.safeSlots > 0 ? 'success' : 'warning'}>
                    {policyInfo.safeSlots} class{policyInfo.safeSlots === 1 ? '' : 'es'}
                  </Badge>
                  {!policyInfo.leaveCountsAsPresent && ' Â· Approved leave does not automatically count as Present.'}
                </>
              ) : (
                'Overlapping active leave dates are automatically validated server-side.'
              )}
            </p>
          </form>
        </Card>
      </MotionPage>
    </DashboardLayout>
  );
}
