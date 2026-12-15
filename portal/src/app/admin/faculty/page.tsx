'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { DependencyModal } from '@/features/admin/shared/DependencyModal';
import { FacultyConsole, FacultyTab } from '@/features/admin/faculty/components/faculty-console';
import { api } from '@/lib/api';
import { UserPlus, Link2, Unlink, Pencil, BookOpen, Mail, Archive, RotateCcw, Trash2, ShieldCheck } from 'lucide-react';

export default function AdminFacultyParentsPage() {
  const [tab, setTab] = useState<FacultyTab>('faculty');
  const [historyFacultyId, setHistoryFacultyId] = useState<string | null>(null);
  const [faculty, setFaculty] = useState<any[]>([]);
  const [facTotal, setFacTotal] = useState(0);
  const [facPage, setFacPage] = useState(1);
  const [facSearch, setFacSearch] = useState('');
  const [facStatus, setFacStatus] = useState('all');

  const [parents, setParents] = useState<any[]>([]);
  const [relationships, setRelationships] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [sections, setSections] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showAddFaculty, setShowAddFaculty] = useState(false);
  const [facForm, setFacForm] = useState({ full_name: '', email: '', department: '', designation: 'Assistant Professor', employee_id: '' });
  const [editingFac, setEditingFac] = useState<any | null>(null);
  const [editFacForm, setEditFacForm] = useState({ full_name: '', department: '', designation: '', employee_id: '', version: 1 });

  const [assignTarget, setAssignTarget] = useState<any | null>(null);
  const [assignDept, setAssignDept] = useState('');
  const [assignSubjects, setAssignSubjects] = useState<string[]>([]);
  const [assignSectionsText, setAssignSectionsText] = useState('');
  const [workload, setWorkload] = useState<any>(null);
  const loadReqIdRef = useRef(0);
  const workloadReqIdRef = useRef(0);

  const parseSections = (raw: string) =>
    Array.from(new Set(raw.split(',').map((s) => s.trim()).filter(Boolean)));

  const [depTarget, setDepTarget] = useState<{ item: any; mode: 'archive' | 'delete' } | null>(null);

  const [linkParentEmail, setLinkParentEmail] = useState('');
  const [linkStudentEmail, setLinkStudentEmail] = useState('');
  const [linkRelType, setLinkRelType] = useState('legal_guardian');
  const [inviteStudentEmail, setInviteStudentEmail] = useState('');
  const [inviteParentEmail, setInviteParentEmail] = useState('');
  const [generatedCode, setGeneratedCode] = useState('');
  const [permRel, setPermRel] = useState<any | null>(null);
  const [permFlags, setPermFlags] = useState<Record<string, boolean>>({});

  const loadData = useCallback(async () => {
    const reqId = ++loadReqIdRef.current;
    setLoading(true);
    setError('');
    try {
      const facParams: Record<string, string | number> = { role: 'teacher', page: facPage, limit: 25 };
      if (facSearch.trim()) facParams.q = facSearch.trim();
      if (facStatus !== 'all') facParams.account_status = facStatus;
      const [facRes, parRes, relRes, subRes, secRes] = await Promise.all([
        api.admin.users(facParams),
        api.admin.parents.list(),
        api.admin.parents.relationships().catch(() => ({ relationships: [] })),
        api.admin.subjects.list({ status: 'active' }).catch(() => ({ subjects: [] })),
        api.admin.sections.list().catch(() => ({ sections: [] })),
      ]);
      if (loadReqIdRef.current !== reqId) return;
      setFaculty(facRes?.users || []);
      setFacTotal(facRes?.total || 0);
      setParents(parRes?.parents || []);
      setRelationships(relRes?.relationships || []);
      setSubjects(subRes?.subjects || []);
      setSections(secRes?.sections || []);
    } catch (err: any) {
      if (loadReqIdRef.current !== reqId) return;
      setError(err?.message || 'Failed to load faculty and parents.');
    } finally {
      if (loadReqIdRef.current === reqId) {
        setLoading(false);
      }
    }
  }, [facPage, facSearch, facStatus]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleAddFaculty = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.admin.createUser({ ...facForm, role: 'teacher' });
      setNotice(`Registered faculty ${facForm.full_name}.`);
      setShowAddFaculty(false);
      setFacForm({ full_name: '', email: '', department: '', designation: 'Assistant Professor', employee_id: '' });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to register faculty.');
    }
  };

  const handleSaveFacEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFac) return;
    setError('');
    try {
      const { version, ...rest } = editFacForm;
      await api.admin.updateUser(editingFac.id, { ...rest, if_version: version });
      setNotice(`Updated faculty ${editFacForm.full_name}.`);
      setEditingFac(null);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update faculty.');
    }
  };

  const closeAssignModal = () => {
    workloadReqIdRef.current += 1;
    setAssignTarget(null);
    setWorkload(null);
  };

  const openAssignModal = async (f: any) => {
    const reqId = ++workloadReqIdRef.current;
    setAssignTarget(f);
    setAssignDept(f.department || '');
    setAssignSubjects(f.assigned_subjects || []);
    setAssignSectionsText((f.assigned_sections || []).join(', '));
    setWorkload(null);
    try {
      const wl = await api.admin.teacherWorkload(f.id);
      if (workloadReqIdRef.current !== reqId) return;
      setWorkload(wl);
    } catch { /* optional */ }
  };

  const handleSaveAssignments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignTarget) return;
    setError('');
    const parsedSections = parseSections(assignSectionsText);
    try {
      await api.admin.assignTeacher(assignTarget.id, {
        department: assignDept,
        assigned_subjects: assignSubjects,
        assigned_sections: parsedSections,
      });
      setNotice(`Updated teaching assignments for ${assignTarget.full_name}.`);
      closeAssignModal();
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign subjects/sections.');
    }
  };

  const handleLinkParent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.admin.parents.link(linkParentEmail, linkStudentEmail, linkRelType);
      setNotice(`Linked ${linkParentEmail} to ${linkStudentEmail}.`);
      setLinkParentEmail('');
      setLinkStudentEmail('');
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to link parent.');
    }
  };

  const handleInviteParent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.admin.parents.invite({
        student_email: inviteStudentEmail,
        parent_email: inviteParentEmail || undefined,
        relationship_type: linkRelType,
      });
      setGeneratedCode(res.invitation?.code || '');
      setNotice(`Guardian invitation code created for ${inviteStudentEmail}.`);
      setInviteStudentEmail('');
      setInviteParentEmail('');
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to create guardian invitation.');
    }
  };

  const handleUnlink = async (pEmail: string, sEmail: string) => {
    try {
      await api.admin.parents.unlink(pEmail, sEmail);
      setNotice(`Revoked link between ${pEmail} and ${sEmail}.`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke link.');
    }
  };

  const handleRelAction = async (id: string, action: string) => {
    setError('');
    try {
      await api.admin.parents.updateRelationship(id, { action });
      setNotice(`Guardian relationship ${action} completed.`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update guardian relationship.');
    }
  };

  const handleSavePermissions = async () => {
    if (!permRel) return;
    try {
      await api.admin.parents.updateRelationship(permRel.id, { action: 'update_permissions', permissions: permFlags });
      setNotice(`Updated guardian permissions for ${permRel.parent_email}.`);
      setPermRel(null);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to update permissions.');
    }
  };

  const facColumns: AdminColumn<any>[] = [
    {
      key: 'name',
      header: 'Faculty',
      sortable: true,
      sortValue: (f) => f.full_name || '',
      render: (f) => (
        <div>
          <p className="font-semibold text-white">{f.full_name}</p>
          <p className="text-[11px] text-faint">{f.email}</p>
        </div>
      ),
    },
    {
      key: 'dept',
      header: 'Department',
      sortable: true,
      sortValue: (f) => f.department || '',
      render: (f) => <span>{f.department || 'â€”'}</span>,
    },
    {
      key: 'assignments',
      header: 'Subjects / Sections',
      render: (f) => (
        <span className="text-[11px] text-mid">
          {(f.assigned_subjects || []).length} subj â€¢ {(f.assigned_sections || []).length} sec
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (f) => (
        <Badge tone={f.account_status === 'active' ? 'success' : f.account_status === 'suspended' ? 'danger' : 'neutral'}>
          {f.account_status || 'active'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (f) => (
        <div className="inline-flex flex-wrap justify-end gap-1">
          <button onClick={() => setHistoryFacultyId(f.id)} className="rounded bg-white/5 px-2 py-1 text-gray-200 hover:bg-white/10" title="360 Workload & Assignment History">
            <ShieldCheck className="h-3.5 w-3.5 inline" />
          </button>
          <button onClick={() => openAssignModal(f)} className="rounded bg-white/5 px-2 py-1 text-indigo-300 hover:bg-white/10" title="Assign Subjects & Workload">
            <BookOpen className="h-3.5 w-3.5 inline" />
          </button>
          <button
            onClick={() => {
              setEditingFac(f);
              setEditFacForm({
                full_name: f.full_name || '',
                department: f.department || '',
                designation: f.designation || '',
                employee_id: f.employee_id || '',
                version: f.version || 1,
              });
            }}
            className="rounded bg-white/5 px-2 py-1 text-accent hover:bg-white/10"
            title="Edit Faculty"
          >
            <Pencil className="h-3.5 w-3.5 inline" />
          </button>
          <button
            onClick={async () => {
              setError('');
              try {
                const res = await api.admin.inviteUser(f.id);
                setNotice(res.message || `Invitation sent to ${f.email}`);
                loadData();
              } catch (err: any) {
                setError(err?.message || 'Failed to send invitation.');
              }
            }}
            className="rounded bg-white/5 px-2 py-1 text-emerald-300 hover:bg-white/10"
            title="Invite Faculty"
          >
            <Mail className="h-3.5 w-3.5 inline" />
          </button>
          <button
            onClick={async () => {
              try {
                await api.admin.updateUserStatus(f.id, f.account_status === 'suspended' ? 'active' : 'suspended');
                loadData();
              } catch (err: any) { setError(err?.message || 'Status update failed.'); }
            }}
            className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10"
          >
            {f.account_status === 'suspended' ? 'Activate' : 'Suspend'}
          </button>
          {f.account_status === 'archived' ? (
            <button
              onClick={async () => {
                setError('');
                try {
                  await api.admin.restoreUser(f.id);
                  setNotice(`Restored ${f.full_name}.`);
                  loadData();
                } catch (err: any) {
                  setError(err?.message || 'Failed to restore faculty member.');
                }
              }}
              className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300"
              title="Restore"
            >
              <RotateCcw className="h-3.5 w-3.5 inline" />
            </button>
          ) : (
            <button onClick={() => setDepTarget({ item: f, mode: 'archive' })} className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10" title="Archive">
              <Archive className="h-3.5 w-3.5 inline" />
            </button>
          )}
          <button onClick={() => setDepTarget({ item: f, mode: 'delete' })} className="rounded bg-red-500/10 px-2 py-1 text-red-300 hover:bg-red-500/20" title="Delete">
            <Trash2 className="h-3.5 w-3.5 inline" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Institutional Directory"
        title="Faculty & Parent Administration"
        subtitle="Manage teaching staff, workload assignments, invitations, and verified guardian-student relationships."
        actions={
          <Button onClick={() => setShowAddFaculty(true)}>
            <UserPlus className="h-4 w-4" /> Register Faculty
          </Button>
        }
      />

      {error && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}
      {generatedCode && (
        <div className="mb-4 rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 font-mono text-xs text-amber-200">
          One-time Guardian Invitation Code: <strong>{generatedCode}</strong>
        </div>
      )}

      <FacultyConsole
        activeTab={tab}
        onTabChange={setTab}
        facCount={facTotal}
        parCount={parents.length}
        onNotice={(m) => { setNotice(m); setError(''); }}
        onError={(m) => setError(m)}
        inspectedFacultyId={historyFacultyId}
        onInspectFaculty={setHistoryFacultyId}
      >
        {tab === 'faculty' ? (
          <AdminTable
            columns={facColumns}
            rows={faculty}
            rowKey={(f) => f.id}
            loading={loading}
            search={facSearch}
            onSearch={setFacSearch}
            searchPlaceholder="Search faculty by name or email..."
            filters={[
              {
                key: 'status',
                label: 'Status',
                value: facStatus,
                onChange: setFacStatus,
                options: [
                  { label: 'All Statuses', value: 'all' },
                  { label: 'Active', value: 'active' },
                  { label: 'Suspended', value: 'suspended' },
                  { label: 'Archived', value: 'archived' },
                ],
              },
            ]}
            total={facTotal}
            page={facPage}
            limit={25}
            onPageChange={setFacPage}
          />
        ) : (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card>
                <h3 className="font-display text-sm font-bold text-white mb-3">Link Verified Guardian to Student</h3>
                <form onSubmit={handleLinkParent} className="space-y-2.5 text-xs">
                  <input required type="email" placeholder="Parent Email" value={linkParentEmail} onChange={(e) => setLinkParentEmail(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                  <input required type="email" placeholder="Student Email" value={linkStudentEmail} onChange={(e) => setLinkStudentEmail(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                  <select value={linkRelType} onChange={(e) => setLinkRelType(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                    <option value="legal_guardian">Legal Guardian</option>
                    <option value="father">Father</option>
                    <option value="mother">Mother</option>
                    <option value="authorized_guardian">Authorized Guardian</option>
                  </select>
                  <Button type="submit"><Link2 className="h-4 w-4" /> Link Verified Account</Button>
                </form>
              </Card>

              <Card>
                <h3 className="font-display text-sm font-bold text-white mb-3">Issue Single-Use Guardian Invitation</h3>
                <form onSubmit={handleInviteParent} className="space-y-2.5 text-xs">
                  <input required type="email" placeholder="Student Email" value={inviteStudentEmail} onChange={(e) => setInviteStudentEmail(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                  <input type="email" placeholder="Intended Parent Email (optional)" value={inviteParentEmail} onChange={(e) => setInviteParentEmail(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                  <Button type="submit" variant="secondary"><Mail className="h-4 w-4" /> Generate Invitation Code</Button>
                </form>
              </Card>
            </div>

            <Card>
              <h3 className="font-display text-sm font-bold text-white mb-3">Guardian Relationships &amp; Verification Queue ({relationships.length})</h3>
              <div className="space-y-2.5 text-xs">
                {relationships.length === 0 ? (
                  <p className="text-faint">No explicit guardian relationship records yet.</p>
                ) : relationships.map((r) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <div>
                      <p className="font-semibold text-white">{r.parent_email} â†’ {r.student_email}</p>
                      <p className="text-[11px] text-faint uppercase font-mono">{r.relationship_type} â€¢ {r.verification_method}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={r.status === 'active' ? 'success' : r.status === 'pending_approval' ? 'warning' : 'danger'}>{r.status}</Badge>
                      {r.status !== 'active' && (
                        <button onClick={() => handleRelAction(r.id, r.status === 'suspended' ? 'restore' : 'approve')} className="rounded bg-emerald-500/15 px-2 py-1 text-emerald-300">
                          {r.status === 'suspended' ? 'Restore' : 'Approve'}
                        </button>
                      )}
                      {r.status === 'active' && (
                        <>
                          <button onClick={() => { setPermRel(r); setPermFlags(r.permissions || {}); }} className="rounded bg-white/5 px-2 py-1 text-accent" title="Permissions">
                            <ShieldCheck className="h-3.5 w-3.5 inline" />
                          </button>
                          <button onClick={() => handleRelAction(r.id, 'suspend')} className="rounded bg-amber-500/15 px-2 py-1 text-amber-300">Suspend</button>
                        </>
                      )}
                      {r.status !== 'revoked' && (
                        <button onClick={() => handleRelAction(r.id, 'revoke')} className="rounded bg-red-500/15 px-2 py-1 text-red-300">Revoke</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <h3 className="font-display text-sm font-bold text-white mb-3">Registered Guardian Accounts ({parents.length})</h3>
              <div className="space-y-3 text-xs">
                {parents.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                    <div>
                      <p className="font-semibold text-white">{p.full_name} <span className="text-faint font-normal">({p.email})</span></p>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {(p.children || []).map((c: string) => (
                          <span key={c} className="inline-flex items-center gap-1 rounded-[6px] bg-white/5 px-2.5 py-0.5 text-[11px] text-accent">
                            {c}
                            <button onClick={() => handleUnlink(p.email, c)} title="Revoke link" className="text-red-400 hover:text-red-300">
                              <Unlink className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                    <Badge tone={p.account_status === 'active' ? 'success' : 'danger'}>{p.account_status || 'active'}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </FacultyConsole>

      {/* Register Faculty Modal */}
      <Modal open={showAddFaculty} onClose={() => setShowAddFaculty(false)} title="Register Faculty Member">
        <form onSubmit={handleAddFaculty} className="space-y-3 text-xs">
          <input required placeholder="Full Name" value={facForm.full_name} onChange={(e) => setFacForm({ ...facForm, full_name: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input required type="email" placeholder="Institutional Email" value={facForm.email} onChange={(e) => setFacForm({ ...facForm, email: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Department" value={facForm.department} onChange={(e) => setFacForm({ ...facForm, department: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Designation" value={facForm.designation} onChange={(e) => setFacForm({ ...facForm, designation: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Employee ID" value={facForm.employee_id} onChange={(e) => setFacForm({ ...facForm, employee_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setShowAddFaculty(false)}>Cancel</Button>
            <Button type="submit">Register</Button>
          </div>
        </form>
      </Modal>

      {/* Edit Faculty Modal */}
      <Modal open={Boolean(editingFac)} onClose={() => setEditingFac(null)} title="Edit Faculty Member">
        <form onSubmit={handleSaveFacEdit} className="space-y-3 text-xs">
          <input required placeholder="Full Name" value={editFacForm.full_name} onChange={(e) => setEditFacForm({ ...editFacForm, full_name: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Department" value={editFacForm.department} onChange={(e) => setEditFacForm({ ...editFacForm, department: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Designation" value={editFacForm.designation} onChange={(e) => setEditFacForm({ ...editFacForm, designation: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Employee ID" value={editFacForm.employee_id} onChange={(e) => setEditFacForm({ ...editFacForm, employee_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEditingFac(null)}>Cancel</Button>
            <Button type="submit">Save Changes</Button>
          </div>
        </form>
      </Modal>

      {/* Assign Subjects & Workload Modal */}
      <Modal open={Boolean(assignTarget)} onClose={closeAssignModal} title="Faculty Assignments & Workload" wide>
        {assignTarget && (
          <form onSubmit={handleSaveAssignments} className="space-y-4 text-xs">
            {workload && (
              <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3 flex flex-wrap gap-4">
                <span>Weekly Slots: <strong className="text-white">{workload.weekly_slots}</strong></span>
                <span>Sessions Conducted: <strong className="text-accent">{workload.total_sessions_conducted}</strong></span>
                <span>Live Sessions: <strong className="text-emerald-300">{workload.active_sessions}</strong></span>
              </div>
            )}
            <input placeholder="Department" value={assignDept} onChange={(e) => setAssignDept(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div>
              <p className="font-semibold text-gray-300 mb-1.5">Assigned Subjects</p>
              <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto">
                {subjects.map((sub) => {
                  const checked = assignSubjects.includes(sub.name);
                  return (
                    <label key={sub.id} className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/10 bg-white/[0.02] px-2.5 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setAssignSubjects((prev) => e.target.checked ? [...prev, sub.name] : prev.filter((x) => x !== sub.name))}
                      />
                      <span>{sub.code} â€” {sub.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <p className="font-semibold text-gray-300 mb-1.5">Assigned Sections (comma-separated or pick)</p>
              <input
                value={assignSectionsText}
                onChange={(e) => setAssignSectionsText(e.target.value)}
                onBlur={() => setAssignSectionsText(parseSections(assignSectionsText).join(', '))}
                placeholder="e.g. A, B"
                className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
              />
              {sections.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {sections.slice(0, 12).map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => {
                        const current = parseSections(assignSectionsText);
                        if (!current.includes(sec.name)) {
                          setAssignSectionsText([...current, sec.name].join(', '));
                        }
                      }}
                      className="rounded bg-white/5 px-2 py-0.5 text-[11px] text-mid hover:text-white"
                    >
                      + {sec.name} (Sem {sec.semester})
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={closeAssignModal}>Cancel</Button>
              <Button type="submit">Save Assignments</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Guardian Permissions Modal */}
      <Modal open={Boolean(permRel)} onClose={() => setPermRel(null)} title="Guardian Relationship Permissions">
        {permRel && (
          <div className="space-y-3 text-xs">
            <p className="text-faint">{permRel.parent_email} â†’ <strong className="text-white">{permRel.student_email}</strong></p>
            {['view_attendance', 'view_timetable', 'view_leaves', 'submit_leave', 'submit_dispute', 'download_reports', 'use_nexa'].map((k) => (
              <label key={k} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-white/[0.02] px-3 py-2 cursor-pointer">
                <span className="capitalize text-white">{k.replace(/_/g, ' ')}</span>
                <input
                  type="checkbox"
                  checked={permFlags[k] !== false}
                  onChange={(e) => setPermFlags((p) => ({ ...p, [k]: e.target.checked }))}
                />
              </label>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setPermRel(null)}>Cancel</Button>
              <Button onClick={handleSavePermissions}>Save Permissions</Button>
            </div>
          </div>
        )}
      </Modal>

      {depTarget && (
        <DependencyModal
          open={Boolean(depTarget)}
          onClose={() => setDepTarget(null)}
          resourceType="user"
          resourceId={depTarget.item.id}
          resourceLabel={`${depTarget.item.full_name} (${depTarget.item.email})`}
          mode={depTarget.mode}
          onArchive={async () => { await api.admin.archiveUser(depTarget.item.id); loadData(); }}
          onDelete={async () => { await api.admin.deleteUser(depTarget.item.id); loadData(); }}
        />
      )}
    </DashboardLayout>
  );
}
