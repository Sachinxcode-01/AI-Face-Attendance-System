'use client';

import React from 'react';
import { Button } from '@/components/ui/Button';
import { UserFilterState } from '../types/user.types';
import { Search, RotateCcw } from 'lucide-react';

interface Props {
  filters: UserFilterState;
  departments: Array<{ name: string; code?: string }>;
  onChange: (patch: Partial<UserFilterState>) => void;
  onReset: () => void;
}

export function UserFilters({ filters, departments, onChange, onReset }: Props) {
  return (
    <div className="space-y-3 rounded-[8px] border border-white/10 bg-[#101016] p-4">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
          <input
            value={filters.q}
            onChange={(e) => onChange({ q: e.target.value })}
            placeholder="Search name, email, USN / Reg No, Roll No, or Employee ID..."
            className="w-full rounded-[6px] border border-white/10 bg-[#08080c] py-2 pl-9 pr-3 text-xs text-white placeholder:text-faint"
          />
        </div>
        <select
          value={filters.role}
          onChange={(e) => onChange({ role: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-xs text-white"
        >
          <option value="all">All Roles</option>
          <option value="student">Students</option>
          <option value="teacher">Teachers / Faculty</option>
          <option value="parent">Parents / Guardians</option>
          <option value="staff">Support Staff</option>
          <option value="hod">HODs</option>
          <option value="principal">Principals</option>
          <option value="management">Management</option>
          <option value="admin">Institutional Admins</option>
        </select>
        <select
          value={filters.account_status}
          onChange={(e) => onChange({ account_status: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-xs text-white"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="invited">Invited</option>
          <option value="pending">Pending</option>
          <option value="suspended">Suspended</option>
          <option value="inactive">Inactive</option>
          <option value="archived">Archived</option>
          <option value="revoked">Revoked</option>
        </select>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <select
          value={filters.department}
          onChange={(e) => onChange({ department: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        >
          <option value="all">All Depts</option>
          {departments.map((d) => (
            <option key={d.name} value={d.name}>{d.name}</option>
          ))}
        </select>
        <input
          value={filters.course === 'all' ? '' : filters.course}
          onChange={(e) => onChange({ course: e.target.value || 'all' })}
          placeholder="Course..."
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        />
        <input
          value={filters.section === 'all' ? '' : filters.section}
          onChange={(e) => onChange({ section: e.target.value || 'all' })}
          placeholder="Section..."
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        />
        <select
          value={filters.semester}
          onChange={(e) => onChange({ semester: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        >
          <option value="all">All Sem</option>
          {['1', '2', '3', '4', '5', '6', '7', '8'].map((s) => (
            <option key={s} value={s}>Sem {s}</option>
          ))}
        </select>
        <select
          value={filters.email_verified}
          onChange={(e) => onChange({ email_verified: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        >
          <option value="all">Email Verify</option>
          <option value="true">Verified</option>
          <option value="false">Unverified</option>
        </select>
        <select
          value={filters.invitation_status}
          onChange={(e) => onChange({ invitation_status: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        >
          <option value="all">Invite State</option>
          <option value="accepted">Accepted</option>
          <option value="pending">Pending</option>
          <option value="not_invited">Not Invited</option>
        </select>
        <input
          type="date"
          title="Registered From"
          value={filters.from}
          onChange={(e) => onChange({ from: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        />
        <input
          type="date"
          title="Registered To"
          value={filters.to}
          onChange={(e) => onChange({ to: e.target.value })}
          className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-xs text-white"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-faint">Sort:</span>
          <select
            value={filters.sort_by}
            onChange={(e) => onChange({ sort_by: e.target.value })}
            className="rounded-[6px] border border-white/10 bg-[#08080c] px-2 py-1 text-white"
          >
            <option value="created_at">Created Date</option>
            <option value="full_name">Full Name</option>
            <option value="email">Email</option>
            <option value="role">Role</option>
            <option value="last_login_at">Last Sign In</option>
          </select>
          <select
            value={filters.sort_order}
            onChange={(e) => onChange({ sort_order: e.target.value as 'asc' | 'desc' })}
            className="rounded-[6px] border border-white/10 bg-[#08080c] px-2 py-1 text-white"
          >
            <option value="desc">Desc</option>
            <option value="asc">Asc</option>
          </select>
        </div>
        <Button type="button" variant="ghost" onClick={onReset} className="text-xs">
          <RotateCcw className="h-3.5 w-3.5" /> Reset Filters
        </Button>
      </div>
    </div>
  );
}
