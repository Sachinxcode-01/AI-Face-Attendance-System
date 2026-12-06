'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { api } from '@/lib/api';
import { Edit3, Eye, CheckCircle2, XCircle, RotateCcw } from 'lucide-react';

export default function AdminAttendancePolicyPage() {
  const [tab, setTab] = useState<'ledger' | 'sessions' | 'policy' | 'leaves' | 'disputes'>('ledger');

  const [ledger, setLedger] = useState<any[]>([]);
  const [ledgerTotal, setLedgerTotal] = useState(0);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerStatus, setLedgerStatus] = useState('all');
  const [ledgerMethod, setLedgerMethod] = useState('all');

  const [disputes, setDisputes] = useState<any[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [leaveStatusFilter, setLeaveStatusFilter] = useState('all');
  const [sessions, setSessions] = useState<any[]>([]);
  const [policy, setPolicy] = useState<any>({ min_percentage: 75, late_counts_as_present: true, excused_counts_as_present: true, approved_leave_counts_as_present: false, dispute_deadline_days: 14 });
  const [policyPreview, setPolicyPreview] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [correctModal, setCorrectModal] = useState<any | null>(null);
  const [correctStatus, setCorrectStatus] = useState('Present');
  const [correctReason, setCorrectReason] = useState('');
  const [confirmOverride, setConfirmOverride] = useState(false);

  const [ledgerError, setLedgerError] = useState('');
  const [policyDirty, setPolicyDirty] = useState(false);
  const ledgerReqIdRef = useRef(0);
  const previewReqIdRef = useRef(0);
  const policyDraftRef = useRef(policy);
  policyDraftRef.current = policy;

  const [sessionModal, setSessionModal] = useState<{ session: any; action: 'toggle' | 'finalise' | 'cancel' } | null>(null);
  const [sessionAuditReason, setSessionAuditReason] = useState('');
  const [sessionUpdating, setSessionUpdating] = useState(false);
  const [rosterModal, setRosterModal] = useState<any | null>(null);

  const [clarifyTarget, setClarifyTarget] = useState<any | null>(null);
  const [clarifyText, setClarifyText] = useState('');
  const [clarifyError, setClarifyError] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get('tab');
    const st = sp.get('status');
    if (t && ['ledger', 'sessions', 'policy', 'leaves', 'disputes'].includes(t)) {
      setTab(t as any);
    }
    if (st) setLeaveStatusFilter(st);
  }, []);

  const loadLedger = useCallback(async () => {
    const reqId = ++ledgerReqIdRef.current;
    setLoading(true);
    setLedgerError('');
    try {
      const attRes = await api.admin.attendanceLedger({
        page: ledgerPage,
        limit: 25,
        q: ledgerSearch,
        status: ledgerStatus,
        verified_by: ledgerMethod,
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
  }, [ledgerPage, ledgerSearch, ledgerStatus, ledgerMethod]);

  const loadLeaves = useCallback(async () => {
    try {
      const lRes = await api.admin.leaves(leaveStatusFilter);
      setLeaves(lRes?.leaves || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load leave applications.');
    }
  }, [leaveStatusFilter]);

  const loadSessionsAndDisputes = useCallback(async () => {
    try {
      const [dRes, sRes] = await Promise.all([
        api.admin.disputes(),
        api.admin.sessions.list().catch(() => ({ sessions: [] })),
      ]);
      setDisputes(dRes?.disputes || []);
      setSessions(sRes?.sessions || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load sessions and disputes.');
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
    await Promise.all([loadLedger(), loadLeaves(), loadSessionsAndDisputes(), loadPolicy(forcePolicy)]);
  }, [loadLedger, loadLeaves, loadSessionsAndDisputes, loadPolicy]);

  useEffect(() => { loadLedger(); }, [loadLedger]);
  useEffect(() => { loadLeaves(); }, [loadLeaves]);
  useEffect(() => { loadSessionsAndDisputes(); }, [loadSessionsAndDisputes]);
  useEffect(() => { loadPolicy(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

const handleSavePolicy = async (e: React.FormEvent) => {
  e.preventDefault();
  setError('');
  try {
    const res = await api.admin.policy.update({ ...policy, reason: reason || 'Admin policy update' });
    setNotice(`Policy v${res.version} published.`);
    setReason('');
    setPolicyDirty(false);
    setPolicyPreview(null);
    await loadPolicy(true);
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
    await api.admin.correctAttendance(correctModal.id, {
      status: correctStatus,
      reason: correctReason,
      confirm_finalised_override: Boolean(correctModal.is_finalised && confirmOverride),
    });
    setNotice(`Attendance record corrected to ${correctStatus} with audit history.`);
    setCorrectModal(null);
    setCorrectReason('');
    setConfirmOverride(false);
    loadLedger();
  } catch (err: any) { setError(err?.message || 'Correction failed.'); }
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

  const handleConfirmSessionAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionModal || !sessionAuditReason.trim()) return;
    setSessionUpdating(true);
    setError('');
    try {
      if (sessionModal.action === 'finalise') {
        await api.admin.sessions.finalise(sessionModal.session.id, sessionAuditReason.trim());
        setNotice('Session finalised and attendance records locked.');
      } else if (sessionModal.action === 'cancel') {
        await api.admin.sessions.cancel(sessionModal.session.id, sessionAuditReason.trim());
        setNotice('Session cancelled with audit log.');
      } else {
        await api.admin.sessions.updateStatus(sessionModal.session.id, !sessionModal.session.is_active, sessionAuditReason.trim());
        setNotice(`Session ${sessionModal.session.is_active ? 'closed' : 'reopened'} with audit trail.`);
      }
      setSessionModal(null);
      setSessionAuditReason('');
      loadAll();
    } catch (err: any) {
      setError(err?.message || 'Failed to update session.');
    } finally {
      setSessionUpdating(false);
    }
  };

  const ledgerColumns: AdminColumn<any>[] = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <div>
          <p className="font-semibold text-white">{r.student_name}</p>
          <p className="text-[11px] text-faint">{r.student_email} • {r.department || '—'}</p>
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
      render: (r) => <span className="font-mono uppercase text-faint">{r.verified_by}</span>,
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
          <Badge tone={r.status === 'Present' ? 'success' : r.status === 'Absent' ? 'danger' : 'warning'}>{r.status}</Badge>
          {r.is_finalised && <Badge tone="neutral">Final</Badge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Correction',
      align: 'right',
      render: (r) => (
        <button
          onClick={() => { setCorrectModal(r); setCorrectStatus(r.status); setCorrectReason(''); setConfirmOverride(false); }}
          className="rounded bg-white/5 px-2.5 py-1 text-accent hover:bg-white/10"
        >
          <Edit3 className="h-3.5 w-3.5 inline mr-1" /> Correct
        </button>
      ),
    },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Attendance Governance"
        title="Attendance, Sessions, Policy, Leave &amp; Disputes"
        subtitle="Institution-wide attendance ledger with audited corrections, session locks, versioned policy, and dispute resolution."
      />

      {error && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <div className="mb-6 flex flex-wrap gap-2">
        <Button variant={tab === 'ledger' ? 'primary' : 'secondary'} onClick={() => setTab('ledger')}>Attendance Ledger ({ledgerTotal})</Button>
        <Button variant={tab === 'sessions' ? 'primary' : 'secondary'} onClick={() => setTab('sessions')}>Sessions ({sessions.length})</Button>
        <Button variant={tab === 'policy' ? 'primary' : 'secondary'} onClick={() => setTab('policy')}>Policy Engine</Button>
        <Button variant={tab === 'leaves' ? 'primary' : 'secondary'} onClick={() => setTab('leaves')}>Leave Queue ({leaves.length})</Button>
        <Button variant={tab === 'disputes' ? 'primary' : 'secondary'} onClick={() => setTab('disputes')}>Disputes ({disputes.length})</Button>
      </div>

      {tab === 'ledger' && (
        <div className="space-y-3">
          {ledgerError && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              <span>{ledgerError}</span>
              <Button type="button" variant="secondary" onClick={() => loadLedger()}>Retry</Button>
            </div>
          )}
          <AdminTable
            columns={ledgerColumns}
            rows={ledger}
            rowKey={(r) => r.id}
            loading={loading}
            search={ledgerSearch}
            onSearch={(val) => { setLedgerSearch(val); setLedgerPage(1); }}
            searchPlaceholder="Search student name, email, or USN..."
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
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Attendance Sessions Oversight ({sessions.length})</h3>
          <div className="space-y-2 text-xs">
            {sessions.length === 0 ? <p className="text-faint">No attendance sessions recorded yet.</p> : sessions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] p-3">
                <div>
                  <p className="font-semibold text-white">{s.subject} <span className="text-faint font-normal">• {s.teacher_name}</span></p>
                  <p className="text-[11px] text-faint">{s.attendance_count} records • {s.start_time ? new Date(s.start_time).toLocaleString() : '—'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={s.is_active ? 'success' : s.status === 'finalised' ? 'neutral' : 'warning'}>{s.status || (s.is_active ? 'active' : 'closed')}</Badge>
                  <button
                    onClick={async () => {
                      setError('');
                      try {
                        const res = await api.admin.sessions.roster(s.id);
                        setRosterModal(res);
                      } catch (err: any) {
                        setError(err?.message || 'Failed to load session roster. Please retry.');
                      }
                    }}
                    className="rounded bg-white/5 px-2.5 py-1 text-accent hover:bg-white/10"
                  >
                    <Eye className="h-3.5 w-3.5 inline mr-1" /> Roster
                  </button>
                  {s.status !== 'finalised' && (
                    <>
                      <button
                        onClick={() => { setSessionModal({ session: s, action: 'toggle' }); setSessionAuditReason(''); }}
                        className="rounded bg-white/5 px-2.5 py-1 text-gray-300 hover:bg-white/10"
                      >
                        {s.is_active ? 'Close' : 'Reopen'}
                      </button>
                      <button
                        onClick={() => { setSessionModal({ session: s, action: 'finalise' }); setSessionAuditReason('Finalised after review'); }}
                        className="rounded bg-emerald-500/15 px-2.5 py-1 text-emerald-300"
                      >
                        Finalise
                      </button>
                      <button
                        onClick={() => { setSessionModal({ session: s, action: 'cancel' }); setSessionAuditReason(''); }}
                        className="rounded bg-red-500/15 px-2.5 py-1 text-red-300"
                      >
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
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

      {/* Attendance Correction Modal */}
      <Modal open={Boolean(correctModal)} onClose={() => setCorrectModal(null)} title="Authorised Attendance Correction">
        {correctModal && (
          <form onSubmit={handleCorrectAttendance} className="space-y-3 text-xs">
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3">
              <p className="font-semibold text-white">{correctModal.student_name} ({correctModal.subject})</p>
              <p className="text-faint">Current status: <strong className="text-white">{correctModal.status}</strong></p>
            </div>
            <select value={correctStatus} onChange={(e) => setCorrectStatus(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              {['Present', 'Absent', 'Late', 'Excused', 'Approved leave', 'Medical leave'].map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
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
              <Button type="submit" disabled={Boolean(correctModal.is_finalised && !confirmOverride)}>Apply Correction</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Session Oversight Modal */}
      <Modal open={Boolean(sessionModal)} onClose={() => setSessionModal(null)} title="Confirm Session Intervention">
        {sessionModal && (
          <form onSubmit={handleConfirmSessionAction} className="space-y-4 text-xs">
            <p className="text-mid">
              Provide an audit reason for <strong className="text-white">{sessionModal.session.subject}</strong> ({sessionModal.action}).
            </p>
            <input required minLength={3} value={sessionAuditReason} onChange={(e) => setSessionAuditReason(e.target.value)} placeholder="Mandatory audit reason..." className="w-full rounded-xl border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setSessionModal(null)}>Cancel</Button>
              <Button type="submit" loading={sessionUpdating}>Confirm</Button>
            </div>
          </form>
        )}
      </Modal>

  {/* Session Roster Modal */ }
  <Modal open={Boolean(rosterModal)} onClose={() => setRosterModal(null)} title="Session Attendance Roster" wide>
    {rosterModal && (
      <div className="space-y-2 text-xs max-h-80 overflow-y-auto">
        {(rosterModal.roster || []).length === 0 ? <p className="text-faint">No attendance records for this session.</p> : rosterModal.roster.map((r: any) => (
          <div key={r.id} className="flex items-center justify-between rounded-lg border border-white/5 bg-white/[0.02] px-3 py-2">
            <span>{r.full_name} ({r.student_email})</span>
            <Badge tone={r.status === 'Present' ? 'success' : 'warning'}>{r.status} • {r.verified_by}</Badge>
          </div>
        ))}
      </div>
    )}
  </Modal>

  {/* Leave Clarification Modal */ }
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
    </DashboardLayout >
  );
}
