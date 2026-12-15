'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { attendanceCmdApi } from '../api/attendance.api';

interface ManualBulkMarkingPanelProps {
  sessions: any[];
  initialSessionId?: string;
  onRefresh: () => Promise<void> | void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const MARK_STATUSES = ['Present', 'Absent', 'Late', 'Excused', 'Approved leave', 'Medical leave', 'Half-day'];

export function ManualBulkMarkingPanel({
  sessions,
  initialSessionId,
  onRefresh,
  onNotice,
  onError,
}: ManualBulkMarkingPanelProps) {
  const [selectedSessionId, setSelectedSessionId] = useState(initialSessionId || '');
  const [roster, setRoster] = useState<any[]>([]);
  const [statusMap, setStatusMap] = useState<Record<string, string>>({});
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({});
  const [draftId, setDraftId] = useState<string | null>(null);
  const [batchReason, setBatchReason] = useState('Administrative attendance marking');
  const [overrideEligibility, setOverrideEligibility] = useState(false);
  const [confirmFinalised, setConfirmFinalised] = useState(false);
  const [loadingRoster, setLoadingRoster] = useState(false);

  const [previewData, setPreviewData] = useState<any | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [csvText, setCsvText] = useState('student_email,status,reason\n');
  const [csvPreview, setCsvPreview] = useState<any | null>(null);

  useEffect(() => {
    if (initialSessionId && initialSessionId !== selectedSessionId) {
      setSelectedSessionId(initialSessionId);
    }
  }, [initialSessionId, selectedSessionId]);

  const loadSessionSheet = useCallback(async (sid: string) => {
    if (!sid) return;
    setLoadingRoster(true);
    onError('');
    try {
      const [rRes, dRes] = await Promise.all([
        attendanceCmdApi.eligibleRoster(sid),
        attendanceCmdApi.getDraft(sid).catch(() => ({ draft: null })),
      ]);
      const items = rRes?.roster || [];
      setRoster(items);
      const nextStatus: Record<string, string> = {};
      const nextReason: Record<string, string> = {};
      for (const item of items) {
        if (item.status && item.status !== 'Unrecorded') nextStatus[item.student_email] = item.status;
      }
      if (dRes?.draft) {
        setDraftId(dRes.draft.id);
        if (dRes.draft.batch_reason) setBatchReason(dRes.draft.batch_reason);
        for (const e of dRes.draft.entries || []) {
          nextStatus[e.student_email] = e.status;
          if (e.reason) nextReason[e.student_email] = e.reason;
        }
      } else {
        setDraftId(null);
      }
      setStatusMap(nextStatus);
      setReasonMap(nextReason);
    } catch (err: any) {
      onError(err?.message || 'Failed to load session marking sheet.');
    } finally {
      setLoadingRoster(false);
    }
  }, [onError]);

  useEffect(() => {
    if (selectedSessionId) loadSessionSheet(selectedSessionId);
  }, [selectedSessionId, loadSessionSheet]);

  const buildEntries = () =>
    roster
      .filter((r) => Boolean(statusMap[r.student_email]))
      .map((r) => ({
        student_email: r.student_email,
        status: statusMap[r.student_email],
        previous_status: r.status,
        reason: reasonMap[r.student_email] || undefined,
      }));

  const handleBulkFill = (status: string) => {
    const next = { ...statusMap };
    for (const r of roster) {
      if (r.eligible || overrideEligibility) next[r.student_email] = status;
    }
    setStatusMap(next);
  };

  const handleSaveDraft = async () => {
    if (!selectedSessionId) return;
    onError('');
    try {
      const res = await attendanceCmdApi.saveDraft({
        session_id: selectedSessionId,
        entries: buildEntries(),
        batch_reason: batchReason,
      });
      setDraftId(res.draft?.id || null);
      onNotice('Manual attendance draft saved.');
    } catch (err: any) {
      onError(err?.message || 'Failed to save draft.');
    }
  };

  const handlePreviewImpact = async () => {
    const entries = buildEntries();
    if (!selectedSessionId || entries.length === 0) {
      onError('Select at least one student status before previewing.');
      return;
    }
    onError('');
    try {
      const res = await attendanceCmdApi.previewImpact({
        session_id: selectedSessionId,
        entries,
        batch_reason: batchReason,
        override_eligibility: overrideEligibility,
        confirm_finalised_override: confirmFinalised,
      });
      setPreviewData(res);
    } catch (err: any) {
      onError(err?.message || 'Impact preview failed.');
    }
  };

  const handleCommit = async () => {
    const entries = buildEntries();
    if (!selectedSessionId || entries.length === 0) return;
    setSubmitting(true);
    onError('');
    try {
      const res = await (entries.length > 1 ? attendanceCmdApi.recordBulk : attendanceCmdApi.recordManual)({
        session_id: selectedSessionId,
        entries,
        batch_reason: batchReason,
        override_eligibility: overrideEligibility,
        confirm_finalised_override: confirmFinalised,
        draft_id: draftId,
      });
      onNotice(`Committed ${res.updated_count} attendance record(s) (${res.rejected_count} rejected).`);
      setPreviewData(null);
      await loadSessionSheet(selectedSessionId);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Failed to commit attendance sheet.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-sm font-bold text-white">Manual &amp; Bulk Attendance Sheet</h3>
            <p className="text-[11px] text-faint">Eligible roster validation, draft saving, change-impact preview, and audited batch commit.</p>
          </div>
          <select
            value={selectedSessionId}
            onChange={(e) => setSelectedSessionId(e.target.value)}
            className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-xs text-white min-w-[260px]"
          >
            <option value="">-- Select Attendance Session --</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.subject} {s.section ? `(Sec ${s.section})` : ''} â€” {s.status} ({s.teacher_name})
              </option>
            ))}
          </select>
        </div>

        {selectedSessionId && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" onClick={() => handleBulkFill('Present')}>Mark Eligible Present</Button>
              <Button type="button" variant="secondary" onClick={() => handleBulkFill('Absent')}>Mark Eligible Absent</Button>
              <Button type="button" variant="secondary" onClick={handleSaveDraft}>Save Draft</Button>
              <Button type="button" variant="secondary" onClick={handlePreviewImpact}>Preview Impact</Button>
              <Button type="button" loading={submitting} onClick={handleCommit}>Commit Sheet</Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                value={batchReason}
                onChange={(e) => setBatchReason(e.target.value)}
                placeholder="Batch audit reason..."
                className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
              />
              <div className="flex flex-wrap items-center gap-4 text-gray-300">
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={overrideEligibility} onChange={(e) => setOverrideEligibility(e.target.checked)} />
                  <span>Override enrolment hold/eligibility</span>
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={confirmFinalised} onChange={(e) => setConfirmFinalised(e.target.checked)} />
                  <span>Confirm finalised override</span>
                </label>
              </div>
            </div>

            {loadingRoster ? (
              <p className="text-faint py-4">Loading session eligible roster...</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {roster.map((r) => (
                  <div key={r.student_email} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-[#08080c] p-2.5">
                    <div>
                      <p className="font-semibold text-white">{r.full_name} <span className="text-faint font-normal">â€¢ {r.student_id || r.student_email}</span></p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <Badge tone={r.eligible ? 'success' : 'warning'}>{r.eligible ? 'Eligible' : r.eligibility_reason}</Badge>
                        <span className="text-[11px] text-faint">Current: {r.status}</span>
                        {r.is_finalised && <Badge tone="neutral">Finalised</Badge>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={statusMap[r.student_email] || ''}
                        onChange={(e) => setStatusMap({ ...statusMap, [r.student_email]: e.target.value })}
                        className="rounded-[6px] border border-white/10 bg-white/5 px-2.5 py-1.5 text-white"
                      >
                        <option value="">Skip / Unchanged</option>
                        {MARK_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                      <input
                        value={reasonMap[r.student_email] || ''}
                        onChange={(e) => setReasonMap({ ...reasonMap, [r.student_email]: e.target.value })}
                        placeholder="Optional row note..."
                        className="rounded-[6px] border border-white/10 bg-white/5 px-2.5 py-1.5 text-white w-40"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Card>

      <Card>
        <h3 className="font-display text-sm font-bold text-white mb-2">Bulk CSV Attendance Import</h3>
        <p className="text-[11px] text-faint mb-3">Paste CSV rows (`student_email,status,reason` and optional `session_id` column). Uses selected session as default when omitted.</p>
        <textarea
          rows={4}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          className="w-full rounded-[6px] border border-white/10 bg-[#08080c] p-3 font-mono text-xs text-white mb-3"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              onError('');
              try {
                const res = await attendanceCmdApi.importPreview({ csv_text: csvText, default_session_id: selectedSessionId || undefined });
                setCsvPreview(res);
              } catch (err: any) { onError(err?.message || 'CSV dry-run failed.'); }
            }}
          >
            Validate CSV Import
          </Button>
          <Button
            type="button"
            onClick={async () => {
              onError('');
              try {
                const res = await attendanceCmdApi.importCommit({ csv_text: csvText, default_session_id: selectedSessionId || undefined, batch_reason: 'CSV Attendance Import' });
                onNotice(`Imported ${res.imported_count} record(s), rejected ${res.rejected_count}.`);
                setCsvPreview(null);
                await onRefresh();
              } catch (err: any) { onError(err?.message || 'CSV commit failed.'); }
            }}
          >
            Commit Valid CSV Rows
          </Button>
        </div>
        {csvPreview && (
          <div className="mt-3 rounded-[6px] border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-indigo-200">
            Dry-Run Summary: {csvPreview.valid_count} valid / {csvPreview.error_count} errors out of {csvPreview.total_rows} row(s).
          </div>
        )}
      </Card>

      <Modal open={Boolean(previewData)} onClose={() => setPreviewData(null)} title="Attendance Change Impact Preview" wide>
        {previewData && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-3 rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <span>Creates: <strong className="text-emerald-300">{previewData.summary?.creates ?? 0}</strong></span>
              <span>Updates: <strong className="text-amber-300">{previewData.summary?.updates ?? 0}</strong></span>
              <span>Blocked: <strong className="text-red-300">{previewData.summary?.blocked_count ?? 0}</strong></span>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-1.5">
              {(previewData.rows || []).map((row: any, idx: number) => (
                <div key={idx} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
                  <span>{row.student_name || row.student_email}</span>
                  {row.valid ? (
                    <span className="text-gray-300">
                      {row.previous_status} â†’ <strong className="text-white">{row.next_status}</strong> ({row.before_percentage ?? 'â€”'}% â†’ {row.after_percentage ?? 'â€”'}%)
                    </span>
                  ) : (
                    <span className="text-red-300">{row.reason}</span>
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setPreviewData(null)}>Close</Button>
              <Button type="button" loading={submitting} onClick={handleCommit}>Confirm &amp; Commit</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
