'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { RotateCcw, Plus, Trash2 } from 'lucide-react';

interface PolicyEnginePanelProps {
  policy: any;
  setPolicy: React.Dispatch<React.SetStateAction<any>>;
  history: any[];
  policyPreview: any;
  setPolicyPreview: React.Dispatch<React.SetStateAction<any>>;
  setPolicyDirty: React.Dispatch<React.SetStateAction<boolean>>;
  reason: string;
  setReason: React.Dispatch<React.SetStateAction<string>>;
  onSavePolicy: (e: React.FormEvent) => Promise<void>;
  onPreviewPolicy: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function PolicyEnginePanel({
  policy,
  setPolicy,
  history,
  policyPreview,
  setPolicyPreview,
  setPolicyDirty,
  reason,
  setReason,
  onSavePolicy,
  onPreviewPolicy,
  onRefresh,
  onNotice,
  onError,
}: PolicyEnginePanelProps) {
  const [leaveRules, setLeaveRules] = useState<any>({
    approval_chain: 'teacher_or_admin',
    max_days_per_request: 90,
    require_document_above_days: 3,
  });
  const [rules, setRules] = useState<any[]>([]);
  const [ruleForm, setRuleForm] = useState({
    scope: 'department',
    scope_value: '',
    min_percentage: 75,
    warning_percentage: 80,
    late_counts_as_present: true,
    approved_leave_counts_as_present: false,
    reason: '',
  });
  const [rollbackTarget, setRollbackTarget] = useState<any | null>(null);
  const [rollbackReason, setRollbackReason] = useState('');

  const loadExtras = useCallback(async () => {
    try {
      const [lrRes, scRes] = await Promise.all([
        api.admin.leaveRules.get().catch(() => null),
        api.admin.governanceV1.policyRules.list().catch(() => ({ rules: [] })),
      ]);
      if (lrRes?.leave_rules) setLeaveRules((prev: any) => ({ ...prev, ...lrRes.leave_rules }));
      setRules(scRes?.rules || []);
    } catch {
      // Handled silently
    }
  }, []);

  useEffect(() => {
    loadExtras();
  }, [loadExtras]);

  const handleSaveLeaveRules = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    try {
      await api.admin.leaveRules.update(leaveRules);
      onNotice('Leave governance rules updated.');
      await loadExtras();
    } catch (err: any) {
      onError(err?.message || 'Failed to update leave rules.');
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    try {
      await api.admin.governanceV1.policyRules.upsert(ruleForm);
      onNotice(`Scoped rule saved for ${ruleForm.scope}: ${ruleForm.scope_value}.`);
      setRuleForm({ scope: 'department', scope_value: '', min_percentage: 75, warning_percentage: 80, late_counts_as_present: true, approved_leave_counts_as_present: false, reason: '' });
      await loadExtras();
    } catch (err: any) {
      onError(err?.message || 'Failed to save scoped policy rule.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-4">Institutional Attendance Policy Engine</h3>
          <form onSubmit={onSavePolicy} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-gray-400 mb-1">Minimum Attendance (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={policy.min_percentage ?? 75}
                  onChange={(e) => { setPolicyDirty(true); setPolicyPreview(null); setPolicy({ ...policy, min_percentage: Number(e.target.value) }); }}
                  className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-gray-400 mb-1">Warning Threshold (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={policy.warning_percentage ?? 80}
                  onChange={(e) => { setPolicyDirty(true); setPolicy({ ...policy, warning_percentage: Number(e.target.value) }); }}
                  className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-gray-400 mb-1">Dispute Deadline (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={policy.dispute_deadline_days ?? 14}
                  onChange={(e) => { setPolicyDirty(true); setPolicy({ ...policy, dispute_deadline_days: Number(e.target.value) }); }}
                  className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-gray-400 mb-1">Auto-Escalate SLA (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={policy.auto_escalate_dispute_days ?? 7}
                  onChange={(e) => { setPolicyDirty(true); setPolicy({ ...policy, auto_escalate_dispute_days: Number(e.target.value) }); }}
                  className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-gray-400 mb-1">Half-Day Attendance Weight (0.0 â€“ 1.0)</label>
              <input
                type="number"
                step="0.1"
                min={0}
                max={1}
                value={policy.half_day_weight ?? 0.5}
                onChange={(e) => { setPolicyDirty(true); setPolicy({ ...policy, half_day_weight: Number(e.target.value) }); }}
                className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
              />
            </div>
            <label className="flex items-center gap-2 text-gray-300">
              <input type="checkbox" checked={Boolean(policy.late_counts_as_present)} onChange={(e) => { setPolicyDirty(true); setPolicyPreview(null); setPolicy({ ...policy, late_counts_as_present: e.target.checked }); }} />
              <span>Late arrival counts as present</span>
            </label>
            <label className="flex items-center gap-2 text-gray-300">
              <input type="checkbox" checked={policy.excused_counts_as_present !== false} onChange={(e) => { setPolicyDirty(true); setPolicyPreview(null); setPolicy({ ...policy, excused_counts_as_present: e.target.checked }); }} />
              <span>Excused absence counts as present</span>
            </label>
            <label className="flex items-center gap-2 text-gray-300">
              <input type="checkbox" checked={Boolean(policy.approved_leave_counts_as_present)} onChange={(e) => { setPolicyDirty(true); setPolicyPreview(null); setPolicy({ ...policy, approved_leave_counts_as_present: e.target.checked }); }} />
              <span>Approved leave counts as present</span>
            </label>
            <label className="flex items-center gap-2 text-gray-300">
              <input type="checkbox" checked={policy.allow_leave_withdrawal !== false} onChange={(e) => { setPolicyDirty(true); setPolicy({ ...policy, allow_leave_withdrawal: e.target.checked }); }} />
              <span>Allow students/guardians to withdraw pending leaves</span>
            </label>
            <input placeholder="Change reason (for audit log)" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            {policyPreview && (
              <div className="rounded-[6px] border border-indigo-500/30 bg-indigo-500/10 p-3 text-indigo-200">
                Impact Preview: Evaluating {policyPreview.evaluated_students} students â€” shortages change from {policyPreview.currently_shortage_count} to {policyPreview.proposed_shortage_count} (delta: {policyPreview.delta >= 0 ? `+${policyPreview.delta}` : policyPreview.delta}).
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={onPreviewPolicy}>Preview Policy Impact</Button>
              <Button type="submit">Publish Policy Version</Button>
            </div>
          </form>
        </Card>

        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-4">Leave Rules &amp; Approval Chain Governance</h3>
          <form onSubmit={handleSaveLeaveRules} className="space-y-3 text-xs">
            <div>
              <label className="block text-gray-400 mb-1">Approval Workflow Chain</label>
              <select value={leaveRules.approval_chain || 'teacher_or_admin'} onChange={(e) => setLeaveRules({ ...leaveRules, approval_chain: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                <option value="teacher_or_admin">Teacher or Admin (Single-Stage)</option>
                <option value="teacher_then_hod">Teacher Endorsement â†’ HOD/Admin Final Approval</option>
                <option value="admin_only">Admin / Principal Only</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-gray-400 mb-1">Max Days Per Request</label>
                <input type="number" min={1} max={365} value={leaveRules.max_days_per_request ?? 90} onChange={(e) => setLeaveRules({ ...leaveRules, max_days_per_request: Number(e.target.value) })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              </div>
              <div>
                <label className="block text-gray-400 mb-1">Require Document Above (Days)</label>
                <input type="number" min={0} max={90} value={leaveRules.require_document_above_days ?? 3} onChange={(e) => setLeaveRules({ ...leaveRules, require_document_above_days: Number(e.target.value) })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              </div>
            </div>
            <Button type="submit" variant="secondary">Save Leave Rules</Button>
          </form>

          {history.length > 0 && (
            <div className="mt-6 pt-4 border-t border-white/10 space-y-2 text-xs">
              <p className="font-semibold text-gray-300">Version History &amp; Rollback</p>
              <div className="space-y-1.5 max-h-44 overflow-y-auto">
                {history.slice(0, 8).map((h: any, i: number) => (
                  <div key={i} className="flex items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
                    <span className="text-faint">v{h.version} by {h.changed_by} â€” {h.reason}</span>
                    <button
                      type="button"
                      onClick={() => { setRollbackTarget(h); setRollbackReason(''); }}
                      className="rounded bg-white/5 px-2 py-1 text-[11px] text-amber-300 hover:bg-white/10 shrink-0"
                    >
                      <RotateCcw className="h-3 w-3 inline mr-1" /> Rollback
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <h3 className="font-display text-sm font-bold text-white mb-3">Scoped Department / Subject / Programme Policy Overrides ({rules.length})</h3>
        <form onSubmit={handleAddRule} className="grid grid-cols-1 sm:grid-cols-6 gap-2 mb-4 text-xs">
          <select value={ruleForm.scope} onChange={(e) => setRuleForm({ ...ruleForm, scope: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="department">Department</option>
            <option value="programme">Programme</option>
            <option value="subject">Subject</option>
            <option value="semester">Semester</option>
          </select>
          <input required value={ruleForm.scope_value} onChange={(e) => setRuleForm({ ...ruleForm, scope_value: e.target.value })} placeholder="Scope value (e.g. CSE)" className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input required type="number" min={0} max={100} value={ruleForm.min_percentage} onChange={(e) => setRuleForm({ ...ruleForm, min_percentage: Number(e.target.value) })} placeholder="Min %" className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input type="number" min={0} max={100} value={ruleForm.warning_percentage} onChange={(e) => setRuleForm({ ...ruleForm, warning_percentage: Number(e.target.value) })} placeholder="Warn %" className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input value={ruleForm.reason} onChange={(e) => setRuleForm({ ...ruleForm, reason: e.target.value })} placeholder="Override note..." className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <Button type="submit"><Plus className="h-3.5 w-3.5 mr-1" /> Save Rule</Button>
        </form>
        <div className="space-y-1.5 text-xs">
          {rules.length === 0 ? <p className="text-faint">No scoped policy overrides active; institutional defaults apply globally.</p> : rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
              <div className="flex items-center gap-2">
                <Badge tone="neutral">{r.scope}</Badge>
                <span className="font-semibold text-white">{r.scope_value}</span>
                <span className="text-faint">Min {r.min_percentage}% {r.warning_percentage != null ? `(Warn ${r.warning_percentage}%)` : ''} â€¢ v{r.version}</span>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await api.admin.governanceV1.policyRules.archive(r.id);
                  onNotice('Scoped policy override archived.');
                  await loadExtras();
                }}
                className="rounded bg-red-500/10 px-2 py-1 text-red-300 hover:bg-red-500/20"
              >
                <Trash2 className="h-3 w-3 inline mr-1" /> Archive
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Modal open={Boolean(rollbackTarget)} onClose={() => setRollbackTarget(null)} title={`Rollback Attendance Policy to v${rollbackTarget?.version}`}>
        {rollbackTarget && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api.admin.governanceV1.policyRules.rollback(rollbackTarget.version, rollbackReason);
                onNotice(`Policy rolled back to v${rollbackTarget.version} snapshot.`);
                setRollbackTarget(null);
                await onRefresh();
              } catch (err: any) { onError(err?.message || 'Rollback failed.'); }
            }}
            className="space-y-3 text-xs"
          >
            <p className="text-faint">Restores snapshot prior to v{rollbackTarget.version} as a new audited policy version.</p>
            <textarea required minLength={5} rows={3} value={rollbackReason} onChange={(e) => setRollbackReason(e.target.value)} placeholder="Mandatory rollback reason..." className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setRollbackTarget(null)}>Cancel</Button>
              <Button type="submit">Confirm Rollback</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
