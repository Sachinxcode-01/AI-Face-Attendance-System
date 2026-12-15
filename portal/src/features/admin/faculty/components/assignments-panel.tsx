'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { DependentHierarchyBar, HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';
import { facultyApi } from '../api/faculty.api';
import { Eye, Plus, RefreshCw, Ban, Archive, RotateCcw, Upload, Sparkles } from 'lucide-react';

interface Props {
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
  onInspectFaculty: (facultyId: string) => void;
}

export function AssignmentsPanel({ onNotice, onError, onRefreshDashboard, onInspectFaculty }: Props) {
  const [rows, setRows] = useState<any[]>([]);
  const [eligibilities, setEligibilities] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [status, setStatus] = useState('all');
  const [respFilter, setRespFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const [hierarchy, setHierarchy] = useState<HierarchySelection>({
    campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '',
  });
  const [opts, setOpts] = useState<HierarchyOptionsData>({
    campuses: [], departments: [], programmes: [], curricula: [], academic_years: [], terms: [], cohorts: [], sections: [], classrooms: [], subjects: [], offerings: [],
  });

  const [showAssign, setShowAssign] = useState(false);
  const [assignForm, setAssignForm] = useState({
    faculty_user_id: '', subject_id: '', subject_offering_id: '', responsibility: 'primary_lecturer',
    lab_group: '', weekly_hours: '4', effective_start_date: new Date().toISOString().slice(0, 10),
    effective_end_date: '', reason: '', allow_exceptional_eligibility: false,
  });
  const [recs, setRecs] = useState<any[]>([]);

  const [showElig, setShowElig] = useState(false);
  const [eligForm, setEligForm] = useState({ faculty_user_id: '', subject_id: '', category: 'core', qualification_note: '' });

  const [depModal, setDepModal] = useState<{ item: any; deps: any; mode: 'revoke' | 'replace' } | null>(null);
  const [replaceFacId, setReplaceFacId] = useState('');
  const [actionReason, setActionReason] = useState('');

  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('faculty_identifier,department_code,subject_code,section_code,responsibility,weekly_hours,effective_start_date\n');
  const csvTextRef = useRef(csvText);
  const [importPreview, setImportPreview] = useState<any>(null);
  const loadSeqRef = useRef(0);

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const [aRes, eRes] = await Promise.all([
        facultyApi.assignments.list({
          page, limit, status, responsibility: respFilter,
          department_id: hierarchy.department_id, programme_id: hierarchy.programme_id,
          section_id: hierarchy.section_id, term_id: hierarchy.term_id,
        }),
        facultyApi.eligibility.list({ status: 'active' }).catch(() => ({ eligibilities: [] })),
      ]);
      if (seq !== loadSeqRef.current) return;
      setRows(aRes.assignments || []);
      setTotal(aRes.total || 0);
      setEligibilities(eRes.eligibilities || []);
    } catch (err: any) {
      if (seq !== loadSeqRef.current) return;
      onError(err?.message || 'Failed to load faculty assignments.');
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [page, limit, status, respFilter, hierarchy, onError]);

  useEffect(() => {
    load();
    return () => {
      loadSeqRef.current += 1;
    };
  }, [load]);

  const openDeps = async (item: any, mode: 'revoke' | 'replace') => {
    try {
      const res = await facultyApi.assignments.dependencies(item.id);
      setDepModal({ item, deps: res.dependencies, mode });
      setActionReason('');
      setReplaceFacId('');
    } catch (err: any) {
      onError(err?.message || 'Failed to inspect assignment dependencies.');
    }
  };

      const parseImportRows = (rawCsv: string = csvText) => {
        const parsedRows: string[][] = [];
        let currentRow: string[] = [];
        let currentField = '';
        let inQuotes = false;

        for (let i = 0; i < rawCsv.length; i += 1) {
          const ch = rawCsv[i];
          if (inQuotes) {
            if (ch === '"') {
              if (rawCsv[i + 1] === '"') {
                currentField += '"';
                i += 1;
              } else {
                inQuotes = false;
              }
            } else {
              currentField += ch;
            }
          } else if (ch === '"') {
            inQuotes = true;
          } else if (ch === ',') {
            currentRow.push(currentField.trim());
            currentField = '';
          } else if (ch === '\r' || ch === '\n') {
            if (ch === '\r' && rawCsv[i + 1] === '\n') i += 1;
            currentRow.push(currentField.trim());
            currentField = '';
            if (currentRow.some((c) => c !== '')) parsedRows.push(currentRow);
            currentRow = [];
          } else {
            currentField += ch;
          }
        }
        if (currentField !== '' || currentRow.length > 0) {
          currentRow.push(currentField.trim());
          if (currentRow.some((c) => c !== '')) parsedRows.push(currentRow);
        }

        if (parsedRows.length < 2) return [];
        const headers = parsedRows[0].map((h) => h.toLowerCase());
        return parsedRows.slice(1).map((cols) => {
          const obj: Record<string, string> = {};
          headers.forEach((h, i) => { obj[h] = cols[i] || ''; });
          return obj;
        });
      };

      const columns: AdminColumn<any>[] = [
        { key: 'faculty', header: 'Faculty', render: (r) => <span className="font-semibold text-white">{r.faculty_email}</span> },
        { key: 'subject', header: 'Subject / Offering', render: (r) => <span>{r.subject_code ? `${r.subject_code} â€” ` : ''}{r.subject_name || 'Coordinator'}</span> },
        { key: 'section', header: 'Section / Group', render: (r) => <span>{r.section_name || 'â€”'}{r.lab_group ? ` (${r.lab_group})` : ''}</span> },
        { key: 'resp', header: 'Responsibility', render: (r) => <Badge tone="neutral">{r.responsibility}</Badge> },
        { key: 'hours', header: 'Weekly Hrs', render: (r) => <span className="font-mono text-white">{r.weekly_hours || 0}h</span> },
        {
          key: 'status', header: 'Status',
          render: (r) => <Badge tone={r.status === 'active' ? 'success' : r.status === 'revoked' || r.status === 'replaced' ? 'danger' : 'warning'}>{r.status}</Badge>,
        },
        {
          key: 'actions', header: 'Actions', align: 'right',
          render: (r) => (
            <div className="inline-flex flex-wrap justify-end gap-1">
              <button onClick={() => onInspectFaculty(r.faculty_user_id)} className="rounded bg-white/5 px-2 py-1 text-gray-200 hover:bg-white/10" title="Faculty Workload & Timeline"><Eye className="h-3.5 w-3.5 inline" /></button>
              {['active', 'scheduled'].includes(r.status) && (
                <>
                  <button onClick={() => openDeps(r, 'replace')} className="rounded bg-indigo-500/10 px-2 py-1 text-indigo-300 hover:bg-indigo-500/20" title="Replace Faculty"><RefreshCw className="h-3.5 w-3.5 inline" /></button>
                  <button onClick={() => openDeps(r, 'revoke')} className="rounded bg-red-500/10 px-2 py-1 text-red-300 hover:bg-red-500/20" title="Revoke Assignment"><Ban className="h-3.5 w-3.5 inline" /></button>
                </>
              )}
              {!['active', 'scheduled', 'archived'].includes(r.status) ? (
            <button onClick={async () => {
              try { await facultyApi.assignments.action(r.id, 'archive'); load(); }
              catch (err: any) { onError(err?.message || 'Failed to archive assignment.'); }
            }} className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10" title="Archive"><Archive className="h-3.5 w-3.5 inline" /></button>
              ) : r.status === 'archived' ? (
            <button onClick={async () => {
              try { await facultyApi.assignments.action(r.id, 'restore'); load(); }
              catch (err: any) { onError(err?.message || 'Failed to restore assignment.'); }
            }} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:bg-emerald-500/20" title="Restore"><RotateCcw className="h-3.5 w-3.5 inline" /></button>
              ) : null}
            </div>
          ),
        },
      ];

      return (
        <div className="space-y-4">
          <DependentHierarchyBar value={hierarchy} onChange={setHierarchy} onOptionsLoaded={setOpts} />

          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowElig(true)}>+ Subject Eligibility ({eligibilities.length})</Button>
            <Button variant="secondary" onClick={() => setShowImport(true)}><Upload className="h-4 w-4" /> Bulk CSV Import</Button>
            <Button onClick={() => { setShowAssign(true); setRecs([]); }}><Plus className="h-4 w-4" /> New Assignment</Button>
          </div>

          <AdminTable
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            loading={loading}
            filters={[
              {
                key: 'status', label: 'Status', value: status, onChange: setStatus,
                options: [
                  { label: 'All Statuses', value: 'all' },
                  { label: 'Active', value: 'active' },
                  { label: 'Scheduled', value: 'scheduled' },
                  { label: 'Revoked', value: 'revoked' },
                  { label: 'Replaced', value: 'replaced' },
                  { label: 'Archived', value: 'archived' },
                ],
              },
              {
                key: 'responsibility', label: 'Role', value: respFilter, onChange: setRespFilter,
                options: [
                  { label: 'All Responsibilities', value: 'all' },
                  { label: 'Primary Lecturer', value: 'primary_lecturer' },
                  { label: 'Co-Teacher', value: 'co_teacher' },
                  { label: 'Lab Instructor', value: 'lab_instructor' },
                  { label: 'Teaching Assistant', value: 'teaching_assistant' },
                  { label: 'Class Coordinator', value: 'class_coordinator' },
                ],
              },
            ]}
            onResetFilters={() => { setStatus('all'); setRespFilter('all'); setHierarchy({ campus_id: '', department_id: '', programme_id: '', academic_year_id: '', term_id: '', section_id: '' }); setPage(1); }}
            total={total}
            page={page}
            limit={limit}
            onPageChange={setPage}
            onLimitChange={setLimit}
            onExport={() => facultyApi.exportReport('assignments')}
            exportLabel="Export Assignments"
          />

          <Modal open={showAssign} onClose={() => setShowAssign(false)} title="Assign Faculty Subject Offering / Class" wide>
            <form className="space-y-3 text-xs" onSubmit={async (e) => {
              e.preventDefault();
              try {
                await facultyApi.assignments.create(assignForm.faculty_user_id.trim(), {
                  ...assignForm,
                  campus_id: hierarchy.campus_id || undefined,
                  department_id: hierarchy.department_id || undefined,
                  programme_id: hierarchy.programme_id || undefined,
                  section_id: hierarchy.section_id || undefined,
                  term_id: hierarchy.term_id || undefined,
                  weekly_hours: Number(assignForm.weekly_hours) || 0,
                  effective_end_date: assignForm.effective_end_date || undefined,
                });
                onNotice('Faculty assignment created and synced.');
                setShowAssign(false);
                load();
                onRefreshDashboard();
              } catch (err: any) { onError(err?.message || 'Assignment creation failed.'); }
            }}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <select value={assignForm.subject_id} onChange={(e) => setAssignForm({ ...assignForm, subject_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                  <option value="">Select Subject (for teaching duties)...</option>
                  {opts.subjects.map((s: any) => <option key={s.id} value={s.id}>{s.code} â€” {s.name}</option>)}
                </select>
                <select value={assignForm.subject_offering_id} onChange={(e) => setAssignForm({ ...assignForm, subject_offering_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                  <option value="">Optional Subject Offering...</option>
                  {opts.offerings.map((o: any) => <option key={o.id} value={o.id}>{o.academic_year} Sem {o.semester} ({o.id.slice(-6)})</option>)}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input required placeholder="Faculty Email or User ID *" value={assignForm.faculty_user_id} onChange={(e) => setAssignForm({ ...assignForm, faculty_user_id: e.target.value })} className="flex-1 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                <Button type="button" variant="secondary" onClick={async () => {
                  try {
                    const res = await facultyApi.recommendations({ subject_id: assignForm.subject_id, subject_offering_id: assignForm.subject_offering_id });
                    setRecs(res.recommendations || []);
                  } catch (err: any) { onError(err?.message || 'Failed to load faculty recommendations.'); }
                }}><Sparkles className="h-3.5 w-3.5" /> Recommend Faculty</Button>
              </div>
              {recs.length > 0 && (
                <div className="max-h-28 space-y-1 overflow-y-auto rounded-[6px] border border-indigo-500/30 bg-indigo-500/10 p-2">
                  {recs.slice(0, 5).map((rec) => (
                    <button key={rec.faculty_user_id} type="button" onClick={() => setAssignForm({ ...assignForm, faculty_user_id: rec.faculty_user_id })} className="flex w-full items-center justify-between rounded px-2 py-1 text-left hover:bg-white/10">
                      <span className="text-white">{rec.faculty_name} ({rec.faculty_email})</span>
                      <span className="text-indigo-200">Elig: {rec.eligible ? 'Yes' : 'No'} â€¢ Cap: {rec.remaining_scheduled_capacity}h â€¢ {rec.conflict_summary}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <select value={assignForm.responsibility} onChange={(e) => setAssignForm({ ...assignForm, responsibility: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                  <option value="primary_lecturer">Primary Lecturer</option>
                  <option value="co_teacher">Co-Teacher</option>
                  <option value="lab_instructor">Lab Instructor</option>
                  <option value="teaching_assistant">Teaching Assistant</option>
                  <option value="visiting_faculty">Visiting Faculty</option>
                  <option value="class_coordinator">Class Coordinator</option>
                  <option value="assistant_coordinator">Assistant Coordinator</option>
                </select>
                <input type="number" min={0} max={40} placeholder="Weekly Hrs" value={assignForm.weekly_hours} onChange={(e) => setAssignForm({ ...assignForm, weekly_hours: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                <input type="date" value={assignForm.effective_start_date} onChange={(e) => setAssignForm({ ...assignForm, effective_start_date: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                <input type="date" placeholder="End Date (opt)" value={assignForm.effective_end_date} onChange={(e) => setAssignForm({ ...assignForm, effective_end_date: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              </div>
              <label className="flex items-center gap-2 text-faint">
                <input type="checkbox" checked={assignForm.allow_exceptional_eligibility} onChange={(e) => setAssignForm({ ...assignForm, allow_exceptional_eligibility: e.target.checked })} />
                Approve exceptional subject eligibility override if not pre-qualified
              </label>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setShowAssign(false)}>Cancel</Button>
                <Button type="submit">Confirm Assignment</Button>
              </div>
            </form>
          </Modal>

          <Modal open={showElig} onClose={() => setShowElig(false)} title="Configure Faculty Subject Eligibility">
            <div className="space-y-3 text-xs">
              <input placeholder="Faculty Email or User ID *" value={eligForm.faculty_user_id} onChange={(e) => setEligForm({ ...eligForm, faculty_user_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <select value={eligForm.subject_id} onChange={(e) => setEligForm({ ...eligForm, subject_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                <option value="">Select Subject *</option>
                {opts.subjects.map((s: any) => <option key={s.id} value={s.id}>{s.code} â€” {s.name}</option>)}
              </select>
              <input placeholder="Qualification / domain note" value={eligForm.qualification_note} onChange={(e) => setEligForm({ ...eligForm, qualification_note: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setShowElig(false)}>Cancel</Button>
                <Button disabled={!eligForm.faculty_user_id || !eligForm.subject_id} onClick={async () => {
                  try {
                    await facultyApi.eligibility.grant(eligForm.faculty_user_id, eligForm);
                    onNotice('Subject eligibility configured.');
                    setShowElig(false);
                    load();
                  } catch (err: any) { onError(err?.message || 'Eligibility grant failed.'); }
                }}>Grant Eligibility</Button>
              </div>
            </div>
          </Modal>

          <Modal open={Boolean(depModal)} onClose={() => setDepModal(null)} title={depModal?.mode === 'replace' ? 'Replace Assigned Faculty' : 'Revoke Teaching Assignment'}>
            {depModal && (
              <div className="space-y-3 text-xs">
                <div className="rounded-[6px] border border-amber-500/30 bg-amber-500/10 p-3 space-y-1">
                  <p className="font-semibold text-amber-200">Authoritative Impact Dependencies:</p>
                  <p className="text-amber-100/80">Timetable Slots: {depModal.deps.timetable_slots} â€¢ Conducted Sessions (Preserved): {depModal.deps.conducted_sessions} â€¢ Live Sessions: {depModal.deps.live_sessions} â€¢ Enrolled Students: {depModal.deps.enrolled_students}</p>
                </div>
                {depModal.mode === 'replace' && (
                  <input required placeholder="Replacement Faculty Email or User ID *" value={replaceFacId} onChange={(e) => setReplaceFacId(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                )}
                <input required placeholder="Reason / decision reference *" value={actionReason} onChange={(e) => setActionReason(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => setDepModal(null)}>Cancel</Button>
                  <Button variant={depModal.mode === 'revoke' ? 'danger' : 'primary'} onClick={async () => {
                    try {
                      await facultyApi.assignments.action(depModal.item.id, depModal.mode, { replacement_faculty_id: replaceFacId, reason: actionReason || 'Admin update' });
                      onNotice(`Assignment ${depModal.mode} succeeded while preserving conducted session history.`);
                      setDepModal(null);
                      load();
                      onRefreshDashboard();
                    } catch (err: any) { onError(err?.message || 'Operation failed.'); }
                  }}>Confirm</Button>
                </div>
              </div>
            )}
          </Modal>

          <Modal open={showImport} onClose={() => setShowImport(false)} title="Bulk Faculty Assignment Import" wide>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-faint">Import validated subject and section allocations.</span>
                <Button variant="ghost" onClick={() => facultyApi.importTemplate()}>Download Template</Button>
              </div>
              <textarea rows={5} value={csvText} onChange={(e) => {
                const val = e.target.value;
                csvTextRef.current = val;
                setCsvText(val);
                setImportPreview(null);
              }} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] p-3 font-mono text-white" />
              {importPreview && <p className="text-white">Valid: {importPreview.valid_count} â€¢ Errors: {importPreview.error_count}</p>}
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={async () => {
                  const snapshotText = csvText;
                  try {
                    const preview = await facultyApi.importPreview(parseImportRows(snapshotText));
                    if (csvTextRef.current !== snapshotText) return;
                    setImportPreview(preview);
                  } catch (err: any) {
                    if (csvTextRef.current === snapshotText) onError(err?.message || 'CSV preview failed.');
                  }
                }}>Validate &amp; Preview</Button>
                <Button disabled={!importPreview || importPreview.valid_count === 0} onClick={async () => {
                  try {
                    const out = await facultyApi.importConfirm(parseImportRows(csvText));
                    onNotice(`Imported ${out.created_count} faculty assignment(s).`);
                    setShowImport(false);
                    load();
                  } catch (err: any) { onError(err?.message || 'CSV import failed.'); }
                }}>Confirm Import</Button>
              </div>
            </div>
          </Modal>
        </div>
      );
    }
