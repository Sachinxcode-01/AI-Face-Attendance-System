'use client';

import React, { useState, useEffect } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { DirectoryUser } from '../types/user.types';

interface Props {
  mode: 'suspend' | 'reactivate' | 'role' | 'transfer' | null;
  user: DirectoryUser | null;
  onClose: () => void;
  onSuspend: (id: string, reason: string) => Promise<void>;
  onReactivate: (id: string, reason: string, academic?: Record<string, string>) => Promise<void>;
  onAssignRole: (id: string, data: Record<string, unknown>) => Promise<void>;
  onRevokeRole: (id: string, data: Record<string, unknown>) => Promise<void>;
  onTransfer: (id: string, data: Record<string, string>) => Promise<void>;
}

export function UserLifecycleDialog({
  mode, user, onClose, onSuspend, onReactivate, onAssignRole, onRevokeRole, onTransfer,
}: Props) {
  const [reason, setReason] = useState('');
  const [role, setRole] = useState('teacher');
  const [customRole, setCustomRole] = useState('');
  const [deptScope, setDeptScope] = useState('');
  const [campusScope, setCampusScope] = useState('');
  const [dept, setDept] = useState('');
  const [course, setCourse] = useState('');
  const [semester, setSemester] = useState('');
  const [section, setSection] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setReason('');
      setRole(user.role || 'student');
      setCustomRole(user.custom_role || '');
      setDeptScope(user.department_scope || '');
      setCampusScope(user.campus_scope || '');
      setDept(user.department || '');
      setCourse(user.course || '');
      setSemester(user.semester || '');
      setSection(user.section || '');
    }
  }, [user, mode]);

  if (!mode || !user) return null;

  const titles: Record<string, string> = {
    suspend: `Suspend Institutional Access â€” ${user.full_name}`,
    reactivate: `Reactivate Access â€” ${user.full_name}`,
    role: `Role & Scope Assignment â€” ${user.full_name}`,
    transfer: `Academic Transfer â€” ${user.full_name}`,
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (mode === 'suspend') {
        await onSuspend(user.id, reason || 'Suspended by institution administrator');
      } else if (mode === 'reactivate') {
        await onReactivate(user.id, reason || 'Reactivated by administrator', dept || section || semester ? { department: dept, section, semester } : undefined);
      } else if (mode === 'role') {
        await onAssignRole(user.id, { role, custom_role: customRole || null, department_scope: deptScope || null, campus_scope: campusScope || null });
      } else if (mode === 'transfer') {
        await onTransfer(user.id, { department: dept, course, semester, section, reason: reason || 'Section/department transfer' });
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(mode && user)} onClose={onClose} title={titles[mode]}>
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        {mode === 'suspend' && (
          <>
            <p className="rounded-[6px] border border-amber-500/25 bg-amber-500/10 p-3 text-amber-200">
              Suspending <strong className="text-white">{user.email}</strong> revokes active sessions and blocks access to your institution while preserving all historical attendance, leaves, and memberships in unrelated colleges.
            </p>
            <input required placeholder="Reason for suspension (audit log)" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </>
        )}

        {mode === 'reactivate' && (
          <>
            <p className="text-mid">Verify current academic assignment before restoring access for <strong className="text-white">{user.email}</strong>:</p>
            <div className="grid grid-cols-3 gap-2">
              <input placeholder="Department" value={dept} onChange={(e) => setDept(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Semester" value={semester} onChange={(e) => setSemester(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Section" value={section} onChange={(e) => setSection(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <input placeholder="Reactivation note" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </>
        )}

        {mode === 'role' && (
          <>
            <p className="text-faint">Platform-level privileges and self-escalation remain enforced server-side. Active sessions in this institution will be invalidated upon role change.</p>
            <select value={role} onChange={(e) => setRole(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="student">Student</option>
              <option value="teacher">Teacher / Faculty</option>
              <option value="parent">Parent / Guardian</option>
              <option value="staff">Support Staff</option>
              <option value="hod">HOD</option>
              <option value="principal">Principal</option>
              <option value="management">Management</option>
            </select>
            <input placeholder="Custom Institutional Role (optional)" value={customRole} onChange={(e) => setCustomRole(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Department Scope" value={deptScope} onChange={(e) => setDeptScope(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Campus Scope" value={campusScope} onChange={(e) => setCampusScope(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
          </>
        )}

        {mode === 'transfer' && (
          <>
            <p className="text-faint">Preserves historical attendance records under prior semester/section assignments.</p>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Department" value={dept} onChange={(e) => setDept(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Course" value={course} onChange={(e) => setCourse(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Semester" value={semester} onChange={(e) => setSemester(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Section" value={section} onChange={(e) => setSection(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <input required placeholder="Transfer reason (audit log)" value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {mode === 'role' && (
            <Button type="button" variant="danger" onClick={async () => { setSaving(true); try { await onRevokeRole(user.id, { role: user.role, custom_role: user.custom_role }); onClose(); } finally { setSaving(false); } }}>
              Revoke Elevated Role
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={mode === 'suspend' ? 'danger' : 'primary'} loading={saving}>Confirm</Button>
        </div>
      </form>
    </Modal>
  );
}
