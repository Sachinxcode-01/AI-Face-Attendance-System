'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { enrolmentApi } from '../api/enrolment.api';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
}

export function HoldsCompletionPanel({ onNotice, onError, onRefreshDashboard }: Props) {
  const [holds, setHolds] = useState<any[]>([]);
  const [completions, setCompletions] = useState<any[]>([]);
  const [holdForm, setHoldForm] = useState({ student_user_id: '', category: 'administrative', reason: '', block_attendance: false, block_promotion: true, block_transfer: true });
  const [exitForm, setExitForm] = useState({ student_user_id: '', action: 'withdraw', reason: '' });
  const [compForm, setCompForm] = useState({ student_user_id: '', verification_evidence: '', mark_graduation: false, confirm_graduation: false, certificate_reference: '' });

  const load = useCallback(async () => {
    try {
      const [hRes, cRes] = await Promise.all([enrolmentApi.holds.list(), enrolmentApi.completion.list()]);
      setHolds(hRes.holds || []);
      setCompletions(cRes.completions || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load holds & completions.');
    }
  }, [onError]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Apply Academic Hold</h3>
          <input placeholder="Student Email or User ID *" value={holdForm.student_user_id} onChange={(e) => setHoldForm({ ...holdForm, student_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <select value={holdForm.category} onChange={(e) => setHoldForm({ ...holdForm, category: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="administrative">Administrative Restriction</option>
            <option value="incomplete_info">Incomplete Enrolment Info</option>
            <option value="pending_approval">Pending Academic Approval</option>
            <option value="registration_conflict">Registration Conflict</option>
            <option value="institutional_review">Institutional Review</option>
          </select>
          <input placeholder="Hold reason *" value={holdForm.reason} onChange={(e) => setHoldForm({ ...holdForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex flex-wrap gap-3 text-faint">
            <label className="flex items-center gap-1"><input type="checkbox" checked={holdForm.block_promotion} onChange={(e) => setHoldForm({ ...holdForm, block_promotion: e.target.checked })} /> Promotion</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={holdForm.block_transfer} onChange={(e) => setHoldForm({ ...holdForm, block_transfer: e.target.checked })} /> Transfer</label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={holdForm.block_attendance} onChange={(e) => setHoldForm({ ...holdForm, block_attendance: e.target.checked })} /> Attendance</label>
          </div>
          <Button disabled={!holdForm.student_user_id || !holdForm.reason} onClick={async () => {
            try {
              const ops = [holdForm.block_promotion && 'promotion', holdForm.block_transfer && 'transfer', holdForm.block_attendance && 'attendance'].filter(Boolean);
              await enrolmentApi.holds.create({ student_user_id: holdForm.student_user_id, category: holdForm.category, reason: holdForm.reason, blocked_operations: ops });
              onNotice('Academic hold created.');
              load();
              onRefreshDashboard();
            } catch (err: any) { onError(err?.message || 'Failed to create hold.'); }
          }}>Create Hold</Button>
        </Card>

        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Withdrawal, Break &amp; Re-admission</h3>
          <input placeholder="Student Email or User ID *" value={exitForm.student_user_id} onChange={(e) => setExitForm({ ...exitForm, student_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <select value={exitForm.action} onChange={(e) => setExitForm({ ...exitForm, action: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="withdraw">Withdraw Enrolment (Preserves Account &amp; History)</option>
            <option value="break_start">Initiate Temporary Academic Break</option>
            <option value="break_end">End Temporary Academic Break</option>
            <option value="readmit">Re-admit Previously Withdrawn Student</option>
          </select>
          <input placeholder="Reason / decision reference *" value={exitForm.reason} onChange={(e) => setExitForm({ ...exitForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <Button disabled={!exitForm.student_user_id} onClick={async () => {
            try {
              if (exitForm.action === 'withdraw') await enrolmentApi.withdraw(exitForm.student_user_id, { reason: exitForm.reason || 'Administrative withdrawal' });
              else if (exitForm.action === 'break_start') await enrolmentApi.academicBreak(exitForm.student_user_id, { mode: 'start', reason: exitForm.reason });
              else if (exitForm.action === 'break_end') await enrolmentApi.academicBreak(exitForm.student_user_id, { mode: 'end', reason: exitForm.reason });
              else await enrolmentApi.readmit(exitForm.student_user_id, { reason: exitForm.reason });
              onNotice(`Lifecycle operation "${exitForm.action}" succeeded.`);
              load();
              onRefreshDashboard();
            } catch (err: any) { onError(err?.message || 'Lifecycle action failed.'); }
          }}>Execute Action</Button>
        </Card>

        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Completion &amp; Graduation</h3>
            <Button variant="ghost" onClick={() => enrolmentApi.completion.exportCsv()}>Export CSV</Button>
          </div>
          <input placeholder="Student Email or User ID *" value={compForm.student_user_id} onChange={(e) => setCompForm({ ...compForm, student_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Verified Academic Evidence / Senate Ref *" value={compForm.verification_evidence} onChange={(e) => setCompForm({ ...compForm, verification_evidence: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <label className="flex items-center gap-2 text-white"><input type="checkbox" checked={compForm.mark_graduation} onChange={(e) => setCompForm({ ...compForm, mark_graduation: e.target.checked, confirm_graduation: e.target.checked })} /> Formally Award Graduation</label>
          {compForm.mark_graduation && (
            <input placeholder="Degree / Certificate Reference" value={compForm.certificate_reference} onChange={(e) => setCompForm({ ...compForm, certificate_reference: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 font-mono text-white" />
          )}
          <Button disabled={!compForm.student_user_id || !compForm.verification_evidence} onClick={async () => {
            try {
              await enrolmentApi.completion.confirm(compForm);
              onNotice('Programme completion / graduation recorded.');
              load();
              onRefreshDashboard();
            } catch (err: any) { onError(err?.message || 'Completion update failed.'); }
          }}>Record Completion</Button>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-white">Academic Holds ({holds.length})</h3>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {holds.map((h) => (
              <div key={h.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div>
                  <span className="font-semibold text-white">{h.student_email}</span>
                  <Badge tone={h.status === 'active' ? 'danger' : 'success'} className="ml-2">{h.status}</Badge>
                  <p className="text-faint">{h.reason} â€¢ Blocks: {(h.blocked_operations || []).join(', ')}</p>
                </div>
                {h.status === 'active' && (
                  <Button variant="secondary" onClick={async () => {
                    await enrolmentApi.holds.action(h.id, 'resolve', 'Cleared by administrator');
                    load();
                    onRefreshDashboard();
                  }}>Resolve</Button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-white">Programme Completions &amp; Graduations ({completions.length})</h3>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {completions.map((c) => (
              <div key={c.id} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white">{c.student_email}</span>
                  <Badge tone={c.graduation_recorded ? 'success' : 'neutral'}>{c.status}</Badge>
                </div>
                <p className="text-faint">{c.verification_evidence}{c.certificate_reference ? ` â€¢ Ref: ${c.certificate_reference}` : ''}</p>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
