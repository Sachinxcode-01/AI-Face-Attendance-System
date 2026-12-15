'use client';

import React, { useState, useEffect } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { DirectoryUser } from '../types/user.types';

interface CreateProps {
  open: boolean;
  onClose: () => void;
  departments: Array<{ name: string }>;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}

export function CreateUserModal({ open, onClose, departments, onSubmit }: CreateProps) {
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    role: 'student',
    student_id: '',
    employee_id: '',
    department: '',
    course: '',
    semester: '1',
    section: 'A',
    academic_year: '2026-2027',
    campus: 'Main Campus',
    designation: '',
    phone: '',
    send_invite: true,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      await onSubmit(form);
      setForm({
        full_name: '', email: '', role: 'student', student_id: '', employee_id: '',
        department: '', course: '', semester: '1', section: 'A', academic_year: '2026-2027',
        campus: 'Main Campus', designation: '', phone: '', send_invite: true,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Provision / Invite Institutional User" wide>
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-faint">Full Name *</label>
            <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div>
            <label className="mb-1 block text-faint">Institutional Email *</label>
            <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-faint">Role *</label>
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="student">Student</option>
              <option value="teacher">Teacher / Faculty</option>
              <option value="parent">Parent / Guardian</option>
              <option value="staff">Support Staff</option>
              <option value="hod">HOD / Coordinator</option>
              <option value="principal">Principal</option>
              <option value="management">Management</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-faint">Student ID / USN</label>
            <input value={form.student_id} onChange={(e) => setForm({ ...form, student_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div>
            <label className="mb-1 block text-faint">Employee ID</label>
            <input value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <input list="dept-opts" placeholder="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <datalist id="dept-opts">{departments.map((d) => <option key={d.name} value={d.name} />)}</datalist>
          <input placeholder="Course" value={form.course} onChange={(e) => setForm({ ...form, course: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Semester" value={form.semester} onChange={(e) => setForm({ ...form, semester: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Section" value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input placeholder="Academic Year" value={form.academic_year} onChange={(e) => setForm({ ...form, academic_year: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Campus" value={form.campus} onChange={(e) => setForm({ ...form, campus: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
        </div>
        <label className="flex items-center gap-2 rounded-[6px] border border-white/10 bg-white/[0.03] px-3 py-2 text-mid">
          <input type="checkbox" checked={form.send_invite} onChange={(e) => setForm({ ...form, send_invite: e.target.checked })} />
          <span>Send secure onboarding invitation link instead of provisioning a static password (Recommended)</span>
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>{form.send_invite ? 'Create & Send Invitation' : 'Create User'}</Button>
        </div>
      </form>
    </Modal>
  );
}

interface EditProps {
  user: DirectoryUser | null;
  onClose: () => void;
  onSubmit: (id: string, payload: Record<string, unknown>) => Promise<void>;
}

export function EditUserProfileModal({ user, onClose, onSubmit }: EditProps) {
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [form, setForm] = useState({
    full_name: '', phone: '', department: '', course: '', semester: '', section: '',
    academic_year: '', campus: '', student_id: '', roll_number: '', employee_id: '', designation: '', version: 1,
  });

  useEffect(() => {
    if (user) {
      setForm({
        full_name: user.full_name || '',
        phone: user.phone || '',
        department: user.department || '',
        course: user.course || '',
        semester: user.semester || '',
        section: user.section || '',
        academic_year: user.academic_year || '',
        campus: user.campus || 'Main Campus',
        student_id: user.student_id || '',
        roll_number: user.roll_number || '',
        employee_id: user.employee_id || '',
        designation: user.designation || '',
        version: user.version || 1,
      });
      setDirty(false);
    }
  }, [user]);

  const handleClose = () => {
    if (dirty && !window.confirm('Discard unsaved profile edits?')) return;
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving) return;
    setSaving(true);
    try {
      const { version, ...rest } = form;
      await onSubmit(user.id, { ...rest, if_version: version });
      setDirty(false);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(user)} onClose={handleClose} title={`Edit Profile: ${user?.full_name || ''}`} wide>
      {user && (
        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <p className="rounded-[6px] border border-white/10 bg-white/[0.02] px-3 py-2 text-faint">
            Role changes, suspension, email changes, and password recovery use dedicated protected workflows. Version lock: <span className="font-mono text-white">v{form.version}</span>
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input required placeholder="Full Name *" value={form.full_name} onChange={(e) => { setForm({ ...form, full_name: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Phone" value={form.phone} onChange={(e) => { setForm({ ...form, phone: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input placeholder="Student / Reg ID" value={form.student_id} onChange={(e) => { setForm({ ...form, student_id: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Roll No" value={form.roll_number} onChange={(e) => { setForm({ ...form, roll_number: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Employee ID" value={form.employee_id} onChange={(e) => { setForm({ ...form, employee_id: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input placeholder="Department" value={form.department} onChange={(e) => { setForm({ ...form, department: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Course" value={form.course} onChange={(e) => { setForm({ ...form, course: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Semester" value={form.semester} onChange={(e) => { setForm({ ...form, semester: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Section" value={form.section} onChange={(e) => { setForm({ ...form, section: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input placeholder="Academic Year" value={form.academic_year} onChange={(e) => { setForm({ ...form, academic_year: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Campus" value={form.campus} onChange={(e) => { setForm({ ...form, campus: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Designation" value={form.designation} onChange={(e) => { setForm({ ...form, designation: e.target.value }); setDirty(true); }} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={handleClose}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Profile</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
