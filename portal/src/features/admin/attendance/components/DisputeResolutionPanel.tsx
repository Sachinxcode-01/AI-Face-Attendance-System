'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { ShieldAlert, UserPlus, History } from 'lucide-react';

interface DisputeResolutionPanelProps {
  onRefreshAll: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function DisputeResolutionPanel({ onRefreshAll, onNotice, onError }: DisputeResolutionPanelProps) {
  const [disputes, setDisputes] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [slaFilter, setSlaFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [assignTarget, setAssignTarget] = useState<any | null>(null);
  const [reviewerEmail, setReviewerEmail] = useState('');
  const [trailTarget, setTrailTarget] = useState<any | null>(null);

  const loadDisputes = useCallback(async () => {
    try {
      const res = await api.admin.governanceV1.disputes.list({
        status: statusFilter,
        reason_category: categoryFilter,
        sla: slaFilter,
        q: search,
      });
      setDisputes(res?.disputes || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load disputes.');
    }
  }, [statusFilter, categoryFilter, slaFilter, search, onError]);

  useEffect(() => {
    loadDisputes();
  }, [loadDisputes]);

  const handleBulkResolve = async (action: 'approve' | 'reject' | 'escalate') => {
    if (selectedIds.length === 0) return;
    onError('');
    try {
      const res = await api.admin.governanceV1.disputes.bulkResolve({
        dispute_ids: selectedIds,
        action,
        remarks: `Bulk admin ${action}`,
      });
      onNotice(`Bulk disputes ${action}: ${res.resolved_count} resolved, ${res.rejected_count} skipped.`);
      setSelectedIds([]);
      await Promise.all([loadDisputes(), onRefreshAll()]);
    } catch (err: any) {
      onError(err?.message || 'Bulk dispute action failed.');
    }
  };

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="font-display text-sm font-bold text-white">Attendance Correction &amp; Dispute Centre ({disputes.length})</h3>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search student or subject..." className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white" />
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white">
            <option value="all">All Categories</option>
            <option value="facial_recognition_failure">Face Recognition Failure</option>
            <option value="qr_scanning_failure">QR Scan Failure</option>
            <option value="incorrect_absence">Incorrect Absence</option>
            <option value="faculty_recording_error">Faculty Error</option>
            <option value="institutional_activity">Institutional Activity</option>
            <option value="other">Other</option>
          </select>
          <select value={slaFilter} onChange={(e) => setSlaFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white">
            <option value="all">All SLAs</option>
            <option value="overdue">Overdue SLA Only</option>
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white">
            <option value="all">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Under Review">Under Review</option>
            <option value="Clarification">Clarification</option>
            <option value="Escalated">Escalated</option>
            <option value="Approved">Approved</option>
            <option value="Rejected">Rejected</option>
          </select>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              const res = await api.admin.governanceV1.disputes.scanSla();
              onNotice(`SLA Scan complete: ${res.escalated_count} overdue dispute(s) escalated.`);
              loadDisputes();
            }}
          >
            <ShieldAlert className="h-3.5 w-3.5 mr-1" /> Scan SLA
          </Button>
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-accent/30 bg-accent/10 px-3 py-2 text-xs">
          <span className="text-white">{selectedIds.length} dispute(s) selected</span>
          <div className="flex gap-2">
            <Button type="button" onClick={() => handleBulkResolve('approve')}>Bulk Approve</Button>
            <Button type="button" variant="secondary" onClick={() => handleBulkResolve('reject')}>Bulk Reject</Button>
            <Button type="button" variant="secondary" onClick={() => handleBulkResolve('escalate')}>Escalate</Button>
          </div>
        </div>
      )}

      <div className="space-y-2 text-xs">
        {disputes.length === 0 ? <p className="text-faint">No disputes found.</p> : disputes.map((d) => {
          const openState = ['pending', 'under review', 'clarification', 'escalated'].includes(String(d.status || '').toLowerCase());
          return (
            <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {openState && (
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(d.id)}
                    onChange={(e) => setSelectedIds((prev) => e.target.checked ? [...prev, d.id] : prev.filter((x) => x !== d.id))}
                    className="mt-1"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="font-semibold text-white">{d.student_name || d.student_email} â€¢ {d.subject || 'Session'} (Req: {d.requested_status})</p>
                    {(d.sla_overdue || d.sla_breached) && <Badge tone="danger">SLA Overdue</Badge>}
                    {d.escalated_to && <Badge tone="neutral">Assigned: {d.escalated_to}</Badge>}
                  </div>
                  <p className="text-faint break-words mt-0.5">{d.reason_category} â€” {d.reason}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <Badge tone={String(d.status).toLowerCase() === 'approved' ? 'success' : String(d.status).toLowerCase() === 'rejected' ? 'danger' : 'warning'}>{d.status}</Badge>
                <button type="button" onClick={() => setTrailTarget(d)} className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10">
                  <History className="h-3 w-3 inline mr-1" /> Trail
                </button>
                {openState && (
                  <>
                    <button type="button" onClick={() => { setAssignTarget(d); setReviewerEmail(d.escalated_to || ''); }} className="rounded bg-white/5 px-2 py-1 text-accent">
                      <UserPlus className="h-3 w-3 inline mr-1" /> Assign
                    </button>
                    <button type="button" onClick={async () => { await api.attendance.disputes.resolve(d.id, { action: 'approve', remarks: 'Admin Approved' }); onNotice('Dispute approved.'); await Promise.all([loadDisputes(), onRefreshAll()]); }} className="rounded bg-emerald-500/15 px-2 py-1 text-emerald-300">Approve</button>
                    <button type="button" onClick={async () => { await api.attendance.disputes.resolve(d.id, { action: 'reject', remarks: 'Admin Rejected' }); onNotice('Dispute rejected.'); await Promise.all([loadDisputes(), onRefreshAll()]); }} className="rounded bg-red-500/15 px-2 py-1 text-red-300">Reject</button>
                    <button type="button" onClick={async () => { await api.attendance.disputes.resolve(d.id, { action: 'clarification', remarks: 'Clarification required' }); onNotice('Clarification requested.'); loadDisputes(); }} className="rounded bg-white/5 px-2 py-1 text-gray-300">Clarify</button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Modal open={Boolean(assignTarget)} onClose={() => setAssignTarget(null)} title="Assign Dispute Investigator">
        {assignTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.admin.assignDispute(assignTarget.id, reviewerEmail.trim());
                onNotice(`Assigned dispute investigator: ${reviewerEmail}`);
                setAssignTarget(null);
                loadDisputes();
              } catch (err: any) { onError(err?.message || 'Failed to assign investigator.'); }
            }}
            className="space-y-3 text-xs"
          >
            <input required type="email" value={reviewerEmail} onChange={(e) => setReviewerEmail(e.target.value)} placeholder="Staff/HOD/Faculty email..." className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAssignTarget(null)}>Cancel</Button>
              <Button type="submit">Assign Investigator</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(trailTarget)} onClose={() => setTrailTarget(null)} title="Dispute Audit Trail" wide>
        {trailTarget && (
          <div className="space-y-2 text-xs max-h-72 overflow-y-auto">
            {(trailTarget.audit_trail || []).map((item: any, idx: number) => (
              <div key={idx} className="rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
                <p className="font-semibold text-white">{item.status} â€” {item.actor} ({item.role})</p>
                <p className="text-faint">{item.note} â€¢ {item.timestamp ? new Date(item.timestamp).toLocaleString() : ''}</p>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </Card>
  );
}
