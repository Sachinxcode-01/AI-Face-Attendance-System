'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { DependencyModal } from '@/features/admin/shared/DependencyModal';
import { api } from '@/lib/api';
import { usersAdminApi } from '@/features/admin/users/api/users.api';
import { DirectoryUser, UserFilterState } from '@/features/admin/users/types/user.types';
import { UserFilters } from '@/features/admin/users/components/user-filters';
import { UserStatusBadge } from '@/features/admin/users/components/user-status-badge';
import { CreateUserModal, EditUserProfileModal } from '@/features/admin/users/components/user-form';
import { UserDetailsModal } from '@/features/admin/users/components/user-details';
import { UserLifecycleDialog } from '@/features/admin/users/components/user-lifecycle-dialog';
import { UserImportDialog } from '@/features/admin/users/components/user-import-dialog';
import { UserBulkActions } from '@/features/admin/users/components/bulk-actions';
import {
  UserPlus, Upload, Download, Eye, Pencil, Mail, ShieldOff, RotateCcw, Archive, Trash2, KeyRound,
} from 'lucide-react';

const DEFAULT_FILTERS: UserFilterState = {
  q: '',
  role: 'all',
  department: 'all',
  course: 'all',
  section: 'all',
  semester: 'all',
  academic_year: 'all',
  campus: 'all',
  account_status: 'all',
  email_verified: 'all',
  invitation_status: 'all',
  from: '',
  to: '',
  sort_by: 'created_at',
  sort_order: 'desc',
};

