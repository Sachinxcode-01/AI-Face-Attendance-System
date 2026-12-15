'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DependentHierarchyBar, HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';
import { enrolmentApi } from '../api/enrolment.api';
import { StudentAdmissionItem } from '../types/enrolment.types';
import { CheckCircle2, ShieldCheck, XCircle, Archive, RotateCcw, Plus } from 'lucide-react';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
}

export function AdmissionsPanel({ onNotice, onError, onRefreshDashboard }: Props) {
  const [rows, setRows] = useState<StudentAdmissionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [hierarchy, setHierarchy] = useState<HierarchySelection>({
    campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '',
  });
  const [opts, setOpts] = useState<HierarchyOptionsData>({
    campuses: [], departments: [], programmes: [], curricula: [], academic_years: [], terms: [], cohorts: [], sections: [], classrooms: [], subjects: [], offerings: [],
  });
  const [form, setForm] = useState({
    full_name: '', email: '', admission_number: '', registration_number: '', admission_academic_year: '2026-2027',
    entry_semester: '1', admission_category: 'regular', curriculum_id: '', cohort_id: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await enrolmentApi.admissions.list({ page, limit, q: search, status });
      setRows(res.admissions || []);
      setTotal(res.total || 0);
    } catch (err: any) {
      onError(err?.message || 'Failed to load admissions.');
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, status, onError]);

  useEffect(() => { load(); }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await enrolmentApi.admissions.create({
        ...form,
        entry_semester: Number(form.entry_semester) || 1,
        campus_id: hierarchy.campus_id || undefined,
        department_id: hierarchy.department_id,
        programme_id: hierarchy.programme_id,
        section_id: hierarchy.section_id || undefined,
        curriculum_id: form.curriculum_id || undefined,
        cohort_id: form.cohort_id || undefined,
      });
      onNotice(`Admission record created for ${form.full_name || form.email}.`);
      setShowCreate(false);
      setForm({ full_name: '', email: '', admission_number: '', registration_number: '', admission_academic_year: '2026-2027', entry_semester: '1', admission_category: 'regular', curriculum_id: '', cohort_id: '' });
      load();
      onRefreshDashboard();
    } catch (err: any) {
      onError(err?.message || 'Admission creation failed.');
    }
  };

  const runAction = async (id: string, act: string, data: Record<string, unknown> = {}) => {
    try {
      await enrolmentApi.admissions.action(id, act, data);
      onNotice(`Admission ${act} completed.`);
      load();
      onRefreshDashboard();
    } catch (err: any) {
      onError(err?.message || `Failed to ${act} admission.`);
    }
  };

  const columns: AdminColumn<StudentAdmissionItem>[] = [
    { key: 'student', header: 'Applicant', render: (r) => <div><p className="font-semibold text-white">{r.student_name}</p><p className="text-[11px] text-faint">{r.student_email}</p></div> },
    { key: 'adm_no', header: 'Admission / Reg No', render: (r) => <span className="font-mono text-white">{r.admission_number || 'â€”'}</span> },
    { key: 'prog', header: 'Programme', render: (r) => <span>{r.department_name || 'â€”'} â€¢ {r.programme_code || r.programme_name || 'â€”'}</span> },
    { key: 'sem', header: 'Entry Sem', render: (r) => <span>Sem {r.entry_semester} ({r.admission_academic_year})</span> },
    {
      key: 'status', header: 'Status',
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          <Badge tone={r.status === 'approved' ? 'success' : r.status === 'rejected' ? 'danger' : 'warning'}>{r.status}</Badge>
          {r.eligibility_verified && <Badge tone="success">verified</Badge>}
        </div>
      ),
    },
    {
      key: 'actions', header: 'Actions', align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1">
          {!r.eligibility_verified && ['draft', 'pending_verification', 'pending_approval'].includes(r.status) && (
            <button onClick={() => runAction(r.id, 'verify')} className="rounded bg-white/5 px-2 py-1 text-indigo-300 hover:bg-white/10" title="Verify Eligibility">
              <ShieldCheck className="h-3.5 w-3.5 inline" /> Verify
            </button>
          )}
          {['draft', 'pending_verification', 'pending_approval'].includes(r.status) && (
            <>
              <button onClick={() => runAction(r.id, 'approve', { verify_now: true, send_invitation: true })} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:bg-emerald-500/20" title="Approve & Activate Initial Enrolment">
                <CheckCircle2 className="h-3.5 w-3.5 inline" /> Approve
              </button>
              <button onClick={() => runAction(r.id, 'reject', { reason: 'Rejected by admissions admin' })} className="rounded bg-red-500/10 px-2 py-1 text-red-300 hover:bg-red-500/20" title="Reject">
                <XCircle className="h-3.5 w-3.5 inline" />
              </button>
            </>
          )}
          {r.status !== 'archived' ? (
            <button onClick={() => runAction(r.id, 'archive')} className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10" title="Archive">
              <Archive className="h-3.5 w-3.5 inline" />
            </button>
          ) : (
            <button onClick={() => runAction(r.id, 'restore')} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:bg-emerald-500/20" title="Restore">
              <RotateCcw className="h-3.5 w-3.5 inline" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setShowCreate(true)}><Plus className="h-4 w-4" /> New Student Admission</Button>
      </div>
      <AdminTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search admission no or student email..."
        filters={[{
          key: 'status', label: 'Status', value: status, onChange: setStatus,
          options: [
            { label: 'All Statuses', value: 'all' },
            { label: 'Pending Approval', value: 'pending_approval' },
            { label: 'Approved', value: 'approved' },
            { label: 'Draft', value: 'draft' },
            { label: 'Rejected', value: 'rejected' },
            { label: 'Archived', value: 'archived' },
          ],
        }]}
        onResetFilters={() => { setSearch(''); setStatus('all'); setPage(1); }}
        total={total}
        page={page}
        limit={limit}
        onPageChange={setPage}
        onLimitChange={setLimit}
        onExport={() => enrolmentApi.admissions.exportCsv()}
        exportLabel="Export Admissions"
      />

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create Institutional Student Admission" wide>
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input required placeholder="Full Name *" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input required type="email" placeholder="Institutional Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <DependentHierarchyBar value={hierarchy} onChange={setHierarchy} onOptionsLoaded={setOpts} />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input placeholder="Admission No (auto if blank)" value={form.admission_number} onChange={(e) => setForm({ ...form, admission_number: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Academic Year" value={form.admission_academic_year} onChange={(e) => setForm({ ...form, admission_academic_year: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input type="number" min={1} max={12} placeholder="Entry Sem" value={form.entry_semester} onChange={(e) => setForm({ ...form, entry_semester: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <select value={form.cohort_id} onChange={(e) => setForm({ ...form, cohort_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              <option value="">Optional Cohort</option>
              {opts.cohorts.map((c) => <option key={c.id} value={c.id}>{c.code} â€” {c.name}</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" disabled={!hierarchy.department_id || !hierarchy.programme_id}>Create Admission</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
