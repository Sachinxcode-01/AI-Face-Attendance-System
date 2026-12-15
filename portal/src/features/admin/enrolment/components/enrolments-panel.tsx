'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DependentHierarchyBar, HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';
import { enrolmentApi } from '../api/enrolment.api';
import { AcademicEnrolmentItem } from '../types/enrolment.types';
import { Eye, Plus, BookOpen, Layers, Play, Pause, Archive, RotateCcw, Upload } from 'lucide-react';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
  onInspectStudent: (studentUserId: string) => void;
}

export function EnrolmentsPanel({ onNotice, onError, onRefreshDashboard, onInspectStudent }: Props) {
  const [rows, setRows] = useState<AcademicEnrolmentItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [hierarchy, setHierarchy] = useState<HierarchySelection>({
    campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '',
  });
  const [opts, setOpts] = useState<HierarchyOptionsData>({
    campuses: [], departments: [], programmes: [], curricula: [], academic_years: [], terms: [], cohorts: [], sections: [], classrooms: [], subjects: [], offerings: [],
  });

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({ student_user_id: '', semester_number: '1', academic_year: '2026-2027', roll_number: '', activate: true });

  const [sectionModal, setSectionModal] = useState<AcademicEnrolmentItem | null>(null);
  const [targetSectionId, setTargetSectionId] = useState('');

  const [subjectModal, setSubjectModal] = useState<AcademicEnrolmentItem | null>(null);
  const [registrations, setRegistrations] = useState<any[]>([]);
  const [offerings, setOfferings] = useState<any[]>([]);
  const [selectedOfferingId, setSelectedOfferingId] = useState('');

  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('student_identifier,programme_code,academic_year,academic_term,section_code\n');
  const [importPreview, setImportPreview] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await enrolmentApi.enrolments.list({
        page, limit, q: search, status,
        campus_id: hierarchy.campus_id,
        department_id: hierarchy.department_id,
        programme_id: hierarchy.programme_id,
        term_id: hierarchy.term_id,
        section_id: hierarchy.section_id,
      });
      setRows(res.enrolments || []);
      setTotal(res.total || 0);
    } catch (err: any) {
      onError(err?.message || 'Failed to load enrolments.');
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, status, hierarchy, onError]);

  useEffect(() => { load(); }, [load]);

  const handleLifecycle = async (id: string, act: string) => {
    try {
      await enrolmentApi.enrolments.action(id, act);
      onNotice(`Enrolment ${act} succeeded.`);
      load();
      onRefreshDashboard();
    } catch (err: any) {
      onError(err?.message || `Failed to ${act} enrolment.`);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await enrolmentApi.enrolments.create({
        student_user_id: createForm.student_user_id.trim(),
        campus_id: hierarchy.campus_id || undefined,
        department_id: hierarchy.department_id,
        programme_id: hierarchy.programme_id,
        academic_year_id: hierarchy.academic_year_id || undefined,
        term_id: hierarchy.term_id || undefined,
        section_id: hierarchy.section_id || undefined,
        semester_number: Number(createForm.semester_number) || 1,
        academic_year: createForm.academic_year,
        roll_number: createForm.roll_number || undefined,
        activate: createForm.activate,
      });
      onNotice('Enrolment created successfully.');
      setShowCreate(false);
      load();
      onRefreshDashboard();
    } catch (err: any) {
      onError(err?.message || 'Failed to create enrolment.');
    }
  };

  const openSubjects = async (r: AcademicEnrolmentItem) => {
    setSubjectModal(r);
    try {
      const [regRes, offRes] = await Promise.all([
        enrolmentApi.studentSubjects(r.student_user_id, r.id),
        enrolmentApi.offerings({ programme_id: r.programme_id }),
      ]);
      setRegistrations(regRes.registrations || []);
      setOfferings(offRes.offerings || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load subject registrations.');
    }
  };

  const handleRegisterSubject = async () => {
    if (!subjectModal || !selectedOfferingId) return;
    try {
      await enrolmentApi.registerSubject(subjectModal.student_user_id, {
        enrolment_id: subjectModal.id,
        offering_id: selectedOfferingId,
      });
      onNotice('Subject offering registered.');
      setSelectedOfferingId('');
      openSubjects(subjectModal);
    } catch (err: any) {
      onError(err?.message || 'Subject registration failed.');
    }
  };

  const parseImportRows = () => {
    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    return lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => { obj[h] = cols[i] || ''; });
      return obj;
    });
  };

  const columns: AdminColumn<AcademicEnrolmentItem>[] = [
    { key: 'student', header: 'Student', render: (r) => <div><p className="font-semibold text-white">{r.student_name}</p><p className="text-[11px] text-faint">{r.student_email}</p></div> },
    { key: 'roll', header: 'Roll No', render: (r) => <span className="font-mono text-white">{r.roll_number || 'â€”'}</span> },
    { key: 'prog', header: 'Programme / Sem', render: (r) => <span>{r.programme_code || r.programme_name || 'â€”'} â€¢ Sem {r.semester_number}</span> },
    { key: 'sec', header: 'Section', render: (r) => <span>{r.section_name || 'Unassigned'}</span> },
    { key: 'type', header: 'Type', render: (r) => <Badge tone="neutral">{r.enrolment_type}</Badge> },
    {
      key: 'status', header: 'Status',
      render: (r) => <Badge tone={r.status === 'active' ? 'success' : r.status === 'withdrawn' || r.status === 'on_hold' ? 'danger' : 'warning'}>{r.status}</Badge>,
    },
    {
      key: 'actions', header: 'Actions', align: 'right',
      render: (r) => (
        <div className="inline-flex flex-wrap justify-end gap-1">
          <button onClick={() => onInspectStudent(r.student_user_id)} className="rounded bg-white/5 px-2 py-1 text-gray-200 hover:bg-white/10" title="Full Academic Timeline"><Eye className="h-3.5 w-3.5 inline" /></button>
          <button onClick={() => { setSectionModal(r); setTargetSectionId(r.section_id || ''); }} className="rounded bg-white/5 px-2 py-1 text-indigo-300 hover:bg-white/10" title="Allocate Section"><Layers className="h-3.5 w-3.5 inline" /></button>
          <button onClick={() => openSubjects(r)} className="rounded bg-white/5 px-2 py-1 text-accent hover:bg-white/10" title="Subject Registrations"><BookOpen className="h-3.5 w-3.5 inline" /></button>
          {['draft', 'pending_approval', 'on_hold'].includes(r.status) && (
            <button onClick={() => handleLifecycle(r.id, 'activate')} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:bg-emerald-500/20" title="Activate"><Play className="h-3.5 w-3.5 inline" /></button>
          )}
          {r.status === 'active' && (
            <button onClick={() => handleLifecycle(r.id, 'suspend')} className="rounded bg-amber-500/10 px-2 py-1 text-amber-300 hover:bg-amber-500/20" title="Place On Hold"><Pause className="h-3.5 w-3.5 inline" /></button>
          )}
          {r.status !== 'archived' ? (
            <button onClick={() => handleLifecycle(r.id, 'archive')} className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10" title="Archive"><Archive className="h-3.5 w-3.5 inline" /></button>
          ) : (
            <button onClick={() => handleLifecycle(r.id, 'restore')} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:bg-emerald-500/20" title="Restore"><RotateCcw className="h-3.5 w-3.5 inline" /></button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <DependentHierarchyBar value={hierarchy} onChange={setHierarchy} onOptionsLoaded={setOpts} />

      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={() => setShowImport(true)}><Upload className="h-4 w-4" /> Bulk Enrolment Import</Button>
        <Button onClick={() => setShowCreate(true)}><Plus className="h-4 w-4" /> Create Enrolment</Button>
      </div>

      <AdminTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search student name, email, USN, or roll number..."
        filters={[{
          key: 'status', label: 'Status', value: status, onChange: setStatus,
          options: [
            { label: 'All Statuses', value: 'all' },
            { label: 'Active', value: 'active' },
            { label: 'Draft', value: 'draft' },
            { label: 'On Hold', value: 'on_hold' },
            { label: 'Temporary Break', value: 'temporary_break' },
            { label: 'Withdrawn', value: 'withdrawn' },
            { label: 'Completed', value: 'completed' },
            { label: 'Archived', value: 'archived' },
          ],
        }]}
        onResetFilters={() => { setSearch(''); setStatus('all'); setHierarchy({ campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '' }); setPage(1); }}
        total={total}
        page={page}
        limit={limit}
        onPageChange={setPage}
        onLimitChange={setLimit}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onExport={() => enrolmentApi.enrolments.exportCsv(status)}
        exportLabel="Export Enrolments"
        bulkActions={
          <Button variant="secondary" onClick={async () => {
            try {
              const res = await enrolmentApi.identifiers.bulkAllocate({ enrolment_ids: selectedIds });
              onNotice(`Allocated ${res.allocated_count} roll number(s).`);
              load();
            } catch (err: any) { onError(err?.message || 'Bulk roll allocation failed.'); }
          }}>Auto-Allocate Roll Numbers</Button>
        }
      />

      <Modal open={showCreate} onClose={() => setShowCreate(false)} title="Create Academic Enrolment">
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          <p className="text-faint">Uses the active Dependent Hierarchy filter above ({opts.departments.find((d) => d.id === hierarchy.department_id)?.name || 'Select Dept above'}).</p>
          <input required placeholder="Student Email or User ID *" value={createForm.student_user_id} onChange={(e) => setCreateForm({ ...createForm, student_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-3 gap-2">
            <input type="number" min={1} max={12} placeholder="Semester" value={createForm.semester_number} onChange={(e) => setCreateForm({ ...createForm, semester_number: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Academic Year" value={createForm.academic_year} onChange={(e) => setCreateForm({ ...createForm, academic_year: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Roll No (opt)" value={createForm.roll_number} onChange={(e) => setCreateForm({ ...createForm, roll_number: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <label className="flex items-center gap-2 text-white">
            <input type="checkbox" checked={createForm.activate} onChange={(e) => setCreateForm({ ...createForm, activate: e.target.checked })} />
            Activate enrolment immediately
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" disabled={!hierarchy.department_id || !hierarchy.programme_id}>Create Enrolment</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(sectionModal)} onClose={() => setSectionModal(null)} title="Allocate Student Section">
        {sectionModal && (
          <div className="space-y-3 text-xs">
            <p className="text-faint">Allocating <strong className="text-white">{sectionModal.student_name}</strong> (Sem {sectionModal.semester_number}) with real-time capacity enforcement.</p>
            <select value={targetSectionId} onChange={(e) => setTargetSectionId(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="">Select compatible section...</option>
              {opts.sections.filter((s: any) => Number(s.semester) === Number(sectionModal.semester_number)).map((s: any) => (
                <option key={s.id} value={s.id}>Section {s.name} ({s.enrolled_count || 0}/{s.capacity || 60} seats)</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setSectionModal(null)}>Cancel</Button>
              <Button disabled={!targetSectionId} onClick={async () => {
                try {
                  await enrolmentApi.assignSection(sectionModal.student_user_id, { enrolment_id: sectionModal.id, section_id: targetSectionId });
                  onNotice('Section allocated successfully.');
                  setSectionModal(null);
                  load();
                } catch (err: any) { onError(err?.message || 'Section allocation failed.'); }
              }}>Assign Section</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(subjectModal)} onClose={() => setSubjectModal(null)} title="Student Subject Registrations" wide>
        {subjectModal && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-2">
              <select value={selectedOfferingId} onChange={(e) => setSelectedOfferingId(e.target.value)} className="flex-1 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                <option value="">Select eligible subject offering...</option>
                {offerings.map((o) => <option key={o.id} value={o.id}>{o.subject_code} â€” {o.subject_name} (Sem {o.semester})</option>)}
              </select>
              <Button onClick={handleRegisterSubject} disabled={!selectedOfferingId}>Register Subject</Button>
            </div>
            <div className="space-y-1.5">
              {registrations.map((reg) => (
                <div key={reg.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                  <div>
                    <span className="font-semibold text-white">{reg.subject_code} {reg.subject_name}</span>
                    <Badge tone={reg.status === 'active' ? 'success' : 'neutral'} className="ml-2">{reg.status}</Badge>
                  </div>
                  {reg.status === 'active' && (
                    <Button variant="ghost" onClick={async () => {
                      await enrolmentApi.endRegistration(reg.id, { mode: 'drop', reason: 'Admin updated subject selection' });
                      openSubjects(subjectModal);
                    }}>Drop</Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={showImport} onClose={() => setShowImport(false)} title="Bulk Enrolment CSV Import" wide>
        <div className="space-y-3 text-xs">
          <div className="flex justify-between items-center">
            <span className="text-faint">Import student enrolments mapped against authoritative programmes and sections.</span>
            <Button variant="ghost" onClick={() => enrolmentApi.importTemplate()}>Download Template</Button>
          </div>
          <textarea rows={5} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] p-3 font-mono text-white" />
          {importPreview && (
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <p className="font-semibold text-white">Valid: {importPreview.valid_count} â€¢ Errors: {importPreview.error_count}</p>
              {(importPreview.errors || []).slice(0, 5).map((e: any, i: number) => <p key={i} className="text-red-300">Row {e.row}: {e.reason}</p>)}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={async () => setImportPreview(await enrolmentApi.importPreview(parseImportRows()))}>Validate &amp; Preview</Button>
            <Button disabled={!importPreview || importPreview.valid_count === 0} onClick={async () => {
              const out = await enrolmentApi.importConfirm(parseImportRows());
              onNotice(`Bulk enrolment imported ${out.created_count} record(s).`);
              setShowImport(false);
              load();
            }}>Confirm Import</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
