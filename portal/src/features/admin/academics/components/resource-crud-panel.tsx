'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge, statusTone } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { AdminTable, AdminColumn } from '@/features/admin/shared/AdminTable';
import { DependencyModal } from '@/features/admin/shared/DependencyModal';
import { academicsV1Api } from '../api/academics.api';
import { HierarchyOptionsData } from '../types/academic.types';
import { ResourcePanelSpec } from '../resource-configs';
import {
  Plus, Pencil, Archive, RotateCcw, Trash2, Upload, Download, CheckCircle2, Copy, Lock, Wrench,
} from 'lucide-react';

interface Props {
  spec: ResourcePanelSpec;
  hierarchyOpts: HierarchyOptionsData;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onMutated?: () => void;
}

export function AcademicResourcePanel({ spec, hierarchyOpts, onNotice, onError, onMutated }: Props) {
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);

  const [depTarget, setDepTarget] = useState<{ item: any; mode: 'archive' | 'delete' } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [importPreview, setImportPreview] = useState<any>(null);

  const loadRows = useCallback(async () => {
    setLoading(true);
    try {
      const res = await academicsV1Api.list(spec.resource, { page, limit: 50, q: search, status: statusFilter });
      setRows(res?.records || []);
      setTotal(res?.total || 0);
    } catch (err: any) {
      onError(err?.message || `Failed to load ${spec.title}.`);
    } finally {
      setLoading(false);
    }
  }, [spec.resource, spec.title, page, search, statusFilter, onError]);

  useEffect(() => {
    loadRows();
  }, [loadRows]);

  const runAction = async (id: string, action: string, label: string, body: Record<string, unknown> = {}) => {
    try {
      await academicsV1Api.action(spec.resource, id, action, body);
      onNotice(`${label} completed.`);
      loadRows();
      onMutated?.();
    } catch (err: any) {
      onError(err?.message || `Action ${action} failed.`);
    }
  };

  const openCreate = () => {
    setEditing(null);
    setFormData({});
    setFormOpen(true);
  };

  const openEdit = (row: any) => {
    setEditing(row);
    const initial: Record<string, any> = {};
    for (const f of spec.fields) {
      const raw = row[f.key];
      if (raw && typeof raw === 'object' && raw._id) initial[f.key] = raw._id;
      else if (f.type === 'date' && raw) initial[f.key] = String(raw).slice(0, 10);
      else initial[f.key] = raw ?? '';
    }
    initial.if_version = row.version || 1;
    setFormData(initial);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const cleanPayload: Record<string, unknown> = {};
      for (const f of spec.fields) {
        const val = formData[f.key];
        if (val !== undefined && val !== '') {
          cleanPayload[f.key] = f.type === 'number' ? Number(val) : val;
        }
      }
      if (editing) {
        cleanPayload.if_version = formData.if_version;
        await academicsV1Api.update(spec.resource, editing.id, cleanPayload);
        onNotice(`Updated ${spec.title} record.`);
      } else {
        await academicsV1Api.create(spec.resource, cleanPayload);
        onNotice(`Created ${spec.title} record.`);
      }
      setFormOpen(false);
      loadRows();
      onMutated?.();
    } catch (err: any) {
      onError(err?.message || 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const columns: AdminColumn<any>[] = [
    {
      key: 'name',
      header: 'Name / Title',
      render: (r) => (
        <div>
          <p className="font-semibold text-white">{r.name || r.title || r.subject_id?.name || 'â€”'}</p>
          <p className="font-mono text-[11px] text-faint">
            {r.code || r.room_number || r.version_label || r.subject_id?.code || r.academic_year || ''}
          </p>
        </div>
      ),
    },
    {
      key: 'context',
      header: 'Relationship / Scope',
      render: (r) => (
        <span className="text-xs text-mid">
          {r.department_id?.code || r.programme_id?.code || r.course_id?.code || r.campus_id?.name || r.teacher_email || r.category || 'â€”'}
          {r.semester ? ` â€¢ Sem ${r.semester}` : ''}
          {r.capacity ? ` â€¢ Cap ${r.capacity}` : ''}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => {
        const st = r.status || r.availability || 'active';
        return <Badge tone={statusTone(st === 'available' ? 'active' : st === 'under_maintenance' ? 'warning' : st)}>{st}</Badge>;
      },
    },
    {
      key: 'actions',
      header: 'Controls',
      align: 'right',
      render: (r) => {
        const st = r.status || r.availability || 'active';
        const itemLabel = r.name || r.title || r.code || r.subject_id?.name || 'record';
        return (
          <div className="inline-flex items-center gap-1">
            {!(spec.resource === 'curricula' && st === 'published') && (
              <button type="button" title="Edit" aria-label={`Edit ${itemLabel}`} onClick={() => openEdit(r)} className="rounded p-1 text-accent hover:bg-white/10">
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}
            {spec.canPublish && st === 'draft' && (
              <button type="button" title="Publish" aria-label={`Publish ${itemLabel}`} onClick={() => runAction(r.id, 'publish', 'Publish')} className="rounded p-1 text-emerald-400 hover:bg-emerald-500/15">
                <CheckCircle2 className="h-3.5 w-3.5" />
              </button>
            )}
            {spec.canDuplicate && (
              <button type="button" title="Duplicate as New Draft" aria-label={`Duplicate ${itemLabel} as new draft`} onClick={() => runAction(r.id, 'duplicate', 'Duplicate Draft')} className="rounded p-1 text-sky-400 hover:bg-sky-500/15">
                <Copy className="h-3.5 w-3.5" />
              </button>
            )}
            {spec.canClose && st === 'active' && (
              <button type="button" title="Close" aria-label={`Close ${itemLabel}`} onClick={() => runAction(r.id, 'close', 'Close')} className="rounded p-1 text-amber-300 hover:bg-amber-500/15">
                <Lock className="h-3.5 w-3.5" />
              </button>
            )}
            {spec.canMaintenance && st === 'available' && (
              <button type="button" title="Mark Under Maintenance" aria-label={`Mark ${itemLabel} under maintenance`} onClick={() => runAction(r.id, 'maintenance', 'Maintenance Mode')} className="rounded p-1 text-amber-300 hover:bg-amber-500/15">
                <Wrench className="h-3.5 w-3.5" />
              </button>
            )}
            {(st === 'archived' || st === 'inactive' || st === 'under_maintenance') ? (
              <button type="button" title="Restore / Activate" aria-label={`Restore ${itemLabel}`} onClick={() => runAction(r.id, st === 'under_maintenance' ? 'available' : 'restore', 'Restore')} className="rounded p-1 text-emerald-400 hover:bg-emerald-500/15">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button type="button" title="Archive" aria-label={`Archive ${itemLabel}`} onClick={() => setDepTarget({ item: r, mode: 'archive' })} className="rounded p-1 text-gray-300 hover:bg-white/10">
                <Archive className="h-3.5 w-3.5" />
              </button>
            )}
            <button type="button" title="Delete (Dependency Gated)" aria-label={`Delete ${itemLabel}`} onClick={() => setDepTarget({ item: r, mode: 'delete' })} className="rounded p-1 text-red-400 hover:bg-red-500/15">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      },
    },
  ];

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-sm font-bold text-white">{spec.title} ({total})</h3>
        <div className="flex flex-wrap gap-2">
          {spec.importable && (
            <Button variant="secondary" onClick={() => setImportOpen(true)}><Upload className="h-3.5 w-3.5" /> Import CSV</Button>
          )}
          <Button variant="secondary" onClick={() => academicsV1Api.exportCsv(spec.resource, 'excel')}><Download className="h-3.5 w-3.5" /> Excel</Button>
          <Button onClick={openCreate}><Plus className="h-3.5 w-3.5" /> Add</Button>
        </div>
      </div>

      <AdminTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        search={search}
        onSearch={setSearch}
        searchPlaceholder={`Search ${spec.title.toLowerCase()}...`}
        filters={[{
          key: 'status',
          label: 'Status',
          value: statusFilter,
          onChange: setStatusFilter,
          options: [
            { label: 'All Statuses', value: 'all' },
            { label: 'Active / Available', value: spec.resource === 'classrooms' ? 'available' : 'active' },
            { label: 'Draft', value: 'draft' },
            { label: 'Published', value: 'published' },
            { label: 'Closed', value: 'closed' },
            { label: 'Archived', value: 'archived' },
          ],
        }]}
        onResetFilters={() => { setSearch(''); setStatusFilter('all'); setPage(1); }}
        total={total}
        page={page}
        limit={50}
        onPageChange={setPage}
        selectable
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onExport={() => academicsV1Api.exportCsv(spec.resource, 'csv')}
        bulkActions={selectedIds.length > 0 ? (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={async () => { const r = await academicsV1Api.bulk(spec.resource, selectedIds, 'activate'); onNotice(`Processed ${r.processed_count} record(s).`); setSelectedIds([]); loadRows(); onMutated?.(); }}>Activate</Button>
            <Button variant="secondary" onClick={async () => { const r = await academicsV1Api.bulk(spec.resource, selectedIds, 'archive'); onNotice(`Archived ${r.processed_count} record(s).`); setSelectedIds([]); loadRows(); onMutated?.(); }}>Archive</Button>
          </div>
        ) : undefined}
      />

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={`${editing ? 'Edit' : 'Create'} ${spec.title}`} wide>
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {spec.fields.map((f) => {
              const dynamicOpts = f.optionsFrom ? (hierarchyOpts[f.optionsFrom] || []) : [];
              return (
                <div key={f.key}>
                  <label className="mb-1 block text-faint">{f.label}{f.required ? ' *' : ''}</label>
                  {f.type === 'select' ? (
                    <select
                      required={f.required}
                      value={formData[f.key] ?? ''}
                      onChange={(e) => setFormData({ ...formData, [f.key]: e.target.value })}
                      className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
                    >
                      <option value="">Select {f.label}...</option>
                      {f.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      {dynamicOpts.map((d: any) => (
                        <option key={d.id} value={d.id}>{d.code ? `${d.code} â€” ` : ''}{d.name || d.room_number}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type || 'text'}
                      required={f.required}
                      placeholder={f.placeholder || ''}
                      value={formData[f.key] ?? ''}
                      onChange={(e) => setFormData({ ...formData, [f.key]: e.target.value })}
                      className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>{editing ? 'Save Changes' : 'Create'}</Button>
          </div>
        </form>
      </Modal>

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title={`Bulk Import ${spec.title}`} wide>
        <div className="space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-faint">Download template, paste CSV/TSV rows, preview relationships, then confirm.</span>
            <Button type="button" variant="ghost" onClick={() => academicsV1Api.importTemplate(spec.resource)}>Template CSV</Button>
          </div>
          <textarea rows={6} value={csvText} onChange={(e) => { setCsvText(e.target.value); setImportPreview(null); }} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] p-3 font-mono text-white" />
          {importPreview && (
            <div className="rounded-[6px] border border-white/10 bg-white/[0.03] p-3">
              <p className="font-semibold text-white">Preview: {importPreview.valid_count} valid â€¢ {importPreview.error_count} errors</p>
              {(importPreview.errors || []).slice(0, 5).map((e: any, i: number) => (
                <p key={i} className="text-red-300">Row {e.row}: {e.reason}</p>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={async () => { const p = await academicsV1Api.importPreview(spec.resource, csvText); setImportPreview(p); }}>Validate Preview</Button>
            <Button disabled={!importPreview || importPreview.valid_count === 0} onClick={async () => { const r = await academicsV1Api.importConfirm(spec.resource, csvText); onNotice(r.message); setImportOpen(false); loadRows(); onMutated?.(); }}>Confirm Import</Button>
          </div>
        </div>
      </Modal>

      {depTarget && (
        <DependencyModal
          open={Boolean(depTarget)}
          onClose={() => setDepTarget(null)}
          resourceType={spec.depType}
          resourceId={depTarget.item.id}
          resourceLabel={depTarget.item.name || depTarget.item.title || spec.title}
          mode={depTarget.mode}
          onArchive={() => runAction(depTarget.item.id, 'archive', 'Archive')}
          onDelete={async () => {
            await academicsV1Api.remove(spec.resource, depTarget.item.id);
            onNotice(`Deleted ${spec.title} record.`);
            loadRows();
            onMutated?.();
          }}
        />
      )}
    </Card>
  );
}