export default function AdminUserCentrePage() {
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [departments, setDepartments] = useState<Array<{ name: string; code?: string }>>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [filters, setFilters] = useState<UserFilterState>(DEFAULT_FILTERS);
  const [debouncedQ, setDebouncedQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<DirectoryUser | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<any>(null);
  const [lifecycleModal, setLifecycleModal] = useState<{ mode: 'suspend' | 'reactivate' | 'role' | 'transfer'; user: DirectoryUser } | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [depTarget, setDepTarget] = useState<{ item: DirectoryUser; mode: 'archive' | 'delete' } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(filters.q), 280);
    return () => clearTimeout(timer);
  }, [filters.q]);

  const buildQueryParams = useCallback(() => {
    const params: Record<string, string | number> = {
      page,
      limit,
      sort_by: filters.sort_by,
      sort_order: filters.sort_order,
    };
    if (debouncedQ.trim()) params.q = debouncedQ.trim();
    (['role', 'department', 'course', 'section', 'semester', 'academic_year', 'campus', 'account_status', 'email_verified', 'invitation_status'] as const).forEach((k) => {
      if (filters[k] && filters[k] !== 'all') params[k] = filters[k];
    });
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;
    return params;
  }, [page, limit, debouncedQ, filters]);

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, deptRes] = await Promise.all([
        usersAdminApi.list(buildQueryParams()),
        api.admin.departments.list().catch(() => ({ departments: [] })),
      ]);
      setUsers(res?.users || []);
      setTotal(res?.total || 0);
      setDepartments(deptRes?.departments || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load institutional directory.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams]);

  useEffect(() => {
    loadDirectory();
  }, [loadDirectory]);

  const openDetail = async (u: DirectoryUser) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    try {
      const res = await usersAdminApi.detail(u.id);
      setDetailData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load user details.');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const columns: AdminColumn<DirectoryUser>[] = [
    {
      key: 'full_name',
      header: 'User & Identity',
      sortable: true,
      sortValue: (u) => u.full_name.toLowerCase(),
      render: (u) => (
        <div className="flex items-center gap-2.5">
          {u.profilePhotoUrl ? (
            <img src={u.profilePhotoUrl} alt={u.full_name} className="h-8 w-8 rounded-full object-cover border border-white/10 shrink-0" />
          ) : (
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/5 font-mono text-[10px] font-bold text-accent">
              {String(u.full_name || 'U').slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <p className="font-medium text-white">{u.full_name}</p>
            <p className="text-[11px] text-faint font-mono">{u.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role & ID',
      sortable: true,
      sortValue: (u) => u.role,
      render: (u) => (
        <div>
          <span className="font-mono text-xs capitalize text-white">{u.role}</span>
          {u.custom_role && <span className="ml-1 text-[10px] text-accent">({u.custom_role})</span>}
          <p className="text-[11px] font-mono text-faint">{u.student_id || u.employee_id || 'No ID'}</p>
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Department & Placement',
      render: (u) => (
        <span className="text-xs text-mid">
          {u.department || 'â€”'}
          {u.semester ? ` â€¢ Sem ${u.semester}` : ''}
          {u.section ? `-${u.section}` : ''}
        </span>
      ),
    },
    {
      key: 'membership_status',
      header: 'Status & Verification',
      render: (u) => (
        <div className="flex flex-wrap items-center gap-1">
          <UserStatusBadge status={u.membership_status || u.account_status} />
          <UserStatusBadge status={u.email_verified ? 'active' : 'pending'} label={u.email_verified ? 'Verified' : u.invitation_status} />
        </div>
      ),
    },
    {
      key: 'last_login_at',
      header: 'Last Sign In',
      render: (u) => (
        <span className="text-[11px] font-mono text-faint">
          {u.last_login_at ? new Date(u.last_login_at).toLocaleDateString() : 'Never'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Controls',
      align: 'right',
      render: (u) => (
        <div className="inline-flex items-center gap-1">
          <button type="button" title="View User Details & Sessions" onClick={() => openDetail(u)} className="rounded-[6px] p-1.5 text-mid hover:bg-white/10 hover:text-white">
            <Eye className="h-3.5 w-3.5" />
          </button>
          <button type="button" title="Edit Profile" onClick={() => setEditing(u)} className="rounded-[6px] p-1.5 text-mid hover:bg-white/10 hover:text-white">
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Send / Resend Invitation"
            onClick={async () => {
              const r = await usersAdminApi.invite(u.id);
              setNotice(r.message || `Invitation issued for ${u.email}.`);
              loadDirectory();
            }}
            className="rounded-[6px] p-1.5 text-sky-400 hover:bg-sky-500/15"
          >
            <Mail className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            title="Initiate Password Recovery"
            onClick={async () => {
              const r = await usersAdminApi.recovery(u.id);
              setNotice(r.message || `Recovery dispatched for ${u.email}.`);
            }}
            className="rounded-[6px] p-1.5 text-indigo-300 hover:bg-indigo-500/15"
          >
            <KeyRound className="h-3.5 w-3.5" />
          </button>
          {u.membership_status === 'suspended' ? (
            <button type="button" title="Reactivate Access" onClick={() => setLifecycleModal({ mode: 'reactivate', user: u })} className="rounded-[6px] p-1.5 text-emerald-400 hover:bg-emerald-500/15">
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button type="button" title="Suspend Access" onClick={() => setLifecycleModal({ mode: 'suspend', user: u })} className="rounded-[6px] p-1.5 text-amber-400 hover:bg-amber-500/15">
              <ShieldOff className="h-3.5 w-3.5" />
            </button>
          )}
          {u.membership_status === 'archived' ? (
            <button
              type="button"
              title="Restore User"
              onClick={async () => {
                await usersAdminApi.restore(u.id);
                setNotice(`Restored ${u.full_name}.`);
                loadDirectory();
              }}
              className="rounded-[6px] p-1.5 text-emerald-400 hover:bg-emerald-500/15"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button type="button" title="Archive Record" onClick={() => setDepTarget({ item: u, mode: 'archive' })} className="rounded-[6px] p-1.5 text-gray-300 hover:bg-white/10">
              <Archive className="h-3.5 w-3.5" />
            </button>
          )}
          <button type="button" title="Delete (Dependency Checked)" onClick={() => setDepTarget({ item: u, mode: 'delete' })} className="rounded-[6px] p-1.5 text-red-400 hover:bg-red-500/15">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const handleExport = async (format: 'csv' | 'excel') => {
    const raw = buildQueryParams();
    const stringParams = Object.entries(raw).reduce<Record<string, string>>((acc, [k, v]) => {
      acc[k] = String(v);
      return acc;
    }, {});
    await usersAdminApi.exportUsers(stringParams, format);
    setNotice(`Exported filtered directory as ${format.toUpperCase()}.`);
  };

  return (
    <DashboardLayout>
      <div className="space-y-5">
        <PageHeader
          kicker="Enterprise Identity & Access"
          title="Centralised User Management Centre"
          subtitle="Manage all institutional users, memberships, academic placements, roles, sessions, and bulk imports safely."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => handleExport('excel')}><Download className="h-4 w-4" /> Excel Export</Button>
              <Button variant="secondary" onClick={() => setShowImport(true)}><Upload className="h-4 w-4" /> CSV / Excel Import</Button>
              <Button onClick={() => setShowCreate(true)}><UserPlus className="h-4 w-4" /> Add / Invite User</Button>
            </div>
          }
        />

        {notice && <div className="rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">{notice}</div>}
        {error && <div className="rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-200">{error}</div>}

        <UserFilters
          filters={filters}
          departments={departments}
          onChange={(patch) => { setFilters((prev) => ({ ...prev, ...patch })); setPage(1); }}
          onReset={() => { setFilters(DEFAULT_FILTERS); setPage(1); }}
        />

        <AdminTable
          columns={columns}
          rows={users}
          rowKey={(u) => u.id}
          loading={loading}
          emptyText="No institutional users matched the active filters."
          total={total}
          page={page}
          limit={limit}
          onPageChange={setPage}
          onLimitChange={(n) => { setLimit(n); setPage(1); }}
          selectable
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          onExport={() => handleExport('csv')}
          exportLabel="Export CSV"
          bulkActions={
            <UserBulkActions
              selectedIds={selectedIds}
              onClear={() => setSelectedIds([])}
              onBulkUpdate={async (payload) => {
                const r = await usersAdminApi.bulkUpdate(payload);
                setNotice(`Updated ${r.modified_count} user placement(s).`);
                setSelectedIds([]);
                loadDirectory();
              }}
              onBulkStatus={async (ids, status) => {
                const r = await usersAdminApi.bulkStatus(ids, status, 'Bulk directory status update');
                setNotice(`Updated ${r.modified_count} user(s) to ${status}.`);
                setSelectedIds([]);
                loadDirectory();
              }}
              onBulkArchive={async (ids) => {
                const r = await usersAdminApi.bulkArchive(ids, 'Bulk archive');
                setNotice(`Archived ${r.modified_count} record(s).`);
                setSelectedIds([]);
                loadDirectory();
              }}
              onBulkRestore={async (ids) => {
                const r = await usersAdminApi.bulkRestore(ids, 'Bulk restore');
                setNotice(`Restored ${r.modified_count} record(s).`);
                setSelectedIds([]);
                loadDirectory();
              }}
            />
          }
        />

        <CreateUserModal
          open={showCreate}
          onClose={() => setShowCreate(false)}
          departments={departments}
          onSubmit={async (payload) => {
            try {
              const r = await usersAdminApi.create(payload);
              setNotice(r.message || 'User created successfully.');
              loadDirectory();
            } catch (err: any) {
              setError(err?.message || 'Failed to provision user.');
              throw err;
            }
          }}
        />

        <EditUserProfileModal
          user={editing}
          onClose={() => setEditing(null)}
          onSubmit={async (id, payload) => {
            try {
              await usersAdminApi.patchProfile(id, payload);
              setNotice('User profile updated.');
              loadDirectory();
            } catch (err: any) {
              setError(err?.message || 'Failed to update profile.');
              throw err;
            }
          }}
        />

        <UserDetailsModal
          open={detailOpen}
          loading={detailLoading}
          detail={detailData}
          onClose={() => setDetailOpen(false)}
          onRecoveryRequest={async (id) => {
            const r = await usersAdminApi.recovery(id);
            setNotice(r.message || 'Password recovery dispatched.');
          }}
          onRevokeSession={async (userId, sessionId) => {
            const r = await usersAdminApi.revokeSession(userId, sessionId);
            setNotice(r.message || 'Session(s) revoked.');
            const refreshed = await usersAdminApi.detail(userId);
            setDetailData(refreshed);
          }}
          onOpenLifecycle={(mode, u) => {
            setDetailOpen(false);
            setLifecycleModal({ mode, user: u });
          }}
        />

        <UserLifecycleDialog
          mode={lifecycleModal?.mode || null}
          user={lifecycleModal?.user || null}
          onClose={() => setLifecycleModal(null)}
          onSuspend={async (id, reason) => {
            await usersAdminApi.suspend(id, reason);
            setNotice('Institutional membership suspended.');
            loadDirectory();
          }}
          onReactivate={async (id, reason, academic) => {
            await usersAdminApi.reactivate(id, reason, academic);
            setNotice('Institutional access reactivated.');
            loadDirectory();
          }}
          onAssignRole={async (id, data) => {
            await usersAdminApi.assignRole(id, data);
            setNotice('Role assignment saved and active sessions invalidated.');
            loadDirectory();
          }}
          onRevokeRole={async (id, data) => {
            await usersAdminApi.revokeRole(id, data);
            setNotice('Role revoked safely.');
            loadDirectory();
          }}
          onTransfer={async (id, data) => {
            await usersAdminApi.transfer(id, data);
            setNotice('Academic assignment transferred with historical attendance preserved.');
            loadDirectory();
          }}
        />

        <UserImportDialog
          open={showImport}
          onClose={() => setShowImport(false)}
          onDownloadTemplate={usersAdminApi.downloadTemplate}
          onPreview={(p) => usersAdminApi.importPreview(p)}
          onConfirm={async (p) => {
            const r = await usersAdminApi.importConfirm(p);
            setNotice(r.message || 'Import complete.');
            loadDirectory();
            return r;
          }}
        />

        {depTarget && (
          <DependencyModal
            open={Boolean(depTarget)}
            onClose={() => setDepTarget(null)}
            resourceType="user"
            resourceId={depTarget.item.id}
            resourceLabel={`${depTarget.item.full_name} (${depTarget.item.email})`}
            mode={depTarget.mode}
            onArchive={async () => {
              await usersAdminApi.archive(depTarget.item.id, 'Archived via dependency review');
              setNotice(`Archived ${depTarget.item.full_name}.`);
              loadDirectory();
            }}
            onDelete={async () => {
              await usersAdminApi.remove(depTarget.item.id);
              setNotice(`Deleted ${depTarget.item.full_name}.`);
              loadDirectory();
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
}
