'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { facultyApi } from '../api/faculty.api';
import { DependentHierarchyBar, HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
}

export function SubstitutesTransfersPanel({ onNotice, onError, onRefreshDashboard }: Props) {
  const [subs, setSubs] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [deptAssigns, setDeptAssigns] = useState<any[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [hierarchy, setHierarchy] = useState<HierarchySelection>({
    campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '',
  });
  const [opts, setOpts] = useState<HierarchyOptionsData>({
    campuses: [], departments: [], programmes: [], curricula: [], academic_years: [], terms: [], cohorts: [], sections: [], classrooms: [], subjects: [], offerings: [],
  });

  const [subForm, setSubForm] = useState({ original_faculty_id: '', substitute_faculty_id: '', subject_name: '', substitute_date: new Date().toISOString().slice(0, 10), start_time: '09:00', end_time: '10:00', reason: '' });
  const subFormRef = useRef(subForm);
  const [subPrev, setSubPrev] = useState<any>(null);

  const updateSubForm = (patch: Partial<typeof subForm>) => {
    setSubForm((prev) => {
      const next = { ...prev, ...patch };
      subFormRef.current = next;
      return next;
    });
    setSubPrev(null);
  };

  const [hodForm, setHodForm] = useState({ faculty_user_id: '', role_type: 'hod', is_primary: true, reason: '' });
  const [availForm, setAvailForm] = useState({ faculty_user_id: '', working_days: 'Mon,Tue,Wed,Thu,Fri', unavail_day: 'Fri', unavail_start: '14:00', unavail_end: '16:00' });
  const [polForm, setPolForm] = useState({ name: '', standard_weekly_hours: '16', max_weekly_hours: '22', daily_limit_hours: '6', publish: true });

  const load = useCallback(async () => {
    try {
      const [sRes, pRes, dRes, tRes] = await Promise.all([
        facultyApi.substitutions.list(),
        facultyApi.policies.list(),
        facultyApi.departments.list(),
        facultyApi.transfers.list(),
      ]);
      setSubs(sRes.substitutions || []);
      setPolicies(pRes.policies || []);
      setDeptAssigns(dRes.assignments || []);
      setTransfers(tRes.transfers || []);
    } catch (err: any) { onError(err?.message || 'Failed to load operational controls.'); }
  }, [onError]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4 text-xs">
      <DependentHierarchyBar value={hierarchy} onChange={setHierarchy} onOptionsLoaded={setOpts} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Substitute Teacher Allocation</h3>
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Original Faculty Email/ID *" value={subForm.original_faculty_id} onChange={(e) => updateSubForm({ original_faculty_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Substitute Faculty Email/ID *" value={subForm.substitute_faculty_id} onChange={(e) => updateSubForm({ substitute_faculty_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input placeholder="Subject *" value={subForm.subject_name} onChange={(e) => updateSubForm({ subject_name: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input type="date" value={subForm.substitute_date} onChange={(e) => updateSubForm({ substitute_date: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="09:00" value={subForm.start_time} onChange={(e) => updateSubForm({ start_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="10:00" value={subForm.end_time} onChange={(e) => updateSubForm({ end_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <input placeholder="Reason *" value={subForm.reason} onChange={(e) => updateSubForm({ reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={async () => {
              const snapshot = { ...subForm };
              const snapshotKey = JSON.stringify(snapshot);
              try {
                const res = await facultyApi.substitutions.preview(snapshot);
                if (JSON.stringify(subFormRef.current) !== snapshotKey) return;
                setSubPrev(res);
              } catch (err: any) {
                if (JSON.stringify(subFormRef.current) === snapshotKey) onError(err?.message || 'Substitution preview failed.');
              }
            }}>Preview Compatibility</Button>
            <Button onClick={async () => {
              try {
                await facultyApi.substitutions.confirm(subForm);
                onNotice('Substitute approved and scheduled without altering original assignment.');
                setSubPrev(null);
                load();
                onRefreshDashboard();
              } catch (err: any) { onError(err?.message || 'Substitution failed.'); }
            }}>Confirm Substitute</Button>
          </div>
          {subPrev && (
            <div className="rounded-[6px] border border-white/10 bg-[#08080c] p-2.5">
              <p className={subPrev.compatible ? 'text-emerald-300' : 'text-red-300'}>
                {subPrev.compatible ? `Compatible â€¢ Remaining capacity: ${subPrev.substitute_remaining_capacity}h` : `Conflicts: ${(subPrev.conflicts || []).join('; ')}`}
              </p>
            </div>
          )}
        </Card>

        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Department Assignments, HOD &amp; Transfers</h3>
          <p className="text-faint">Select destination Campus &amp; Department above ({opts.departments.find((d) => d.id === hierarchy.department_id)?.name || 'Pick Department'}).</p>
          <input placeholder="Faculty Email or User ID *" value={hodForm.faculty_user_id} onChange={(e) => setHodForm({ ...hodForm, faculty_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-2 gap-2">
            <select value={hodForm.role_type} onChange={(e) => setHodForm({ ...hodForm, role_type: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="member">Department Faculty Member</option>
              <option value="hod">Head of Department (HOD)</option>
              <option value="acting_hod">Acting HOD</option>
            </select>
            <input placeholder="Reason / order reference" value={hodForm.reason} onChange={(e) => setHodForm({ ...hodForm, reason: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button disabled={!hodForm.faculty_user_id || !hierarchy.department_id} onClick={async () => {
              try {
                await facultyApi.departments.assign(hodForm.faculty_user_id, { ...hodForm, department_id: hierarchy.department_id, campus_id: hierarchy.campus_id || undefined });
                onNotice('Department assignment recorded.');
                load();
              } catch (err: any) { onError(err?.message || 'Department assignment failed.'); }
            }}>Assign Department / HOD</Button>
            <Button variant="secondary" disabled={!hodForm.faculty_user_id || !hierarchy.department_id} onClick={async () => {
              try {
                await facultyApi.transfers.confirm({ faculty_user_id: hodForm.faculty_user_id, to_department_id: hierarchy.department_id, to_campus_id: hierarchy.campus_id || undefined, reason: hodForm.reason || 'Institutional department transfer' });
                onNotice('Faculty transfer processed while preserving history.');
                load();
              } catch (err: any) { onError(err?.message || 'Transfer failed.'); }
            }}>Execute Transfer</Button>
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Faculty Availability Configuration</h3>
          <input placeholder="Faculty Email or User ID *" value={availForm.faculty_user_id} onChange={(e) => setAvailForm({ ...availForm, faculty_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Working Days (e.g. Mon,Tue,Wed,Thu,Fri)" value={availForm.working_days} onChange={(e) => setAvailForm({ ...availForm, working_days: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-3 gap-2">
            <input placeholder="Unavail Day" value={availForm.unavail_day} onChange={(e) => setAvailForm({ ...availForm, unavail_day: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Start 14:00" value={availForm.unavail_start} onChange={(e) => setAvailForm({ ...availForm, unavail_start: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="End 16:00" value={availForm.unavail_end} onChange={(e) => setAvailForm({ ...availForm, unavail_end: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <Button disabled={!availForm.faculty_user_id} onClick={async () => {
            try {
              const existingRes = await facultyApi.availability.get(availForm.faculty_user_id);
              const existingSlots: Array<{ day: string; start_time: string; end_time: string }> = existingRes?.availability?.unavailable_slots || [];
              const newDay = availForm.unavail_day.trim();
              const newStart = availForm.unavail_start.trim();
              const newEnd = availForm.unavail_end.trim();
              const mergedSlots = [...existingSlots];
              if (newDay && newStart && newEnd) {
                const alreadyExists = mergedSlots.some(
                  (s) => String(s.day).trim().toLowerCase() === newDay.toLowerCase() && s.start_time === newStart && s.end_time === newEnd
                );
                if (!alreadyExists) mergedSlots.push({ day: newDay, start_time: newStart, end_time: newEnd });
              }
              await facultyApi.availability.save(availForm.faculty_user_id, {
                working_days: availForm.working_days.split(',').map((s) => s.trim()).filter(Boolean),
                unavailable_slots: mergedSlots,
              });
              onNotice('Faculty availability saved.');
            } catch (err: any) { onError(err?.message || 'Failed to save availability.'); }
          }}>Save Availability</Button>
        </Card>

        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Configurable Workload Policies ({policies.length})</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input placeholder="Policy Name *" value={polForm.name} onChange={(e) => setPolForm({ ...polForm, name: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white sm:col-span-2" />
            <input type="number" placeholder="Std Hrs" value={polForm.standard_weekly_hours} onChange={(e) => setPolForm({ ...polForm, standard_weekly_hours: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input type="number" placeholder="Max Hrs" value={polForm.max_weekly_hours} onChange={(e) => setPolForm({ ...polForm, max_weekly_hours: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <Button disabled={!polForm.name} onClick={async () => {
            try {
              await facultyApi.policies.create({
                name: polForm.name,
                department_id: hierarchy.department_id || undefined,
                standard_weekly_hours: Number(polForm.standard_weekly_hours),
                max_weekly_hours: Number(polForm.max_weekly_hours),
                daily_limit_hours: Number(polForm.daily_limit_hours),
                publish: polForm.publish,
              });
              onNotice('Workload policy saved.');
              setPolForm({ ...polForm, name: '' });
              load();
            } catch (err: any) { onError(err?.message || 'Policy creation failed.'); }
          }}>Save &amp; Publish Policy</Button>
          <div className="max-h-28 space-y-1 overflow-y-auto pt-1">
            {policies.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5">
                <span className="text-white">{p.name} (Max {p.max_weekly_hours}h)</span>
                <Badge tone={p.status === 'published' ? 'success' : 'warning'}>{p.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-white">Substitutions Ledger ({subs.length})</h3>
          <div className="max-h-48 space-y-1.5 overflow-y-auto">
            {subs.slice(0, 20).map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div>
                  <span className="font-semibold text-white">{s.subject_name}</span>
                  <span className="ml-2 text-faint">{s.original_faculty_email} â†’ {s.substitute_faculty_email}</span>
                  <Badge tone={s.status === 'approved' || s.status === 'completed' ? 'success' : 'warning'} className="ml-2">{s.status}</Badge>
                </div>
                {['pending', 'approved', 'scheduled'].includes(s.status) && (
                  <Button variant="ghost" onClick={async () => {
                    try { await facultyApi.substitutions.action(s.id, 'cancel'); load(); }
                    catch (err: any) { onError(err?.message || 'Failed to cancel substitution.'); }
                  }}>Cancel</Button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-white">Department &amp; Transfer Records ({deptAssigns.length + transfers.length})</h3>
          <div className="max-h-48 space-y-1.5 overflow-y-auto">
            {deptAssigns.slice(0, 15).map((d) => (
              <div key={d.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div>
                  <span className="font-semibold text-white">{d.faculty_email}</span>
                  <span className="ml-2 text-faint">{d.department_name || d.department_id} ({d.role_type})</span>
                  <Badge tone={d.status === 'active' ? 'success' : 'neutral'} className="ml-2">{d.status}</Badge>
                </div>
                {d.status === 'active' && (
                  <Button variant="ghost" onClick={async () => {
                    try { await facultyApi.departments.revoke(d.id, 'Admin removed'); load(); }
                    catch (err: any) { onError(err?.message || 'Failed to revoke department assignment.'); }
                  }}>Revoke</Button>
                )}
              </div>
            ))}
            {transfers.slice(0, 15).map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div>
                  <span className="font-semibold text-white">{t.faculty_email}</span>
                  <span className="ml-2 text-faint">Transfer ({t.effective_date ? new Date(t.effective_date).toLocaleDateString() : 'â€”'}){t.reason ? ` â€” ${t.reason}` : ''}</span>
                  <Badge tone={t.status === 'executed' ? 'success' : 'warning'} className="ml-2">{t.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
