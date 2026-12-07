'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { CommandKpiStrip } from '@/features/admin/attendance/components/CommandKpiStrip';
import { LiveMonitorSessionsPanel } from '@/features/admin/attendance/components/LiveMonitorSessionsPanel';
import { ManualBulkMarkingPanel } from '@/features/admin/attendance/components/ManualBulkMarkingPanel';
import { AnalyticsShortagesPanel } from '@/features/admin/attendance/components/AnalyticsShortagesPanel';
import { GovernanceWorkflowsPanel } from '@/features/admin/attendance/components/GovernanceWorkflowsPanel';
import { attendanceCmdApi } from '@/features/admin/attendance/api/attendance.api';
import { useAttendanceLive } from '@/hooks/useAttendanceLive';
import { api } from '@/lib/api';
import { Edit3, Ban, CheckCircle2, XCircle, RotateCcw } from 'lucide-react';

type CommandTab = 'ledger' | 'sessions' | 'marking' | 'shortages' | 'governance' | 'policy' | 'leaves' | 'disputes';

export default function AdminAttendancePolicyPage() {
  const [tab, setTab] = useState<CommandTab>('ledger');

  const [dashboard, setDashboard] = useState<any>(null);
  const [liveSessions, setLiveSessions] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [markingSessionId, setMarkingSessionId] = useState<string>('');
  const [lastPulse, setLastPulse] = useState<string | null>(null);

  const [ledger, setLedger] = useState<any[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerStatus, setLedgerStatus] = useState('all');
  const [ledgerMethod, setLedgerMethod] = useState('all');
  const [ledgerDept, setLedgerDept] = useState('');
  const [ledgerSection, setLedgerSection] = useState('');
  const [ledgerSubject, setLedgerSubject] = useState('');

  const [disputes, setDisputes] = useState<any[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [leaveStatusFilter, setLeaveStatusFilter] = useState('all');
  const [policy, setPolicy] = useState<any>({ min_percentage: 75, late_counts_as_present: true, excused_counts_as_present: true, approved_leave_counts_as_present: false, dispute_deadline_days: 14 });
  const [policyPreview, setPolicyPreview] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [correctModal, setCorrectModal] = useState<any | null>(null);
  const [correctAction, setCorrectAction] = useState<'correct' | 'void'>('correct');
  const [correctStatus, setCorrectStatus] = useState('Present');
  const [correctReason, setCorrectReason] = useState('');
  const [confirmOverride, setConfirmOverride] = useState(false);

  const [ledgerError, setLedgerError] = useState('');
  const [policyDirty, setPolicyDirty] = useState(false);
  const ledgerReqIdRef = useRef(0);
  const previewReqIdRef = useRef(0);
  const policyDraftRef = useRef(policy);
  policyDraftRef.current = policy;

  const [clarifyTarget, setClarifyTarget] = useState<any | null>(null);
  const [clarifyText, setClarifyText] = useState('');
  const [clarifyError, setClarifyError] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    const st = sp.get('status');
    if (t && ['ledger', 'sessions', 'marking', 'shortages', 'governance', 'policy', 'leaves', 'disputes'].includes(t)) {
      setTab(t as CommandTab);
    }
    if (st) setLeaveStatusFilter(st);
  }, []);

  const loadCommandOverview = useCallback(async () => {
    try {
      const [dRes, lRes, sRes] = await Promise.all([
        attendanceCmdApi.dashboard().catch(() => null),
        attendanceCmdApi.liveMonitor().catch(() => ({ live_sessions: [] })),
        attendanceCmdApi.sessions({ limit: 50 }).catch(() => ({ sessions: [] })),
      ]);
      if (dRes) setDashboard(dRes);
      setLiveSessions(lRes?.live_sessions || []);
      setSessions(sRes?.sessions || []);
    } catch {
      // Handled per-call cleanly
    }
  }, []);

  const loadLedger = useCallback(async () => {
    const reqId = ++ledgerReqIdRef.current;
    setLoading(true);
    setLedgerError('');
    try {
      const attRes = await attendanceCmdApi.records({
        page: ledgerPage,
        limit: 25,
        q: ledgerSearch,
        status: ledgerStatus,
        source: ledgerMethod,
        department: ledgerDept,
        section: ledgerSection,
        subject: ledgerSubject,
      });
      if (reqId !== ledgerReqIdRef.current) return;
      setLedger(attRes?.records || []);
      setLedgerTotal(attRes?.total || 0);
    } catch (err: any) {
      if (reqId !== ledgerReqIdRef.current) return;
      setLedgerError(err?.message || 'Failed to load attendance ledger.');
    } finally {
      if (reqId === ledgerReqIdRef.current) setLoading(false);
    }
  }, [ledgerPage, ledgerSearch, ledgerStatus, ledgerMethod, ledgerDept, ledgerSection, ledgerSubject]);

  const loadLeaves = useCallback(async () => {
    try {
      const lRes = await api.admin.leaves(leaveStatusFilter);
      setLeaves(lRes?.leaves || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load leave applications.');
    }
  }, [leaveStatusFilter]);

  const loadDisputes = useCallback(async () => {
    try {
      const dRes = await api.admin.disputes();
      setDisputes(dRes?.disputes || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load disputes.');
    }
  }, []);

  const loadPolicy = useCallback(async (force = false) => {
    try {
      const pRes = await api.admin.policy.get();
      if (pRes?.policy && (force || !policyDirty)) {
        setPolicy((prev: any) => ({ ...prev, ...pRes.policy }));
      }
      setHistory(pRes?.history || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load attendance policy.');
    }
  }, [policyDirty]);

  const loadAll = useCallback(async (forcePolicy = false) => {
    setError('');
    await Promise.all([loadCommandOverview(), loadLedger(), loadLeaves(), loadDisputes(), loadPolicy(forcePolicy)]);
  }, [loadCommandOverview, loadLedger, loadLeaves, loadDisputes, loadPolicy]);

  useEffect(() => { loadCommandOverview(); }, [loadCommandOverview]);
  useEffect(() => { loadLedger(); }, [loadLedger]);
  useEffect(() => { loadLeaves(); }, [loadLeaves]);
  useEffect(() => { loadDisputes(); }, [loadDisputes]);
  useEffect(() => { loadPolicy(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const { isConnected } = useAttendanceLive({
    channel: 'live-logs',
    invalidateStudentCache: false,
    onEvent: (evt) => {
      setLastPulse(`${evt.type} @ ${new Date().toLocaleTimeString()}`);
      loadCommandOverview();
      if (tab === 'ledger') loadLedger();
    },
  });

  useEffect(() => {
    const id = setInterval(() => {
      if (!isConnected) loadCommandOverview();
    }, 15000);
    return () => clearInterval(id);
  }, [isConnected, loadCommandOverview]);

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.admin.policy.update({ ...policy, reason: reason || 'Admin policy update' });
      setNotice(`Policy v${res.version} published.`);
      setReason('');
      setPolicyDirty(false);
      setPolicyPreview(null);
      await Promise.all([loadPolicy(true), loadCommandOverview()]);
    } catch (err: any) { setError(err?.message || 'Failed to save policy.'); }
  };

  const handlePreviewPolicy = async () => {
    setError('');
    const requestedMin = Number(policy.min_percentage ?? 75);
    const requestedLate = Boolean(policy.late_counts_as_present);
    const requestedExcused = Boolean(policy.excused_counts_as_present);
    const requestedLeave = Boolean(policy.approved_leave_counts_as_present);
    const reqId = ++previewReqIdRef.current;
    try {
      const res = await api.admin.policy.preview(requestedMin, {
        late_counts_as_present: requestedLate,
        excused_counts_as_present: requestedExcused,
        approved_leave_counts_as_present: requestedLeave,
      });
      const cur = policyDraftRef.current;
      if (
        reqId !== previewReqIdRef.current ||
        Number(cur.min_percentage ?? 75) !== requestedMin ||
        Boolean(cur.late_counts_as_present) !== requestedLate ||
        Boolean(cur.approved_leave_counts_as_present) !== requestedLeave
      ) {
        return;
      }
      setPolicyPreview(res);
    } catch (err: any) {
      if (reqId === previewReqIdRef.current) setError(err?.message || 'Policy preview failed.');
    }
  };

  const handleCorrectAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctModal) return;
    if (correctModal.is_finalised && !confirmOverride) {
      setError('Please acknowledge the finalised-record override confirmation before submitting.');
      return;
    }
    setError('');
    try {
      if (correctAction === 'void') {
        await attendanceCmdApi.voidRecord(correctModal.id, {
          reason: correctReason,
          confirm_finalised_override: Boolean(correctModal.is_finalised && confirmOverride),
        });
        setNotice('Attendance record voided immutably with audit log.');
      } else {
        await attendanceCmdApi.correctRecord(correctModal.id, {
          status: correctStatus,
          reason: correctReason,
          expected_version: correctModal.version,
          confirm_finalised_override: Boolean(correctModal.is_finalised && confirmOverride),
        });
        setNotice(`Attendance record corrected to ${correctStatus} with audit history.`);
      }
      setCorrectModal(null);
      setCorrectReason('');
      setConfirmOverride(false);
      await Promise.all([loadLedger(), loadCommandOverview()]);
    } catch (err: any) { setError(err?.message || 'Modification failed.'); }
  };

  const handleResolveDispute = async (id: string, action: string) => {
    try {
      await api.attendance.disputes.resolve(id, { action, remarks: `Admin ${action}` });
      setNotice(`Dispute ${action}.`);
      loadAll();
    } catch (err: any) { setError(err?.message || 'Failed to resolve dispute.'); }
  };

  const handleLeaveAction = async (id: string, status: string) => {
    try {
      await api.leave.action(id, status, `Admin ${status}`);
      setNotice(`Leave ${status}.`);
      loadAll();
    } catch (err: any) { setError(err?.message || 'Failed to update leave.'); }
  };

  const ledgerColumns: AdminColumn<any>[] = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <div>
          <p className="font-semibold text-white">{r.student_name}</p>
          <p className="text-[11px] text-faint">{r.student_email} • {r.department || '—'} {r.section ? `• Sec ${r.section}` : ''}</p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: 'Subject',
      render: (r) => <span className="text-white">{r.subject}</span>,
    },
    {
      key: 'source',
      header: 'Source',
      render: (r) => <span className="font-mono uppercase text-faint">{r.source || r.verified_by}</span>,
    },
    {
      key: 'timestamp',
      header: 'Recorded',
      render: (r) => <span className="text-faint">{r.timestamp ? new Date(r.timestamp).toLocaleString() : '—'}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <div className="flex items-center gap-1.5">
          <Badge tone={r.status === 'Present' ? 'success' : r.status === 'Absent' || r.is_voided ? 'danger' : 'warning'}>{r.is_voided ? 'Voided' : r.status}</Badge>
          {r.is_finalised && <Badge tone="neutral">Final</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Controls',
      align: 'right',
      render: (r) => (
        <div className="flex justify-end gap-1.5">
          <button
            type="button"
            onClick={() => { setCorrectModal(r); setCorrectAction('correct'); setCorrectStatus(r.status); setCorrectReason(''); setConfirmOverride(false); }}
            className="rounded bg-white/5 px-2.5 py-1 text-accent hover:bg-white/10"
          >
            <Edit3 className="h-3.5 w-3.5 inline mr-1" /> Correct
          </button>
          {!r.is_voided && (
            <button
              type="button"
              onClick={() => { setCorrectModal(r); setCorrectAction('void'); setCorrectReason(''); setConfirmOverride(false); }}
              className="rounded bg-red-500/10 px-2 py-1 text-red-300 hover:bg-red-500/20"
            >
              <Ban className="h-3.5 w-3.5 inline" />
            </button>
          )}
        </div>
      ),
    },
  ];

  const TABS: Array<{ id: CommandTab; label: string }> = [
    { id: 'ledger', label: `Explorer (${ledgerTotal})` },
    { id: 'sessions', label: `Live Monitor & Sessions (${sessions.length})` },
    { id: 'marking', label: 'Manual & Bulk Sheet' },
    { id: 'shortages', label: 'Shortages & History' },
    { id: 'governance', label: 'Anomalies, Reconcile & Locks' },
    { id: 'policy', label: 'Policy Engine' },
    { id: 'leaves', label: `Leaves (${leaves.length})` },
    { id: 'disputes', label: `Disputes (${disputes.length})` },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Enterprise Attendance Command Centre"
        title="Institutional Attendance Operations &amp; Governance"
        subtitle="Real-time class monitoring, authoritative policy calculation, manual/bulk rosters, anomaly triage, reconciliation, and period finalisation locks."
      />

      {error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <CommandKpiStrip
        dashboard={dashboard}
        isLiveConnected={isConnected}
        onRefresh={() => loadAll()}
        lastPulse={lastPulse}
      />

      <div className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Button key={t.id} variant={tab === t.id ? 'primary' : 'secondary'} onClick={() => setTab(t.id)}>
            {t.label}
          </Button>
        ))}
      </div>

      {tab === 'ledger' && (
        <div className="space-y-3">
          {ledgerError && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              <span>{ledgerError}</span>
              <Button type="button" variant="secondary" onClick={() => loadLedger()}>Retry</Button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
            <input value={ledgerDept} onChange={(e) => { setLedgerDept(e.target.value); setLedgerPage(1); }} placeholder="Filter by department..." className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input value={ledgerSection} onChange={(e) => { setLedgerSection(e.target.value); setLedgerPage(1); }} placeholder="Filter by section..." className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input value={ledgerSubject} onChange={(e) => { setLedgerSubject(e.target.value); setLedgerPage(1); }} placeholder="Filter by subject..." className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <AdminTable
            columns={ledgerColumns}
            rows={ledger}
            rowKey={(r) => r.id}
            loading={loading}
            search={ledgerSearch}
            onSearch={(val) => { setLedgerSearch(val); setLedgerPage(1); }}
            searchPlaceholder="Search student name, email, or USN..."
            onExport={() => attendanceCmdApi.exportRecords('csv', { q: ledgerSearch, status: ledgerStatus, source: ledgerMethod, department: ledgerDept, section: ledgerSection, subject: ledgerSubject })}
            exportLabel="Export Ledger CSV"
            onResetFilters={() => { setLedgerSearch(''); setLedgerStatus('all'); setLedgerMethod('all'); setLedgerDept(''); setLedgerSection(''); setLedgerSubject(''); setLedgerPage(1); }}
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: ledgerStatus,
                onChange: (val) => { setLedgerStatus(val); setLedgerPage(1); },
                options: [
                  { label: 'All Statuses', value: 'all' },
                  { label: 'Present', value: 'Present' },
                  { label: 'Absent', value: 'Absent' },
                  { label: 'Late', value: 'Late' },
                  { label: 'Excused', value: 'Excused' },
                  { label: 'Half-day', value: 'Half-day' },
                ],
              },
              {
                key: 'source',
                label: 'Source',
                value: ledgerMethod,
                onChange: (val) => { setLedgerMethod(val); setLedgerPage(1); },
                options: [
                  { label: 'All Sources', value: 'all' },
                  { label: 'Face', value: 'face' },
                  { label: 'QR', value: 'qr' },
                  { label: 'Manual', value: 'manual' },
                  { label: 'Bulk', value: 'bulk' },
                  { label: 'Correction', value: 'correction' },
                  { label: 'Import', value: 'import' },
                  { label: 'Kiosk', value: 'kiosk' },
                ],
              },
            ]}
            total={ledgerTotal}
            page={ledgerPage}
            limit={25}
            onPageChange={setLedgerPage}
          />
        </div>
      )}

      {tab === 'sessions' && (
        <LiveMonitorSessionsPanel
          liveSessions={liveSessions}
          sessions={sessions}
          onRefresh={loadAll}
          onNotice={setNotice}
          onError={setError}
          onSelectSessionForMarking={(sid) => {
            setMarkingSessionId(sid);
            setTab('marking');
          }}
        />
      )}

      {tab === 'marking' && (
        <ManualBulkMarkingPanel
          sessions={sessions}
          initialSessionId={markingSessionId}
          onRefresh={loadAll}
          onNotice={setNotice}
          onError={setError}
        />
      )}

      {tab === 'shortages' && (
        <AnalyticsShortagesPanel onError={setError} />
      )}

      {tab === 'governance' && (
        <GovernanceWorkflowsPanel
          onRefreshDashboard={loadCommandOverview}
          onNotice={setNotice}
          onError={setError}
        />
      )}

      {tab === 'policy' && (
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-4">Attendance Policy Engine</h3>
          <form onSubmit={handleSavePolicy} className="space-y-3 text-xs max-w-xl">
            <div>
              <label className="block text-gray-400 mb-1">Minimum Attendance (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={policy.min_percentage ?? 75}
                onChange={(e) => {
                  setPolicyDirty(true);
                  setPolicyPreview(null);
                  setPolicy({ ...policy, min_percentage: Number(e.target.value) });
                }}
                className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block text-gray-400 mb-1">Dispute Deadline (Days)</label>
              <input
                type="number"
                min={1}
                max={90}
                value={policy.dispute_deadline_days ?? 14}
                onChange={(e) => {
                  setPolicyDirty(true);
                  setPolicy({ ...policy, dispute_deadline_days: Number(e.target.value) });
                }}
                className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white"
              />
            </div>
            <label className="flex items-center gap-2 text-gray-300">
              <input
                type="checkbox"
                checked={Boolean(policy.late_counts_as_present)}
                onChange={(e) => {
                  setPolicyDirty(true);
                  setPolicyPreview(null);
                  setPolicy({ ...policy, late_counts_as_present: e.target.checked });
                }}
              />
              <span>Late arrival counts as present</span>
            </label>
            <label className="flex items-center gap-2 text-gray-300">
              <input
                type="checkbox"
                checked={Boolean(policy.approved_leave_counts_as_present)}
                onChange={(e) => {
                  setPolicyDirty(true);
                  setPolicyPreview(null);
                  setPolicy({ ...policy, approved_leave_counts_as_present: e.target.checked });
                }}
              />
              <span>Approved leave counts as present</span>
            </label>
            <input placeholder="Change reason (for audit log)" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            {policyPreview && (
              <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-indigo-200">
                Impact Preview: Evaluating {policyPreview.evaluated_students} students — shortages change from {policyPreview.currently_shortage_count} to {policyPreview.proposed_shortage_count} (delta: {policyPreview.delta >= 0 ? `+${policyPreview.delta}` : policyPreview.delta}).
              </div>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={handlePreviewPolicy}>Preview Policy Impact</Button>
              <Button type="submit">Publish Policy Version</Button>
            </div>
          </form>
          {history.length > 0 && (
            <div className="mt-4 pt-4 border-t border-white/10 space-y-1.5 text-[11px] text-faint">
              <p className="font-semibold text-gray-300">Recent Policy Versions</p>
              {history.slice(0, 5).map((h: any, i: number) => (
                <p key={i}>v{h.version} by {h.changed_by} — {h.reason}</p>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'leaves' && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-display text-sm font-bold text-white">Leave Applications ({leaves.length})</h3>
            <select value={leaveStatusFilter} onChange={(e) => setLeaveStatusFilter(e.target.value)} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-1.5 text-xs text-white">
              <option value="all">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Clarification">Clarification</option>
              <option value="Approved">Approved</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>
          <div className="space-y-2 text-xs">
            {leaves.length === 0 ? <p className="text-faint">No leave applications found.</p> : leaves.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-3">
                <div className="min-w-0">
                  <p className="font-semibold text-white break-all">{l.user_id} ({l.category}) • {l.start_date} to {l.end_date}</p>
                  <p className="text-faint break-words">{l.reason}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Badge tone={l.status === 'Approved' ? 'success' : l.status === 'Rejected' ? 'danger' : 'warning'}>{l.status}</Badge>
                  {['Pending', 'Clarification'].includes(l.status) ? (
                    <>
                      <button onClick={() => handleLeaveAction(l.id, 'Approved')} className="rounded bg-emerald-500/15 px-2 py-1 text-emerald-300"><CheckCircle2 className="h-3.5 w-3.5 inline mr-1" />Approve</button>
                      <button onClick={() => handleLeaveAction(l.id, 'Rejected')} className="rounded bg-red-500/15 px-2 py-1 text-red-300"><XCircle className="h-3.5 w-3.5 inline mr-1" />Reject</button>
                      <button onClick={() => { setClarifyTarget(l); setClarifyText(''); setClarifyError(''); }} className="rounded bg-white/5 px-2 py-1 text-gray-300">Clarify</button>
                    </>
                  ) : ['Approved', 'Rejected'].includes(l.status) ? (
                    <button
                      onClick={async () => {
                        setError('');
                        try {
                          const target = l.status === 'Approved' ? 'Rejected' : 'Approved';
                          await api.admin.reverseLeave(l.id, target, `Administrative reversal to ${target}`);
                          setNotice(`Leave decision reversed to ${target}.`);
                          loadLeaves();
                        } catch (err: any) {
                          setError(err?.message || 'Failed to reverse leave decision.');
                        }
                      }}
                      className="rounded bg-white/5 px-2 py-1 text-amber-300"
                    >
                      <RotateCcw className="h-3 w-3 inline mr-1" /> Reverse
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {tab === 'disputes' && (
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Attendance Correction &amp; Dispute Centre ({disputes.length})</h3>
          <div className="space-y-2 text-xs">
            {disputes.length === 0 ? <p className="text-faint">No disputes found.</p> : disputes.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-3">
                <div className="min-w-0">
                  <p className="font-semibold text-white break-all">{d.student_email} • {d.subject || 'Session'} (Req: {d.requested_status})</p>
                  <p className="text-faint break-words">{d.reason}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Badge tone={String(d.status).toLowerCase() === 'approved' ? 'success' : String(d.status).toLowerCase() === 'rejected' ? 'danger' : 'warning'}>{d.status}</Badge>
                  {['pending', 'under review', 'clarification', 'escalated'].includes(String(d.status || '').toLowerCase()) && (
                    <>
                      <button onClick={() => handleResolveDispute(d.id, 'approve')} className="rounded bg-emerald-500/15 px-2 py-1 text-emerald-300">Approve</button>
                      <button onClick={() => handleResolveDispute(d.id, 'reject')} className="rounded bg-red-500/15 px-2 py-1 text-red-300">Reject</button>
                      <button onClick={() => handleResolveDispute(d.id, 'clarification')} className="rounded bg-white/5 px-2 py-1 text-gray-300">Clarify</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Attendance Correction / Void Modal */}
      <Modal open={Boolean(correctModal)} onClose={() => setCorrectModal(null)} title={correctAction === 'void' ? 'Void Attendance Record (Immutable)' : 'Authorised Attendance Correction'}>
        {correctModal && (
          <form onSubmit={handleCorrectAttendance} className="space-y-3 text-xs">
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
              <p className="font-semibold text-white">{correctModal.student_name} ({correctModal.subject})</p>
              <p className="text-faint">Current status: <strong className="text-white">{correctModal.status}</strong> • Source: {correctModal.source || correctModal.verified_by}</p>
            </div>
            {correctAction === 'correct' && (
              <select value={correctStatus} onChange={(e) => setCorrectStatus(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                {['Present', 'Absent', 'Late', 'Excused', 'Approved leave', 'Medical leave', 'Half-day'].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            )}
            <textarea required minLength={5} rows={3} value={correctReason} onChange={(e) => setCorrectReason(e.target.value)} placeholder="Mandatory audit reason (min 5 characters)..." className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            {correctModal.is_finalised && (
              <label className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
                <input
                  type="checkbox"
                  checked={confirmOverride}
                  onChange={(e) => setConfirmOverride(e.target.checked)}
                  className="mt-0.5"
                />
                <span>This attendance record is finalised and locked. Confirm audited override of the finalised record.</span>
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setCorrectModal(null)}>Cancel</Button>
              <Button type="submit" disabled={Boolean(correctModal.is_finalised && !confirmOverride)}>
                {correctAction === 'void' ? 'Confirm Void' : 'Apply Correction'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Leave Clarification Modal */}
      <Modal open={Boolean(clarifyTarget)} onClose={() => { setClarifyTarget(null); setClarifyError(''); }} title="Request Leave Clarification">
        {clarifyTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = clarifyText.trim();
              if (!trimmed) {
                setClarifyError('Clarification message cannot be empty.');
                return;
              }
              setClarifyError('');
              try {
                await api.admin.clarifyLeave(clarifyTarget.id, trimmed);
                setClarifyTarget(null);
                setClarifyText('');
                setNotice('Clarification request sent.');
                loadLeaves();
              } catch (err: any) {
                setClarifyError(err?.message || 'Failed to send clarification request.');
              }
            }}
            className="space-y-3 text-xs"
          >
            {clarifyError && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-300">{clarifyError}</div>
            )}
            <textarea required rows={3} value={clarifyText} onChange={(e) => setClarifyText(e.target.value)} placeholder="Ask student/guardian for supporting details..." className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => { setClarifyTarget(null); setClarifyError(''); }}>Cancel</Button>
              <Button type="submit">Send Request</Button>
            </div>
          </form>
        )}
      </Modal>
    </DashboardLayout>
  );
}
