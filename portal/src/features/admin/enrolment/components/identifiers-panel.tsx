'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { enrolmentApi } from '../api/enrolment.api';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function IdentifiersPanel({ onNotice, onError }: Props) {
  const [policy, setPolicy] = useState({ admission_pattern: '', registration_pattern: '', roll_pattern: '', sequence_padding: 3 });
  const [history, setHistory] = useState<any[]>([]);
  const [previewVals, setPreviewVals] = useState<string[]>([]);
  const [assignForm, setAssignForm] = useState({ student_user_id: '', identifier_type: 'roll_number', mode: 'manual', value: '', reason: '' });

  const load = useCallback(async () => {
    try {
      const [pRes, hRes] = await Promise.all([
        enrolmentApi.identifiers.policy(),
        enrolmentApi.identifiers.history(),
      ]);
      if (pRes.policy) setPolicy(pRes.policy);
      setHistory(hRes.records || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load identifier policy.');
    }
  }, [onError]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Configurable Numbering Patterns</h3>
            <Button variant="secondary" onClick={() => enrolmentApi.identifiers.exportCsv()}>Export CSV</Button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div><p className="mb-1 text-faint">Admission Pattern</p><input value={policy.admission_pattern} onChange={(e) => setPolicy({ ...policy, admission_pattern: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 font-mono text-white" /></div>
            <div><p className="mb-1 text-faint">Registration Pattern</p><input value={policy.registration_pattern} onChange={(e) => setPolicy({ ...policy, registration_pattern: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 font-mono text-white" /></div>
            <div><p className="mb-1 text-faint">Roll Number Pattern</p><input value={policy.roll_pattern} onChange={(e) => setPolicy({ ...policy, roll_pattern: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 font-mono text-white" /></div>
            <div><p className="mb-1 text-faint">Sequence Padding</p><input type="number" min={2} max={6} value={policy.sequence_padding} onChange={(e) => setPolicy({ ...policy, sequence_padding: Number(e.target.value) })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" /></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={async () => {
              await enrolmentApi.identifiers.updatePolicy(policy);
              onNotice('Identifier patterns saved.');
            }}>Save Patterns</Button>
            <Button variant="secondary" onClick={async () => {
              const res = await enrolmentApi.identifiers.preview({ identifier_type: 'roll_number', pattern: policy.roll_pattern, count: 5 });
              setPreviewVals(res.next_values || []);
            }}>Preview Next 5 Roll Numbers</Button>
            <Button variant="secondary" onClick={async () => {
              const res = await enrolmentApi.identifiers.bulkAllocate({});
              onNotice(`Allocated ${res.allocated_count} missing roll numbers.`);
              load();
            }}>Bulk Allocate Missing Roll Nos</Button>
          </div>
          {previewVals.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {previewVals.map((v) => <Badge key={v} tone="neutral">{v}</Badge>)}
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Individual Identifier Allocation</h3>
          <input placeholder="Student Email or User ID *" value={assignForm.student_user_id} onChange={(e) => setAssignForm({ ...assignForm, student_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-2 gap-2">
            <select value={assignForm.identifier_type} onChange={(e) => setAssignForm({ ...assignForm, identifier_type: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="roll_number">Roll Number</option>
              <option value="admission_number">Admission Number</option>
              <option value="registration_number">Registration Number</option>
            </select>
            <select value={assignForm.mode} onChange={(e) => setAssignForm({ ...assignForm, mode: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="manual">Manual Assignment</option>
              <option value="sequential">Atomic Sequential Auto</option>
            </select>
          </div>
          {assignForm.mode === 'manual' && (
            <input placeholder="Identifier Value (e.g. CSE-26-A-001)" value={assignForm.value} onChange={(e) => setAssignForm({ ...assignForm, value: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 font-mono text-white" />
          )}
          <input placeholder="Allocation reason" value={assignForm.reason} onChange={(e) => setAssignForm({ ...assignForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <Button disabled={!assignForm.student_user_id} onClick={async () => {
            try {
              const out = await enrolmentApi.identifiers.assign(assignForm);
              onNotice(`Assigned ${out.record.identifier_value}.`);
              load();
            } catch (err: any) { onError(err?.message || 'Identifier assignment failed.'); }
          }}>Assign Identifier</Button>
        </Card>
      </div>

      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-white">Identifier Allocation History ({history.length})</h3>
        <div className="max-h-64 space-y-1.5 overflow-y-auto">
          {history.slice(0, 30).map((h) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
              <div>
                <span className="font-mono font-semibold text-white">{h.identifier_value}</span>
                <Badge tone={h.is_current ? 'success' : 'neutral'} className="ml-2">{h.identifier_type}</Badge>
                <span className="ml-2 text-faint">{h.student_email}</span>
              </div>
              <span className="text-faint">{h.allocation_mode} â€¢ {h.assigned_by}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
