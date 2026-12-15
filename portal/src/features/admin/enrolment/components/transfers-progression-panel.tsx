'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { enrolmentApi } from '../api/enrolment.api';
import { DependentHierarchyBar, HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
}

export function TransfersProgressionPanel({ onNotice, onError, onRefreshDashboard }: Props) {
  const [transfers, setTransfers] = useState<any[]>([]);
  const [progressions, setProgressions] = useState<any[]>([]);
  const [hierarchy, setHierarchy] = useState<HierarchySelection>({
    campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '',
  });
  const [opts, setOpts] = useState<HierarchyOptionsData>({
    campuses: [], departments: [], programmes: [], curricula: [], academic_years: [], terms: [], cohorts: [], sections: [], classrooms: [], subjects: [], offerings: [],
  });

  const [trForm, setTrForm] = useState({ student_user_id: '', transfer_type: 'section', effective_date: new Date().toISOString().slice(0, 10), reason: '' });
  const [trPreview, setTrPreview] = useState<any>(null);

  const [promoForm, setPromoForm] = useState({ student_ids_raw: '', cohort_id: '', target_semester: '2', target_academic_year: '2026-2027', progression_type: 'promotion', reason: '' });
  const [promoPreview, setPromoPreview] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const [tRes, pRes] = await Promise.all([enrolmentApi.transfers.list(), enrolmentApi.progression.list()]);
      setTransfers(tRes.transfers || []);
      setProgressions(pRes.progressions || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load transfers & progressions.');
    }
  }, [onError]);

  useEffect(() => { load(); }, [load]);

  const buildTransferPayload = () => ({
    student_user_id: trForm.student_user_id.trim(),
    transfer_type: trForm.transfer_type,
    to_campus_id: hierarchy.campus_id || undefined,
    to_department_id: hierarchy.department_id || undefined,
    to_programme_id: hierarchy.programme_id || undefined,
    to_section_id: hierarchy.section_id || undefined,
    effective_date: trForm.effective_date,
    reason: trForm.reason || 'Administrative academic transfer',
  });

  const buildPromoPayload = () => ({
    student_ids: promoForm.student_ids_raw ? promoForm.student_ids_raw.split(',').map((s) => s.trim()).filter(Boolean) : [],
    cohort_id: promoForm.cohort_id || undefined,
    programme_id: hierarchy.programme_id || undefined,
    department_id: hierarchy.department_id || undefined,
    target_term_id: hierarchy.term_id || undefined,
    target_section_id: hierarchy.section_id || undefined,
    target_semester: Number(promoForm.target_semester) || 2,
    target_academic_year: promoForm.target_academic_year,
    progression_type: promoForm.progression_type,
    reason: promoForm.reason,
  });

  return (
    <div className="space-y-4 text-xs">
      <DependentHierarchyBar value={hierarchy} onChange={setHierarchy} onOptionsLoaded={setOpts} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Controlled Academic Transfers</h3>
          <p className="text-faint">Pick destination Campus/Dept/Programme/Section in the bar above, preview impact, and execute or schedule.</p>
          <input placeholder="Student Email or User ID *" value={trForm.student_user_id} onChange={(e) => setTrForm({ ...trForm, student_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-2 gap-2">
            <select value={trForm.transfer_type} onChange={(e) => setTrForm({ ...trForm, transfer_type: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="section">Section Transfer</option>
              <option value="department">Department Transfer</option>
              <option value="programme">Programme Transfer</option>
              <option value="campus">Campus Transfer</option>
            </select>
            <input type="date" value={trForm.effective_date} onChange={(e) => setTrForm({ ...trForm, effective_date: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <input placeholder="Authorised reason *" value={trForm.reason} onChange={(e) => setTrForm({ ...trForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!trForm.student_user_id} onClick={async () => {
              try { setTrPreview(await enrolmentApi.transfers.preview(buildTransferPayload())); }
              catch (err: any) { onError(err?.message || 'Transfer preview failed.'); }
            }}>Preview Transfer Impact</Button>
            <Button disabled={!trForm.student_user_id || !trForm.reason} onClick={async () => {
              try {
                await enrolmentApi.transfers.confirm(buildTransferPayload());
                onNotice('Transfer processed cleanly while preserving historical attendance.');
                setTrPreview(null);
                load();
                onRefreshDashboard();
              } catch (err: any) { onError(err?.message || 'Transfer execution failed.'); }
            }}>Confirm Transfer</Button>
          </div>
          {trPreview?.impact && (
            <div className="rounded-[6px] border border-indigo-500/30 bg-indigo-500/10 p-3 space-y-1">
              <p className="font-semibold text-white">Impact Summary: {trPreview.impact.student_name}</p>
              <p className="text-indigo-200">Preserved attendance records: {trPreview.impact.preserved_attendance_records} â€¢ Destination seats free: {trPreview.impact.destination_capacity_available ?? 'N/A'}</p>
              {(trPreview.impact.warnings || []).map((w: string, i: number) => <p key={i} className="text-amber-300">{w}</p>)}
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Semester Promotion &amp; Repeat Engine</h3>
          <p className="text-faint">Creates sequential semester enrolments (never overwrites history). Select Cohort or enter Student IDs.</p>
          <div className="grid grid-cols-2 gap-2">
            <select value={promoForm.cohort_id} onChange={(e) => setPromoForm({ ...promoForm, cohort_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="">Target Cohort (or select hierarchy)...</option>
              {opts.cohorts.map((c: any) => <option key={c.id} value={c.id}>{c.code} â€” {c.name}</option>)}
            </select>
            <select value={promoForm.progression_type} onChange={(e) => setPromoForm({ ...promoForm, progression_type: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="promotion">Semester Promotion</option>
              <option value="repeat">Repeat Semester</option>
            </select>
          </div>
          <input placeholder="Optional comma-separated Student IDs" value={promoForm.student_ids_raw} onChange={(e) => setPromoForm({ ...promoForm, student_ids_raw: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 font-mono text-white" />
          <div className="grid grid-cols-2 gap-2">
            <input type="number" min={1} max={12} placeholder="Target Semester" value={promoForm.target_semester} onChange={(e) => setPromoForm({ ...promoForm, target_semester: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Target Academic Year" value={promoForm.target_academic_year} onChange={(e) => setPromoForm({ ...promoForm, target_academic_year: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={async () => {
              try { setPromoPreview(await enrolmentApi.progression.preview(buildPromoPayload())); }
              catch (err: any) { onError(err?.message || 'Progression preview failed.'); }
            }}>Preview Eligibility</Button>
            <Button onClick={async () => {
              try {
                const res = await enrolmentApi.progression.confirm(buildPromoPayload());
                onNotice(`Batch ${res.batch_id}: ${res.succeeded_count} succeeded, ${res.failed_count} failed.`);
                setPromoPreview(null);
                load();
                onRefreshDashboard();
              } catch (err: any) { onError(err?.message || 'Progression execution failed.'); }
            }}>Execute Batch</Button>
          </div>
          {promoPreview && (
            <div className="rounded-[6px] border border-white/10 bg-[#08080c] p-3">
              <p className="font-semibold text-white">Eligible: {promoPreview.eligible_count}/{promoPreview.total} â€¢ Blocked: {promoPreview.blocked_count}</p>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-white">Transfer Ledger ({transfers.length})</h3>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {transfers.slice(0, 20).map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div>
                  <span className="font-semibold text-white">{t.student_email}</span>
                  <Badge tone={t.status === 'executed' ? 'success' : 'warning'} className="ml-2">{t.transfer_type}: {t.status}</Badge>
                </div>
                {['pending', 'approved', 'scheduled'].includes(t.status) && (
                  <Button variant="secondary" onClick={async () => {
                    await enrolmentApi.transfers.action(t.id, 'execute');
                    load();
                  }}>Execute</Button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-white">Progression History ({progressions.length})</h3>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {progressions.slice(0, 20).map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div>
                  <span className="font-semibold text-white">{p.student_email}</span>
                  <span className="ml-2 text-faint">Sem {p.from_semester || '?'} â†’ {p.to_semester}</span>
                  <Badge tone={p.status === 'executed' ? 'success' : p.status === 'failed' ? 'danger' : 'warning'} className="ml-2">{p.status}</Badge>
                </div>
                {p.status === 'failed' && (
                  <Button variant="secondary" onClick={async () => {
                    await enrolmentApi.progression.retry(p.batch_id);
                    load();
                  }}>Retry Batch</Button>
                )}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
