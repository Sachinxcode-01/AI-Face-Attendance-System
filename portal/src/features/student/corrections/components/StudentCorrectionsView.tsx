'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { SkeletonTable } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import {
  useStudentAttendanceQuery,
  useStudentDisputesQuery,
} from '@/features/student/attendance/attendance.queries';
import {
  MessageSquareWarning,
  Plus,
  Upload,
  CheckCircle2,
  XCircle,
  Clock,
  FileText,
  RefreshCw,
} from 'lucide-react';

const CATEGORIES = [
  { value: 'marked_absent_in_error', label: 'Marked absent despite attending' },
  { value: 'valid_checkin_not_recorded', label: 'Valid check-in not recorded' },
  { value: 'incorrect_subject', label: 'Incorrect subject attribution' },
  { value: 'incorrect_late', label: 'Incorrect late classification' },
  { value: 'technical_failure', label: 'Technical / QR submission failure' },
  { value: 'other', label: 'Other authorised reason' },
];

export function StudentCorrectionsView() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const focusedId = searchParams.get('id');

  const { data: disputes = [], isLoading, error: queryError, refetch } = useStudentDisputesQuery(user?.email);
  const { data: attData } = useStudentAttendanceQuery(user?.email, { limit: 60 });
  const records = attData?.records || [];

  const [selectedDispute, setSelectedDispute] = useState<any | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDraft, setEditingDraft] = useState<any | null>(null);

  const [sessionId, setSessionId] = useState('');
  const [subject, setSubject] = useState('');
  const [reasonCategory, setReasonCategory] = useState('marked_absent_in_error');
  const [requestedStatus, setRequestedStatus] = useState<'Present' | 'Excused' | 'Late'>('Present');
  const [reason, setReason] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceName, setEvidenceName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  useEffect(() => {
    if (focusedId && disputes.length > 0) {
      const match = disputes.find((d: any) => (d.id || d._id) === focusedId);
      if (match) setSelectedDispute(match);
    }
  }, [focusedId, disputes]);

  const invalidateAll = async () => {
    await qc.invalidateQueries({ queryKey: studentKeys.disputes(user?.email) });
    await qc.invalidateQueries({ queryKey: studentKeys.dashboard(user?.email) });
    await qc.invalidateQueries({ queryKey: studentKeys.attendance(user?.email) });
  };

  const openNewModal = () => {
    setEditingDraft(null);
    setSessionId(records[0]?.session_id || '');
    setSubject(records[0]?.subject || '');
    setReasonCategory('marked_absent_in_error');
    setRequestedStatus('Present');
    setReason('');
    setEvidenceUrl('');
    setEvidenceName('');
    setModalOpen(true);
  };

  const openDraftEdit = (d: any) => {
    setEditingDraft(d);
    setSessionId(d.session_id || '');
    setSubject(d.subject || '');
    setReasonCategory(d.reason_category || 'other');
    setRequestedStatus((d.requested_status as 'Present' | 'Excused' | 'Late') || 'Present');
    setReason(d.reason || '');
    setEvidenceUrl(d.evidence_url || '');
    setEvidenceName(d.evidence_name || '');
    setModalOpen(true);
  };

  const handleUploadEvidence = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.attendance.disputes.uploadEvidence(fd);
      setEvidenceUrl(res.evidence_url);
      setEvidenceName(res.evidence_name);
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Evidence upload failed.' });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSave = async (asDraft: boolean) => {
    if (!sessionId.trim()) {
      setFeedback({ type: 'err', msg: 'Please select an attendance record or provide a session ID.' });
      return;
    }
    if (reason.trim().length < 5) {
      setFeedback({ type: 'err', msg: 'Please explain your correction reason (at least 5 characters).' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      if (editingDraft) {
        await api.attendance.disputes.update(editingDraft.id || editingDraft._id, {
          reason: reason.trim(),
          requested_status: requestedStatus,
          evidence_url: evidenceUrl || undefined,
          evidence_name: evidenceName || undefined,
          submit: !asDraft,
        });
      } else {
        await api.attendance.disputes.create({
          session_id: sessionId.trim(),
          subject: subject.trim() || undefined,
          reason_category: reasonCategory,
          reason: reason.trim(),
          requested_status: requestedStatus,
          evidence_url: evidenceUrl || undefined,
          evidence_name: evidenceName || undefined,
          save_as_draft: asDraft,
        });
      }
      setModalOpen(false);
      await invalidateAll();
      setFeedback({
        type: 'ok',
        msg: asDraft ? 'Correction draft saved.' : 'Correction request submitted for faculty review.',
      });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Unable to save correction request.' });
    } finally {
      setSaving(false);
    }
  };

  const handleWithdraw = async (id: string) => {
    try {
      await api.attendance.disputes.withdraw(id);
      if (selectedDispute && (selectedDispute.id || selectedDispute._id) === id) {
        setSelectedDispute(null);
      }
      await invalidateAll();
      setFeedback({ type: 'ok', msg: 'Correction request withdrawn.' });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Failed to withdraw correction request.' });
    }
  };

  const statusTone = (status: string) => {
    const s = status.toLowerCase();
    if (s === 'approved') return 'success';
    if (s === 'rejected') return 'danger';
    if (s === 'withdrawn' || s === 'draft') return 'neutral';
    return 'warning';
  };

  const error = queryError ? (queryError instanceof ApiError ? queryError.message : 'Failed to load correction requests.') : '';

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Attendance Corrections"
          title="Correction & Dispute Centre"
          subtitle="Report attendance discrepancies for authoritative faculty or admin review. Official attendance recalculates automatically upon approval."
          actions={
            <Button onClick={openNewModal} className="min-h-0 h-9 px-4 text-xs">
              <Plus className="h-3.5 w-3.5" /> New Correction Request
            </Button>
          }
        />

        {feedback && (
          <Card className={`mb-5 p-4 text-xs flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}>
            <span>{feedback.msg}</span>
            <button type="button" onClick={() => setFeedback(null)} className="underline text-[11px]">Dismiss</button>
          </Card>
        )}

        {isLoading ? (
          <SkeletonTable rows={5} />
        ) : error ? (
          <Card className="border-red-500/30 bg-red-500/10 p-5 text-sm text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <Button variant="secondary" onClick={() => refetch()} className="min-h-0 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </Button>
          </Card>
        ) : disputes.length === 0 ? (
          <Card className="p-8">
            <EmptyState
              icon={<MessageSquareWarning className="h-6 w-6" />}
              title="No correction requests yet"
              body="Notice a missed QR check-in or wrong status in your attendance ledger? Submit a verifiable correction request here."
              action={<Button onClick={openNewModal} className="min-h-0 h-9 px-4 text-xs">Create Correction Request</Button>}
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {disputes.map((d: any) => {
              const id = d.id || d._id;
              const canEdit = ['Draft', 'Clarification'].includes(d.status);
              const canWithdraw = ['Draft', 'Pending', 'Under Review', 'Clarification'].includes(d.status);
              return (
                <Card key={id} className="p-5">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-semibold text-hi">{d.subject || 'Class Session'}</h3>
                        <Badge tone={statusTone(d.status)}>{d.status}</Badge>
                        <Badge tone="neutral">Request: {d.requested_status || 'Present'}</Badge>
                      </div>
                      <p className="text-xs text-mid">{d.reason}</p>
                      <p className="font-mono text-[11px] text-faint">
                        Session: {d.session_id} Â· Submitted: {d.created_at ? new Date(d.created_at).toLocaleDateString() : 'Draft'}
                      </p>
                      {d.remarks && (
                        <p className="mt-2 rounded-[6px] border border-edge bg-surface/60 px-3 py-2 text-xs text-mid">
                          <span className="font-semibold text-hi">Reviewer remarks:</span> {d.remarks}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button variant="secondary" onClick={() => setSelectedDispute(d)} className="min-h-0 h-8 px-3 text-xs">
                        Timeline
                      </Button>
                      {canEdit && (
                        <Button onClick={() => openDraftEdit(d)} className="min-h-0 h-8 px-3 text-xs">
                          {d.status === 'Draft' ? 'Edit & Submit' : 'Respond'}
                        </Button>
                      )}
                      {canWithdraw && (
                        <Button variant="danger" onClick={() => handleWithdraw(id)} className="min-h-0 h-8 px-3 text-xs">
                          Withdraw
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}

        <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editingDraft ? 'Update Correction Request' : 'Request Attendance Correction'} wide>
          <div className="space-y-4">
            {!editingDraft && records.length > 0 && (
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">
                  Select Attendance Record
                </label>
                <select
                  value={sessionId}
                  onChange={(e) => {
                    const sid = e.target.value;
                    setSessionId(sid);
                    const rec = records.find((r) => r.session_id === sid);
                    if (rec) setSubject(rec.subject);
                  }}
                  className="input-bytune w-full text-sm"
                >
                  {records.map((r) => (
                    <option key={r.id} value={r.session_id || r.id}>
                      {r.date} Â· {r.subject} ({r.raw_status || r.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Reason Category</label>
                <select
                  value={reasonCategory}
                  onChange={(e) => setReasonCategory(e.target.value)}
                  className="input-bytune w-full text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Requested Status</label>
                <select
                  value={requestedStatus}
                  onChange={(e) => setRequestedStatus(e.target.value as 'Present' | 'Excused' | 'Late')}
                  className="input-bytune w-full text-sm"
                >
                  <option value="Present">Present</option>
                  <option value="Late">Late</option>
                  <option value="Excused">Excused</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Supporting Details</label>
              <textarea
                rows={4}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Describe what happened, classroom details, or technical issue..."
                className="input-bytune w-full text-sm"
              />
            </div>

            <div>
              <label className="block font-mono text-[11px] uppercase tracking-wider text-mid mb-1.5">Supporting Evidence (optional)</label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="btn-pill-glass min-h-0 h-9 px-3.5 text-xs cursor-pointer flex items-center gap-1.5">
                  <Upload className="h-3.5 w-3.5" /> {uploading ? 'Uploadingâ€¦' : 'Upload PDF / Image'}
                  <input type="file" accept=".pdf,image/png,image/jpeg,image/webp" className="hidden" onChange={handleUploadEvidence} />
                </label>
                {evidenceName && (
                  <span className="text-xs text-emerald-400 flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5" /> {evidenceName}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-edge">
              <Button variant="secondary" loading={saving} onClick={() => handleSave(true)} className="min-h-0 h-9 px-4 text-xs">
                Save Draft
              </Button>
              <Button loading={saving} onClick={() => handleSave(false)} className="min-h-0 h-9 px-4 text-xs">
                Submit for Review
              </Button>
            </div>
          </div>
        </Modal>

        <Modal open={Boolean(selectedDispute)} onClose={() => setSelectedDispute(null)} title="Correction Review Timeline" wide>
          {selectedDispute && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-edge bg-surface/50 p-3.5">
                <div>
                  <p className="font-display text-sm font-semibold text-hi">{selectedDispute.subject || 'Class Session'}</p>
                  <p className="font-mono text-[11px] text-faint">Session: {selectedDispute.session_id}</p>
                </div>
                <Badge tone={statusTone(selectedDispute.status)}>{selectedDispute.status}</Badge>
              </div>

              <div className="space-y-3">
                {(selectedDispute.audit_trail || []).map((entry: any, i: number) => (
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
                      <p className="text-xs text-mid mt-0.5">{entry.note}</p>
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
