'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { DependencyModal } from '@/features/admin/shared/DependencyModal';
import { EnrolmentConsole, EnrolmentTab } from '@/features/admin/enrolment/components/enrolment-console';
import { api } from '@/lib/api';
import {
  UserPlus,
  Upload,
  ShieldCheck,
  ShieldOff,
  ArrowUpRight,
  Pencil,
  Eye,
  Mail,
  ArrowRightLeft,
  Archive,
  RotateCcw,
  Trash2,
} from 'lucide-react';

export default function AdminStudentsPage() {
  const [students, setStudents] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [semFilter, setSemFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showAdd, setShowAdd] = useState(false);
  const [savingAdd, setSavingAdd] = useState(false);
  const [form, setForm] = useState({
    full_name: '', email: '', student_id: '', roll_number: '',
    department: '', course: '', semester: '1', section: 'A', academic_year: '2026-2027', phone: '',
  });

  const [editing, setEditing] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({
    full_name: '', student_id: '', roll_number: '', department: '', course: '', semester: '', section: '', academic_year: '', phone: '', version: 1,
  });
  const [editDirty, setEditDirty] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const [viewing, setViewing] = useState<any | null>(null);
  const [activityData, setActivityData] = useState<any>(null);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const activityReqIdRef = useRef(0);

  const [transferTarget, setTransferTarget] = useState<any | null>(null);
  const [transferForm, setTransferForm] = useState({ department: '', course: '', semester: '', section: '', academic_year: '', effective_date: '', reason: '' });

  const [depTarget, setDepTarget] = useState<{ item: any; mode: 'archive' | 'delete' } | null>(null);

  const [showBulk, setShowBulk] = useState(false);
  const [csvText, setCsvText] = useState('email,full_name,student_id,department,semester,section\n');
  const [preview, setPreview] = useState<any>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [promoSemester, setPromoSemester] = useState('');
  const [promoPreview, setPromoPreview] = useState<any>(null);
  const promoReqIdRef = useRef(0);
  const [bulkSection, setBulkSection] = useState('');
  const [activeTab, setActiveTab] = useState<EnrolmentTab>('registry');
  const [historyStudentId, setHistoryStudentId] = useState<string | null>(null);

  const loadStudents = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { role: 'student', page, limit };
      if (search.trim()) params.q = search.trim();
      if (statusFilter !== 'all') params.account_status = statusFilter;
      if (deptFilter !== 'all') params.department = deptFilter;
      if (semFilter !== 'all') params.semester = semFilter;
      const [res, deptRes] = await Promise.all([
        api.admin.users(params),
        api.admin.departments.list().catch(() => ({ departments: [] })),
      ]);
      setStudents(res?.users || []);
      setTotal(res?.total || 0);
      setDepartments(deptRes?.departments || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load students.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, deptFilter, semFilter, page, limit]);

  useEffect(() => {
    loadStudents();
  }, [loadStudents]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAdd) return;
    setSavingAdd(true);
    setError('');
    try {
      await api.admin.createUser({ ...form, role: 'student' });
      setNotice(`Registered student ${form.full_name}.`);
      setShowAdd(false);
      setForm({ full_name: '', email: '', student_id: '', roll_number: '', department: '', course: '', semester: '1', section: 'A', academic_year: '2026-2027', phone: '' });
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Failed to register student.');
    } finally {
      setSavingAdd(false);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    setError('');
    try {
      await api.admin.updateUserStatus(id, status);
      setNotice(`Student account marked ${status}.`);
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Failed to update status.');
    }
  };

  const handleInvite = async (s: any) => {
    setError('');
    try {
      const res = await api.admin.inviteUser(s.id);
      setNotice(res.message || `Invitation issued for ${s.email}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to send invitation.');
    }
  };

  const openEdit = (s: any) => {
    setEditing(s);
    setEditForm({
      full_name: s.full_name || '',
      student_id: s.student_id || '',
      roll_number: s.roll_number || '',
      department: s.department || '',
      course: s.course || '',
      semester: s.semester || '',
      section: s.section || '',
      academic_year: s.academic_year || '',
      phone: s.phone || '',
      version: s.version || 1,
    });
    setEditDirty(false);
  };

  const closeEdit = () => {
    if (editDirty && !window.confirm('You have unsaved changes. Discard them?')) return;
    setEditing(null);
    setEditDirty(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || savingEdit) return;
    setSavingEdit(true);
    setError('');
    try {
      const { version, ...rest } = editForm;
      await api.admin.updateUser(editing.id, { ...rest, if_version: version });
      setNotice(`Updated student ${editForm.full_name}.`);
      setEditing(null);
      setEditDirty(false);
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Failed to update student.');
    } finally {
      setSavingEdit(false);
    }
  };

  const closeViewProfile = () => {
    activityReqIdRef.current += 1;
    setViewing(null);
    setActivityData(null);
    setLoadingActivity(false);
  };

  const openViewProfile = async (s: any) => {
    const reqId = ++activityReqIdRef.current;
    setViewing(s);
    setLoadingActivity(true);
    setActivityData(null);
    try {
      const res = await api.admin.userActivity(s.id);
      if (activityReqIdRef.current !== reqId) return;
      setActivityData(res);
    } catch (err: any) {
      if (activityReqIdRef.current !== reqId) return;
      setError(err?.message || 'Failed to load student profile activity.');
    } finally {
      if (activityReqIdRef.current === reqId) {
        setLoadingActivity(false);
      }
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferTarget) return;
    setError('');
    try {
      await api.admin.transferUser(transferTarget.id, transferForm);
      setNotice(`Transferred ${transferTarget.full_name} (historical attendance preserved).`);
      setTransferTarget(null);
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Transfer failed.');
    }
  };

  const parseCsvRows = () => {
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

  const handleDownloadTemplate = () => {
    const template = 'email,full_name,student_id,department,course,semester,section,academic_year,phone\nstudent1@campus.edu,Jane Doe,USN001,Computer Science,B.Tech,3,A,2026-2027,+919999999999\n';
    const blob = new Blob([template], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'smartface_students_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleBulkPreview = async () => {
    setError('');
    try {
      const rows = parseCsvRows();
      const res = await api.admin.bulkPreview(rows, 'student');
      setPreview(res);
    } catch (err: any) {
      setError(err?.message || 'Bulk preview failed.');
    }
  };

  const handleBulkCommit = async () => {
    setError('');
    try {
      const rows = parseCsvRows();
      const res = await api.admin.bulkImport(rows, 'student');
      setNotice(res?.message || 'Bulk import completed.');
      setShowBulk(false);
      setPreview(null);
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Bulk import failed.');
    }
  };

  const closePromoPreview = () => {
    promoReqIdRef.current += 1;
    setPromoPreview(null);
  };

  const handlePreviewPromote = async () => {
    const capturedSemester = promoSemester.trim();
    if (!selectedIds.length || !capturedSemester) return;
    const capturedIds = [...selectedIds];
    const reqId = ++promoReqIdRef.current;
    setError('');
    try {
      const res = await api.admin.promotePreview({ student_ids: capturedIds, target_semester: capturedSemester });
      if (promoReqIdRef.current !== reqId) return;
      setPromoPreview({ ...res, capturedIds, capturedSemester });
    } catch (err: any) {
      if (promoReqIdRef.current !== reqId) return;
      setError(err?.message || 'Promotion preview failed.');
    }
  };

  const handleConfirmPromote = async () => {
    if (!promoPreview) return;
    const capturedIds: string[] = promoPreview.capturedIds || [];
    const capturedSemester: string = promoPreview.capturedSemester || '';
    if (!capturedIds.length || !capturedSemester) return;
    const inputsMatch =
      capturedSemester === promoSemester.trim() &&
      capturedIds.length === selectedIds.length &&
      capturedIds.every((id, idx) => id === selectedIds[idx]);
    if (!inputsMatch) {
      setError('Selected students or target semester changed after preview. Please run Promote Preview again.');
      closePromoPreview();
      return;
    }
    const eligibleIds = Array.isArray(promoPreview.preview)
      ? promoPreview.preview.filter((p: any) => p.eligible).map((p: any) => p.id)
      : capturedIds;
    if (!eligibleIds.length) {
      setError('No eligible students in preview to promote.');
      return;
    }
    setError('');
    try {
      const res = await api.admin.promoteStudents({ student_ids: eligibleIds, target_semester: capturedSemester });
      const skippedText = res.skipped_count ? ` (${res.skipped_count} ineligible skipped)` : '';
      setNotice(`Promoted ${res.modified_count} student(s) to semester ${capturedSemester}${skippedText}.`);
      setSelectedIds([]);
      setPromoSemester('');
      closePromoPreview();
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Promotion failed.');
    }
  };

  const handleBulkSectionAssign = async () => {
    if (!selectedIds.length || !bulkSection.trim()) return;
    try {
      const res = await api.admin.bulkAssign({ student_ids: selectedIds, section: bulkSection.trim() });
      setNotice(`Assigned ${res.modified_count} student(s) to section ${bulkSection.trim()}.`);
      setBulkSection('');
      setSelectedIds([]);
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Bulk section assignment failed.');
    }
  };

  const handleBulkStatus = async (status: 'active' | 'suspended' | 'archived') => {
    if (!selectedIds.length) return;
    try {
      const res = await api.admin.bulkStatus(selectedIds, status);
      setNotice(`Marked ${res.modified_count} student(s) as ${status}.`);
      setSelectedIds([]);
      loadStudents();
    } catch (err: any) {
      setError(err?.message || 'Bulk status update failed.');
    }
  };

  const columns: AdminColumn<any>[] = [
    {
      key: 'student',
      header: 'Student',
      sortable: true,
      sortValue: (s) => s.full_name || '',
      render: (s) => (
        <div>
          <p className="font-semibold text-white">{s.full_name}</p>
          <p className="text-[11px] text-faint">{s.email}</p>
        </div>
      ),
    },
    {
      key: 'student_id',
      header: 'ID / USN',
      sortable: true,
      sortValue: (s) => s.student_id || '',
      render: (s) => <span className="font-mono text-white">{s.student_id || 'â€”'}</span>,
    },
    {
      key: 'department',
      header: 'Department',
      sortable: true,
      sortValue: (s) => s.department || '',
      render: (s) => <span>{s.department || 'â€”'}</span>,
    },
    {
      key: 'sem_sec',
      header: 'Sem / Sec',
      render: (s) => <span>Sem {s.semester || 'â€”'} / {s.section || 'â€”'}</span>,
    },
    {
      key: 'biometric',
      header: 'Biometric',
      render: (s) => (
        <Badge tone={s.biometric_registered ? 'success' : 'warning'}>
          {s.biometric_registered ? 'Enrolled' : 'Pending'}
        </Badge>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (s) => s.account_status || 'active',
      render: (s) => (
        <Badge tone={s.account_status === 'active' ? 'success' : s.account_status === 'suspended' ? 'danger' : 'neutral'}>
          {s.account_status || 'active'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="inline-flex flex-wrap justify-end gap-1">
          <button onClick={() => openViewProfile(s)} className="rounded bg-white/5 px-2 py-1 text-gray-200 hover:bg-white/10" title="View Profile & Activity">
            <Eye className="h-3.5 w-3.5 inline" />
          </button>
          <button onClick={() => openEdit(s)} className="rounded bg-white/5 px-2 py-1 text-accent hover:bg-white/10" title="Edit Student">
            <Pencil className="h-3.5 w-3.5 inline" />
          </button>
          <button
            onClick={() => {
              setTransferTarget(s);
              setTransferForm({
                department: s.department || '',
                course: s.course || '',
                semester: s.semester || '',
                section: s.section || '',
                academic_year: s.academic_year || '',
                effective_date: new Date().toISOString().slice(0, 10),
                reason: '',
              });
            }}
            className="rounded bg-white/5 px-2 py-1 text-indigo-300 hover:bg-white/10"
            title="Transfer Section/Dept"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 inline" />
          </button>
          <button onClick={() => handleInvite(s)} className="rounded bg-white/5 px-2 py-1 text-emerald-300 hover:bg-white/10" title="Send/Resend Invitation">
            <Mail className="h-3.5 w-3.5 inline" />
          </button>
          {s.account_status !== 'suspended' ? (
            <button onClick={() => handleStatusChange(s.id, 'suspended')} className="rounded bg-amber-500/10 px-2 py-1 text-amber-300 hover:bg-amber-500/20" title="Suspend">
              <ShieldOff className="h-3.5 w-3.5 inline" />
            </button>
          ) : (
            <button onClick={() => handleStatusChange(s.id, 'active')} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:bg-emerald-500/20" title="Reactivate">
              <ShieldCheck className="h-3.5 w-3.5 inline" />
            </button>
          )}
          {s.account_status === 'archived' ? (
            <button
              onClick={async () => {
                setError('');
                try {
                  await api.admin.restoreUser(s.id);
                  setNotice(`Restored ${s.full_name}.`);
                  loadStudents();
                } catch (err: any) {
                  setError(err?.message || 'Failed to restore student.');
                }
              }}
              className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300 hover:bg-emerald-500/20"
              title="Restore Student"
            >
              <RotateCcw className="h-3.5 w-3.5 inline" />
            </button>
          ) : (
            <button onClick={() => setDepTarget({ item: s, mode: 'archive' })} className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10" title="Archive Student">
              <Archive className="h-3.5 w-3.5 inline" />
            </button>
          )}
          <button onClick={() => setDepTarget({ item: s, mode: 'delete' })} className="rounded bg-red-500/10 px-2 py-1 text-red-300 hover:bg-red-500/20" title="Delete (Dependency Checked)">
            <Trash2 className="h-3.5 w-3.5 inline" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Institutional Registry"
        title="Student Management"
        subtitle={`Managing ${total} enrolled student records with tenant isolation and audit logging.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setShowBulk(true)}>
              <Upload className="h-4 w-4" /> Bulk Import
            </Button>
            <Button onClick={() => setShowAdd(true)}>
              <UserPlus className="h-4 w-4" /> Register Student
            </Button>
          </div>
        }
      />

      {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}
      {error && activeTab !== 'registry' && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}

      <EnrolmentConsole
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onNotice={(m) => { setNotice(m); setError(''); }}
        onError={(m) => setError(m)}
        inspectedStudentId={historyStudentId}
        onInspectStudent={setHistoryStudentId}
        registryContent={
          <AdminTable
        columns={columns}
        rows={students}
        rowKey={(s) => s.id}
        loading={loading}
        error={error}
        emptyText="No students found matching current filters."
        search={search}
        onSearch={setSearch}
        searchPlaceholder="Search by name, email, USN, or roll number..."
        filters={[
          {
            key: 'department',
            label: 'Department',
            value: deptFilter,
            onChange: setDeptFilter,
            options: [
              { label: 'All Departments', value: 'all' },
              ...departments.map((d) => ({ label: d.name, value: d.name })),
            ],
          },
          {
            key: 'semester',
            label: 'Semester',
            value: semFilter,
            onChange: setSemFilter,
            options: [
              { label: 'All Semesters', value: 'all' },
              ...['1', '2', '3', '4', '5', '6', '7', '8'].map((s) => ({ label: `Semester ${s}`, value: s })),
            ],
          },
          {
            key: 'status',
            label: 'Status',
            value: statusFilter,
            onChange: setStatusFilter,
            options: [
              { label: 'All Statuses', value: 'all' },
              { label: 'Active', value: 'active' },
              { label: 'Suspended', value: 'suspended' },
              { label: 'Archived', value: 'archived' },
            ],
          },
        ]}
        onResetFilters={() => {
          setSearch('');
          setDeptFilter('all');
          setSemFilter('all');
          setStatusFilter('all');
          setPage(1);
        }}
        total={total}
        page={page}
        limit={limit}
        onPageChange={setPage}
        onLimitChange={setLimit}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onExport={() => api.admin.exportStudentsCsv()}
        exportLabel="Export CSV"
        bulkActions={
          <>
            <input
              value={promoSemester}
              onChange={(e) => setPromoSemester(e.target.value)}
              placeholder="Target Sem"
              className="w-24 rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
            />
            <Button variant="secondary" onClick={handlePreviewPromote} disabled={!promoSemester.trim()}>
              <ArrowUpRight className="h-3.5 w-3.5" /> Promote Preview
            </Button>
            <input
              value={bulkSection}
              onChange={(e) => setBulkSection(e.target.value)}
              placeholder="Section"
              className="w-20 rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
            />
            <Button variant="secondary" onClick={handleBulkSectionAssign} disabled={!bulkSection.trim()}>Assign Sec</Button>
            <Button variant="secondary" onClick={() => handleBulkStatus('active')}>Activate</Button>
            <Button variant="secondary" onClick={() => handleBulkStatus('suspended')}>Suspend</Button>
            <Button variant="danger" onClick={() => handleBulkStatus('archived')}>Archive</Button>
          </>
        }
      />
        }
      />

      {/* Profile & Activity Modal */}
      <Modal open={Boolean(viewing)} onClose={closeViewProfile} title="Student Profile & Institutional Activity" wide>
        {viewing && (
          <div className="space-y-4 text-xs">
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3 grid grid-cols-2 gap-2">
              <div><p className="text-faint">Name</p><p className="font-semibold text-white">{viewing.full_name}</p></div>
              <div><p className="text-faint">Email</p><p className="text-white break-all">{viewing.email}</p></div>
              <div><p className="text-faint">USN / Roll</p><p className="font-mono text-white">{viewing.student_id || 'â€”'}</p></div>
              <div><p className="text-faint">Academic Placement</p><p className="text-white">{viewing.department || 'â€”'} â€¢ Sem {viewing.semester || 'â€”'} / {viewing.section || 'â€”'}</p></div>
            </div>
            {loadingActivity ? (
              <p className="text-faint">Loading authoritative student activity...</p>
            ) : activityData ? (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <Button variant="secondary" onClick={() => setHistoryStudentId(viewing.id)}>Open Full Academic Timeline</Button>
                </div>
                {activityData.attendance_summary && (
                  <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3 flex flex-wrap gap-4">
                    <span>Attendance: <strong className="text-emerald-300">{activityData.attendance_summary.overall_attendance ?? 0}%</strong></span>
                    <span>Sessions: <strong className="text-white">{activityData.attendance_summary.total_present}/{activityData.attendance_summary.total_conducted}</strong></span>
                    <span>Standing: <strong className="text-accent">{activityData.attendance_summary.standing}</strong></span>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <p className="font-semibold text-white mb-1">Leaves ({activityData.leaves?.length || 0})</p>
                    {(activityData.leaves || []).slice(0, 4).map((l: any) => (
                      <p key={l.id} className="text-faint truncate">{l.start_date} ({l.status}): {l.reason}</p>
                    ))}
                  </div>
                  <div className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <p className="font-semibold text-white mb-1">Disputes ({activityData.disputes?.length || 0})</p>
                    {(activityData.disputes || []).slice(0, 4).map((d: any) => (
                      <p key={d.id} className="text-faint truncate">{d.subject || d.session_id} ({d.status})</p>
                    ))}
                  </div>
                </div>
                <div className="rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                  <p className="font-semibold text-white mb-1">Guardian Links ({activityData.guardian_links?.length || 0})</p>
                  {(activityData.guardian_links || []).map((g: any) => (
                    <p key={g.id} className="text-faint">{g.parent_email} â€¢ {g.relationship_type} â€¢ <span className="text-white">{g.status}</span></p>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </Modal>

      {/* Edit Modal */}
      <Modal open={Boolean(editing)} onClose={closeEdit} title="Edit Student Record">
        <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
          <input required placeholder="Full Name" value={editForm.full_name} onChange={(e) => { setEditForm({ ...editForm, full_name: e.target.value }); setEditDirty(true); }} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="USN / Reg No" value={editForm.student_id} onChange={(e) => { setEditForm({ ...editForm, student_id: e.target.value }); setEditDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Roll Number" value={editForm.roll_number} onChange={(e) => { setEditForm({ ...editForm, roll_number: e.target.value }); setEditDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="Department" value={editForm.department} onChange={(e) => { setEditForm({ ...editForm, department: e.target.value }); setEditDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Course" value={editForm.course} onChange={(e) => { setEditForm({ ...editForm, course: e.target.value }); setEditDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input placeholder="Semester" value={editForm.semester} onChange={(e) => { setEditForm({ ...editForm, semester: e.target.value }); setEditDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Section" value={editForm.section} onChange={(e) => { setEditForm({ ...editForm, section: e.target.value }); setEditDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Academic Year" value={editForm.academic_year} onChange={(e) => { setEditForm({ ...editForm, academic_year: e.target.value }); setEditDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <input placeholder="Phone" value={editForm.phone} onChange={(e) => { setEditForm({ ...editForm, phone: e.target.value }); setEditDirty(true); }} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={closeEdit}>Cancel</Button>
            <Button type="submit" loading={savingEdit}>Save Changes</Button>
          </div>
        </form>
      </Modal>

      {/* Transfer Modal */}
      <Modal open={Boolean(transferTarget)} onClose={() => setTransferTarget(null)} title="Transfer Student Academic Assignment">
        {transferTarget && (
          <form onSubmit={handleTransferSubmit} className="space-y-3 text-xs">
            <p className="text-faint">Transferring <strong className="text-white">{transferTarget.full_name}</strong> preserves all historical attendance under prior assignments.</p>
            <input placeholder="Destination Department" value={transferForm.department} onChange={(e) => setTransferForm({ ...transferForm, department: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="grid grid-cols-3 gap-2">
              <input placeholder="Course" value={transferForm.course} onChange={(e) => setTransferForm({ ...transferForm, course: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Semester" value={transferForm.semester} onChange={(e) => setTransferForm({ ...transferForm, semester: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Section" value={transferForm.section} onChange={(e) => setTransferForm({ ...transferForm, section: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <input type="date" value={transferForm.effective_date} onChange={(e) => setTransferForm({ ...transferForm, effective_date: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input required placeholder="Transfer Reason (audit log)" value={transferForm.reason} onChange={(e) => setTransferForm({ ...transferForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={() => setTransferTarget(null)}>Cancel</Button>
              <Button type="submit">Confirm Transfer</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Register Modal */}
      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Register New Student">
        <form onSubmit={handleRegister} className="space-y-3 text-xs">
          <input required placeholder="Full Name *" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input required type="email" placeholder="Institutional Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="grid grid-cols-2 gap-2">
            <input placeholder="USN / Reg No" value={form.student_id} onChange={(e) => setForm({ ...form, student_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input placeholder="Course" value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Semester" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Section" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button type="submit" loading={savingAdd}>Register</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk Import Modal */}
      <Modal open={showBulk} onClose={() => setShowBulk(false)} title="Bulk Student CSV Import" wide>
        <div className="space-y-3 text-xs">
          <div className="flex justify-between items-center">
            <span className="text-faint">Paste CSV rows or upload a CSV file matching the institutional template.</span>
            <Button type="button" variant="ghost" onClick={handleDownloadTemplate}>Download Template</Button>
          </div>
          <textarea
            rows={6}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-[6px] border border-white/10 bg-[#08080c] p-3 font-mono text-white"
          />
          {preview && (
            <div className="rounded-[6px] border border-white/10 bg-white/[0.03] p-3 space-y-2">
              <p className="font-semibold text-white">Preview: {preview.valid_count} valid, {preview.error_count} errors</p>
              {preview.errors?.slice(0, 6).map((err: any, i: number) => (
                <p key={i} className="text-red-300">Row {err.row} ({err.email || 'empty'}): {err.reason}</p>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={handleBulkPreview}>Validate &amp; Preview</Button>
            <Button onClick={handleBulkCommit} disabled={!preview || preview.valid_count === 0}>Execute Import</Button>
          </div>
        </div>
      </Modal>

      {/* Promotion Preview Modal */}
      <Modal open={Boolean(promoPreview)} onClose={closePromoPreview} title="Semester Progression Preview" wide>
        {promoPreview && (
          <div className="space-y-3 text-xs">
            <p className="text-mid">
              Eligible: <strong className="text-emerald-300">{promoPreview.eligible_count}</strong> â€¢ Ineligible: <strong className="text-amber-300">{promoPreview.ineligible_count}</strong>
            </p>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {(promoPreview.preview || []).map((p: any) => (
                <div key={p.id} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-white/[0.02] px-3 py-2">
                  <span>{p.full_name} ({p.email})</span>
                  <span className="font-mono text-accent">Sem {p.current_semester} â†’ Sem {p.target_semester}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={closePromoPreview}>Cancel</Button>
              <Button onClick={handleConfirmPromote} disabled={promoPreview.eligible_count === 0}>Confirm Promotion</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Dependency Check Archive/Delete Modal */}
      {depTarget && (
        <DependencyModal
          open={Boolean(depTarget)}
          onClose={() => setDepTarget(null)}
          resourceType="user"
          resourceId={depTarget.item.id}
          resourceLabel={`${depTarget.item.full_name} (${depTarget.item.email})`}
          mode={depTarget.mode}
          onArchive={async () => {
            await api.admin.archiveUser(depTarget.item.id);
            setNotice(`Archived ${depTarget.item.full_name}.`);
            loadStudents();
          }}
          onDelete={async () => {
            await api.admin.deleteUser(depTarget.item.id);
            setNotice(`Deleted ${depTarget.item.full_name}.`);
            loadStudents();
          }}
        />
      )}
    </DashboardLayout>
  );
}
