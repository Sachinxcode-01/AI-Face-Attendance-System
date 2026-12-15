'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { MotionPage } from '@/lib/motion';
import {
  Plus,
  CalendarRange,
  RefreshCw,
  AlertCircle,
  Undo2,
  Paperclip,
  Edit3,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, BASE_URL } from '@/lib/api';
import type { LeaveRequest } from '@/lib/types';
import { useStudentLeavesQuery, useWithdrawLeaveMutation } from '../leave.queries';

export function StudentLeaveListView() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const focusedId = searchParams.get('id');

  const [actionError, setActionError] = useState('');
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);

  const {
    data: requests = [],
    isLoading: loading,
    isFetching,
    error: queryError,
    refetch,
  } = useStudentLeavesQuery(user?.email, {
    name: user?.name,
    rollNo: user?.rollNo,
    student_id: user?.student_id,
  });

  useEffect(() => {
    if (focusedId && requests.length > 0) {
      const found = requests.find((r) => r.id === focusedId);
      if (found) setSelectedLeave(found);
    }
  }, [focusedId, requests]);

  const withdrawMutation = useWithdrawLeaveMutation(user?.email);
  const error = actionError || (queryError ? (queryError instanceof ApiError ? queryError.message : 'Unable to load leave requests.') : '');

  const handleWithdraw = async (id: string) => {
    setWithdrawingId(id);
    setActionError('');
    try {
      await withdrawMutation.mutateAsync(id);
      if (selectedLeave?.id === id) setSelectedLeave(null);
    } catch (err: unknown) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to withdraw leave request.');
    } finally {
      setWithdrawingId(null);
    }
  };

  const openDocument = async (docUrl: string, name?: string) => {
    try {
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('sf_token') : null;
      const res = await fetch(`${BASE_URL}${docUrl}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Unable to open attachment.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.download = name || 'leave_document';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      setActionError('Unable to download supporting document.');
    }
  };

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Leave Management"
          title="Leave Requests"
          subtitle="Track request status, review remarks, drafts, and visual approval timelines."
          actions={
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={() => refetch()} loading={loading || isFetching} className="min-h-0 h-9 px-3 text-xs">
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </Button>
              <Link
                href="/student/leave/apply"
                className="btn-pill-accent min-h-0 h-9 px-4 text-xs font-semibold flex items-center gap-2"
              >
                <Plus className="h-4 w-4" /> New Request
              </Link>
            </div>
          }
        />

        {error && (
          <Card className="mb-6 border-red-500/30 bg-red-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-red-200">
              <span className="flex items-center gap-2 min-w-0"><AlertCircle className="h-4 w-4 shrink-0 text-red-400" /> {error}</span>
              <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">Retry</Button>
            </div>
          </Card>
        )}

        <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-4 sm:gap-4">
          {(
            [
              { label: 'Approved', value: requests.filter((r) => r.status === 'approved').length, tone: 'text-emerald-400' },
              { label: 'In Review', value: requests.filter((r) => ['pending', 'under_review', 'clarification'].includes(r.status)).length, tone: 'text-amber-400' },
              { label: 'Drafts', value: requests.filter((r) => r.status === 'draft').length, tone: 'text-accent' },
              { label: 'Closed', value: requests.filter((r) => ['rejected', 'withdrawn', 'cancelled'].includes(r.status)).length, tone: 'text-red-400' },
            ]
          ).map((s) => (
            <Card key={s.label} className="p-5 text-center">
              <p className={`font-display text-2xl font-semibold tracking-tight ${s.tone}`}>{s.value}</p>
              <p className="mt-1 font-mono text-[11px] uppercase tracking-wider text-faint">{s.label}</p>
            </Card>
          ))}
        </div>

        <div className="space-y-3.5">
          {loading && (
            <Card className="py-12 text-center text-xs text-faint font-mono">Loading leave historyâ€¦</Card>
          )}
          {!loading && requests.length === 0 && (
            <Card className="py-12 text-center text-xs text-faint font-mono">
              No leave requests yet.{' '}
              <Link href="/student/leave/apply" className="text-accent underline hover:text-accent2">
                Submit your first request
              </Link>.
            </Card>
          )}
          {requests.map((req) => {
            const canWithdraw = ['draft', 'pending', 'under_review', 'clarification'].includes(req.status);
            const canEdit = ['draft', 'clarification'].includes(req.status);
            return (
              <Card key={req.id} className="flex flex-col gap-3 p-4 sm:p-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-display text-sm font-semibold text-hi">{req.category} Leave</span>
                    <Badge tone={statusTone(req.status)}>{req.rawStatus || req.status}</Badge>
                  </div>
                  <p className="flex items-center gap-1.5 text-xs font-mono text-faint">
                    <CalendarRange className="h-3.5 w-3.5 text-accent" /> {req.startDate} to {req.endDate}
                  </p>
                  <p className="text-xs leading-relaxed text-mid">{req.reason}</p>
                  {req.remarks && (
                    <p className="rounded-[6px] border border-white/5 bg-white/[0.02] px-3 py-1.5 font-mono text-[11px] text-accent">
                      Reviewer remarks: {req.remarks}
                    </p>
                  )}
                  {req.documentUrl && (
                    <button
                      type="button"
                      onClick={() => openDocument(req.documentUrl!, req.documentName)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-accent hover:underline"
                    >
                      <Paperclip className="h-3 w-3" /> {req.documentName || 'View supporting document'}
                    </button>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-start gap-2 font-mono text-[11px] text-faint sm:items-end">
                  <p>{req.createdAt ? new Date(req.createdAt).toLocaleDateString() : req.startDate}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" onClick={() => setSelectedLeave(req)} className="min-h-0 h-7 px-3 text-[11px]">
                      Timeline
                    </Button>
                    {canEdit && (
                      <Link
                        href={`/student/leave/apply?edit=${encodeURIComponent(req.id)}`}
                        className="btn-pill-accent min-h-0 h-7 px-3 text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Edit3 className="h-3 w-3" /> {req.status === 'draft' ? 'Edit & Submit' : 'Respond'}
                      </Link>
                    )}
                    {canWithdraw && (
                      <Button
                        type="button"
                        variant="danger"
                        loading={withdrawingId === req.id}
                        onClick={() => handleWithdraw(req.id)}
                        className="min-h-0 h-7 px-3 text-[11px]"
                      >
                        <Undo2 className="h-3 w-3" /> Withdraw
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>

        <Modal open={Boolean(selectedLeave)} onClose={() => setSelectedLeave(null)} title="Leave Request Timeline" wide>
          {selectedLeave && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-edge bg-surface/50 p-3.5">
                <div>
                  <p className="font-display text-sm font-semibold text-hi">{selectedLeave.category} Leave</p>
                  <p className="font-mono text-[11px] text-mid">{selectedLeave.startDate} â†’ {selectedLeave.endDate}</p>
                </div>
                <Badge tone={statusTone(selectedLeave.status)}>{selectedLeave.rawStatus || selectedLeave.status}</Badge>
              </div>
              <p className="text-xs text-hi leading-relaxed">{selectedLeave.reason}</p>
              <div className="space-y-2.5">
                {(selectedLeave.statusHistory && selectedLeave.statusHistory.length > 0
                  ? selectedLeave.statusHistory
                  : [{ status: selectedLeave.rawStatus || selectedLeave.status, note: 'Request recorded', timestamp: selectedLeave.createdAt }]
                ).map((entry: any, i: number) => (
                  <div key={i} className="flex items-start gap-3 rounded-[6px] border border-edge/60 bg-white/[0.02] p-3">
                    {String(entry.status).toLowerCase() === 'approved' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : String(entry.status).toLowerCase() === 'rejected' ? (
                      <XCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="h-4 w-4 text-accent shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-hi">{entry.status}</span>
                        <span className="font-mono text-[10px] text-faint">
                          {entry.timestamp ? new Date(entry.timestamp).toLocaleString() : ''}
                        </span>
                      </div>
                      {entry.note && <p className="text-xs text-mid mt-0.5">{entry.note}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Modal>
      </MotionPage>
    </DashboardLayout>
  );
}
