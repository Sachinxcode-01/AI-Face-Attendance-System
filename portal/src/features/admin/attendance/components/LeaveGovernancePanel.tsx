'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { api, BASE_URL } from '@/lib/api';
import { CheckCircle2, XCircle, RotateCcw, RefreshCw, Paperclip } from 'lucide-react';

interface LeaveGovernancePanelProps {
  initialStatus?: string;
  onRefreshAll: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function LeaveGovernancePanel({ initialStatus = 'all', onRefreshAll, onNotice, onError }: LeaveGovernancePanelProps) {
  const [leaves, setLeaves] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [clarifyTarget, setClarifyTarget] = useState<any | null>(null);
  const [clarifyText, setClarifyText] = useState('');
  const [syncModal, setSyncModal] = useState<any | null>(null);

  const loadLeaves = useCallback(async () => {
    try {
      const res = await api.admin.governanceV1.leaves.list({
        status: statusFilter,
        category: categoryFilter,
        q: search,
      });
      setLeaves(res?.leaves || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load leave queue.');
    }
  }, [statusFilter, categoryFilter, search, onError]);

  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  const handleBulk = async (status: 'Approved' | 'Rejected') => {
    if (selectedIds.length === 0) return;
    onError('');
    try {
      const res = await api.admin.governanceV1.leaves.bulkAction({
        leave_ids: selectedIds,
        status,
        remarks: `Bulk admin ${status.toLowerCase()}`,
      });
      onNotice(`Bulk leave update: ${res.updated_count} updated, ${res.skipped_count} skipped.`);
      setSelectedIds([]);
      await Promise.all([loadLeaves(), onRefreshAll()]);
    } catch (err: any) {
      onError(err?.message || 'Bulk leave action failed.');
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="font-display text-sm font-bold text-white">Leave Applications &amp; Attendance Sync ({leaves.length})</h3>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student or reason..." className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white" />
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white">
            <option value="all">All Categories</option>
            {['Medical', 'Personal', 'Emergency', 'Academic', 'Sports', 'Institutional Activity', 'Other'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white">
            <option value="all">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Under Review">Under Review</option>
            <option value="Clarification">Clarification</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-accent/30 bg-accent/10 px-3 py-2 text-xs">
          <span className="text-white">{selectedIds.length} leave application(s) selected</span>
          <div className="flex gap-2">
            <Button type="button" onClick={() => handleBulk('Approved')}>Bulk Approve</Button>
            <Button type="button" variant="secondary" onClick={() => handleBulk('Rejected')}>Bulk Reject</Button>
          </div>
        </div>
      )}

      <div className="space-y-2 text-xs">
        {leaves.length === 0 ? <p className="text-faint">No leave applications found.</p> : leaves.map((l) => {
          const actionable = ['Pending', 'Under Review', 'Clarification'].includes(l.status);
          return (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {actionable && (
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(l.id)}
                    onChange={(e) => setSelectedIds((prev) => e.target.checked ? [...prev, l.id] : prev.filter((x) => x !== l.id))}
                    className="mt-1"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold text-white">{l.student_name || l.user_id} ({l.category})</p>
                    <span className="text-[11px] text-faint">â€¢ {l.start_date} to {l.end_date}</span>
                    {l.has_overlap && <Badge tone="warning">Overlap</Badge>}
                    {l.approval_stage && l.approval_stage !== 'completed' && <Badge tone="neutral">Stage: {l.approval_stage}</Badge>}
                    {l.document_url && (
                      <a href={`${BASE_URL}${l.document_url}`} target="_blank" rel="noreferrer" className="text-accent hover:underline inline-flex items-center gap-1 text-[11px]">
                        <Paperclip className="h-3 w-3" /> {l.document_name || 'Document'}
                      </a>
                    )}
                  </div>
                  <p className="text-faint break-words mt-0.5">{l.reason}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Badge tone={l.status === 'Approved' ? 'success' : l.status === 'Rejected' ? 'danger' : 'warning'}>{l.status}</Badge>
                {actionable && (
                  <>
                    <button type="button" onClick={async () => { await api.leave.action(l.id, 'Approved', 'Admin Approved'); onNotice('Leave approved.'); await Promise.all([loadLeaves(), onRefreshAll()]); }} className="rounded bg-emerald-500/15 px-2 py-1 text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5 inline mr-1" />Approve
                    </button>
                    <button type="button" onClick={async () => { await api.leave.action(l.id, 'Rejected', 'Admin Rejected'); onNotice('Leave rejected.'); await Promise.all([loadLeaves(), onRefreshAll()]); }} className="rounded bg-red-500/15 px-2 py-1 text-red-300">
                      <XCircle className="h-3.5 w-3.5 inline mr-1" />Reject
                    </button>
                    <button type="button" onClick={() => { setClarifyTarget(l); setClarifyText(''); }} className="rounded bg-white/5 px-2 py-1 text-gray-300">Clarify</button>
                  </>
                )}
                {l.status === 'Approved' && (
                  <button
                    type="button"
                    onClick={async () => {
                      const prev = await api.admin.governanceV1.leaves.syncPreview(l.id);
                      setSyncModal(prev);
                    }}
                    className="rounded bg-accent/15 px-2 py-1 text-accent"
                  >
                    <RefreshCw className="h-3 w-3 inline mr-1" /> Sync Sessions ({l.synced_attendance_count || 0})
                  </button>
                )}
                {['Approved', 'Rejected'].includes(l.status) && (
                  <button
                    type="button"
                    onClick={async () => {
                      const target = l.status === 'Approved' ? 'Rejected' : 'Approved';
                      await api.admin.reverseLeave(l.id, target, `Administrative reversal to ${target}`);
                      onNotice(`Leave decision reversed to ${target}.`);
                      await Promise.all([loadLeaves(), onRefreshAll()]);
                    }}
                    className="rounded bg-white/5 px-2 py-1 text-amber-300"
                  >
                    <RotateCcw className="h-3 w-3 inline mr-1" /> Reverse
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Modal open={Boolean(clarifyTarget)} onClose={() => setClarifyTarget(null)} title="Request Leave Clarification">
        {clarifyTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await api.admin.clarifyLeave(clarifyTarget.id, clarifyText.trim());
              setClarifyTarget(null);
              onNotice('Clarification request sent.');
              loadLeaves();
            }}
            className="space-y-3 text-xs"
          >
            <textarea required rows={3} value={clarifyText} onChange={(e) => setClarifyText(e.target.value)} placeholder="Ask student/guardian for supporting details..." className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setClarifyTarget(null)}>Cancel</Button>
              <Button type="submit">Send Request</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(syncModal)} onClose={() => setSyncModal(null)} title="Synchronize Approved Leave to Sessions" wide>
        {syncModal && (
          <div className="space-y-3 text-xs">
            <p className="text-mid">Found <strong className="text-white">{syncModal.total_sessions}</strong> session(s) in {syncModal.date_range} ({syncModal.syncable_count} unfinalised eligible to mark as <strong className="text-emerald-300">Approved leave</strong>).</p>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {(syncModal.sessions || []).map((s: any) => (
                <div key={s.session_id} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
                  <span>{s.subject} â€¢ {s.start_time ? new Date(s.start_time).toLocaleString() : 'â€”'}</span>
                  <Badge tone={s.eligible_for_sync ? 'warning' : 'neutral'}>{s.current_status} {s.is_finalised ? '(Finalised Locked)' : ''}</Badge>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setSyncModal(null)}>Close</Button>
              <Button
                type="button"
                disabled={!syncModal.syncable_count}
                onClick={async () => {
                  const res = await api.admin.governanceV1.leaves.syncCommit(syncModal.leave_id);
                  onNotice(`Synchronized ${res.synced_count} attendance record(s) to Approved leave.`);
                  setSyncModal(null);
                  await Promise.all([loadLeaves(), onRefreshAll()]);
                }}
              >
                Commit Leave Sync
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </Card>
  );
}
