'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { ShieldAlert, Lock, Unlock, Search } from 'lucide-react';
import { attendanceCmdApi } from '../api/attendance.api';

interface GovernanceWorkflowsPanelProps {
  onRefreshDashboard: () => Promise<void> | void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function GovernanceWorkflowsPanel({ onRefreshDashboard, onNotice, onError }: GovernanceWorkflowsPanelProps) {
  const [anomalies, setAnomalies] = useState<any[]>([]);
  const [reconciliations, setReconciliations] = useState<any[]>([]);
  const [locks, setLocks] = useState<any[]>([]);

  const [finaliseScope, setFinaliseScope] = useState({ scope: 'section', department: '', section: '', subject: '', reason: '' });
  const [reopenTarget, setReopenTarget] = useState<any | null>(null);
  const [reopenReason, setReopenReason] = useState('');

  const [reconcileTarget, setReconcileTarget] = useState<any | null>(null);
  const [reconcileStatus, setReconcileStatus] = useState('Present');
  const [reconcileReason, setReconcileReason] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [aRes, rRes, lRes] = await Promise.all([
        attendanceCmdApi.anomalies('all').catch(() => ({ anomalies: [] })),
        attendanceCmdApi.reconciliations('all').catch(() => ({ reconciliations: [] })),
        attendanceCmdApi.locks().catch(() => ({ locks: [] })),
      ]);
      setAnomalies(aRes?.anomalies || []);
      setReconciliations(rRes?.reconciliations || []);
      setLocks(lRes?.locks || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load governance queues.');
    }
  }, [onError]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleFinaliseScope = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    try {
      const res = await attendanceCmdApi.finaliseScope(finaliseScope);
      onNotice(`Locked ${res.lock?.locked_record_count ?? 0} record(s) across ${res.lock?.locked_session_count ?? 0} session(s).`);
      setFinaliseScope({ scope: 'section', department: '', section: '', subject: '', reason: '' });
      await Promise.all([loadAll(), onRefreshDashboard()]);
    } catch (err: any) {
      onError(err?.message || 'Scope finalisation failed.');
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-400" /> Attendance Anomalies ({anomalies.length})
          </h3>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              onError('');
              try {
                const res = await attendanceCmdApi.scanAnomalies();
                onNotice(`Scanned ${res.scanned_sessions} session(s); ${res.newly_detected} new anomaly(ies) flagged.`);
                await Promise.all([loadAll(), onRefreshDashboard()]);
              } catch (err: any) { onError(err?.message || 'Anomaly scan failed.'); }
            }}
          >
            <Search className="h-3.5 w-3.5 mr-1" /> Run Anomaly Scan
          </Button>
        </div>
        <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
          {anomalies.length === 0 ? <p className="text-faint">No attendance anomalies detected.</p> : anomalies.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-[#08080c] p-3">
              <div>
                <p className="font-semibold text-white">{a.summary}</p>
                <p className="text-[11px] text-faint">{a.anomaly_type} â€¢ Severity: {a.severity} â€¢ {a.department || 'All Depts'}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={a.status === 'resolved' ? 'success' : a.severity === 'high' ? 'danger' : 'warning'}>{a.status}</Badge>
                {a.status !== 'resolved' && a.status !== 'dismissed' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await attendanceCmdApi.resolveAnomaly(a.id, { status: 'resolved', resolution_note: 'Verified and cleared by administrator' });
                      onNotice('Anomaly resolved.');
                      await Promise.all([loadAll(), onRefreshDashboard()]);
                    }}
                    className="rounded bg-emerald-500/15 px-2.5 py-1 text-emerald-300"
                  >
                    Resolve
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-sm font-bold text-white">Attendance Reconciliation Queue ({reconciliations.length})</h3>
          <Button
            type="button"
            variant="secondary"
            onClick={async () => {
              onError('');
              try {
                const res = await attendanceCmdApi.scanReconciliation();
                onNotice(`Scanned sessions; ${res.newly_flagged} reconciliation discrepancy(ies) queued.`);
                await Promise.all([loadAll(), onRefreshDashboard()]);
              } catch (err: any) { onError(err?.message || 'Reconciliation scan failed.'); }
            }}
          >
            Detect Discrepancies
          </Button>
        </div>
        <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
          {reconciliations.length === 0 ? <p className="text-faint">No reconciliation discrepancies queued.</p> : reconciliations.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-[#08080c] p-3">
              <div>
                <p className="font-semibold text-white">{r.student_email} â€¢ {r.subject}</p>
                <p className="text-[11px] text-faint">{r.detected_source_a}: {r.status_a} vs {r.detected_source_b}: {r.status_b}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={r.status === 'reconciled' ? 'success' : r.status === 'rejected' ? 'neutral' : 'warning'}>{r.status}</Badge>
                {['pending', 'in_review'].includes(r.status) && (
                  <button
                    type="button"
                    onClick={() => { setReconcileTarget(r); setReconcileStatus('Present'); setReconcileReason(''); }}
                    className="rounded bg-accent/15 px-2.5 py-1 text-accent"
                  >
                    Reconcile
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <h3 className="font-display text-sm font-bold text-white mb-3 flex items-center gap-2">
          <Lock className="h-4 w-4 text-accent" /> Institutional Attendance Finalisation &amp; Locks ({locks.length})
        </h3>
        <form onSubmit={handleFinaliseScope} className="grid grid-cols-1 sm:grid-cols-5 gap-2 mb-4 text-xs">
          <select value={finaliseScope.scope} onChange={(e) => setFinaliseScope({ ...finaliseScope, scope: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="section">Section Scope</option>
            <option value="subject">Subject Scope</option>
            <option value="date_range">Institution Wide</option>
          </select>
          <input value={finaliseScope.department} onChange={(e) => setFinaliseScope({ ...finaliseScope, department: e.target.value })} placeholder="Department (optional)" className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input value={finaliseScope.section} onChange={(e) => setFinaliseScope({ ...finaliseScope, section: e.target.value })} placeholder="Section (optional)" className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input required minLength={5} value={finaliseScope.reason} onChange={(e) => setFinaliseScope({ ...finaliseScope, reason: e.target.value })} placeholder="Lock reason (min 5 chars)..." className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <Button type="submit">Finalise &amp; Lock</Button>
        </form>
        <div className="space-y-2 text-xs max-h-60 overflow-y-auto">
          {locks.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-[#08080c] p-3">
              <div>
                <p className="font-semibold text-white uppercase">{l.scope} Lock ({l.locked_record_count} records / {l.locked_session_count} sessions)</p>
                <p className="text-[11px] text-faint">By {l.locked_by} â€¢ {l.reason}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={l.status === 'finalised' ? 'success' : 'warning'}>{l.status}</Badge>
                {l.status === 'finalised' && (
                  <button type="button" onClick={() => { setReopenTarget(l); setReopenReason(''); }} className="rounded bg-amber-500/15 px-2.5 py-1 text-amber-300">
                    <Unlock className="h-3 w-3 inline mr-1" /> Reopen
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Modal open={Boolean(reconcileTarget)} onClose={() => setReconcileTarget(null)} title="Reconcile Attendance Discrepancy">
        {reconcileTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await attendanceCmdApi.resolveReconciliation(reconcileTarget.id, {
                  action: 'reconcile',
                  resolved_status: reconcileStatus,
                  reason: reconcileReason,
                });
                onNotice('Attendance discrepancy reconciled.');
                setReconcileTarget(null);
                await Promise.all([loadAll(), onRefreshDashboard()]);
              } catch (err: any) { onError(err?.message || 'Reconciliation failed.'); }
            }}
            className="space-y-3 text-xs"
          >
            <p className="text-mid">Resolve for <strong className="text-white">{reconcileTarget.student_email}</strong> ({reconcileTarget.subject})</p>
            <select value={reconcileStatus} onChange={(e) => setReconcileStatus(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              {['Present', 'Absent', 'Late', 'Excused', 'Approved leave', 'Medical leave'].map((st) => <option key={st} value={st}>{st}</option>)}
            </select>
            <textarea required minLength={5} rows={3} value={reconcileReason} onChange={(e) => setReconcileReason(e.target.value)} placeholder="Audit justification (min 5 chars)..." className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setReconcileTarget(null)}>Cancel</Button>
              <Button type="submit">Commit Reconciliation</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(reopenTarget)} onClose={() => setReopenTarget(null)} title="Controlled Reopening of Finalised Lock">
        {reopenTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await attendanceCmdApi.reopenLock(reopenTarget.id, reopenReason);
                onNotice('Finalised lock reopened into under_review with full audit trail.');
                setReopenTarget(null);
                await Promise.all([loadAll(), onRefreshDashboard()]);
              } catch (err: any) { onError(err?.message || 'Reopen failed.'); }
            }}
            className="space-y-3 text-xs"
          >
            <p className="text-amber-200">Reopening unlocks records for audited administrative review. Provide at least 10 characters justification.</p>
            <textarea required minLength={10} rows={3} value={reopenReason} onChange={(e) => setReopenReason(e.target.value)} placeholder="Mandatory reopening justification..." className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setReopenTarget(null)}>Cancel</Button>
              <Button type="submit">Unlock &amp; Reopen</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
