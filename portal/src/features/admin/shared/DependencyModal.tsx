'use client';

import React, { useEffect, useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { api } from '@/lib/api';
import { AlertTriangle, Archive, Trash2 } from 'lucide-react';

interface DependencyModalProps {
  open: boolean;
  onClose: () => void;
  resourceType:
    | 'user'
    | 'department'
    | 'course'
    | 'subject'
    | 'section'
    | 'academic_year'
    | 'campus'
    | 'classroom'
    | 'curriculum'
    | 'subject_offering'
    | 'academic_term'
    | 'cohort'
    | 'calendar_event';
  resourceId: string;
  resourceLabel: string;
  mode: 'archive' | 'delete';
  onArchive: () => Promise<void>;
  onDelete?: () => Promise<void>;
}

export function DependencyModal({
  open,
  onClose,
  resourceType,
  resourceId,
  resourceLabel,
  mode,
  onArchive,
  onDelete,
}: DependencyModalProps) {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deps, setDeps] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !resourceId) return;
    let cancelled = false;
    setLoading(true);
    setDeps(null);
    setError('');
    api.admin
      .dependencies(resourceType, resourceId)
      .then((res) => {
        if (!cancelled) setDeps(res);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || 'Unable to inspect dependencies.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, resourceType, resourceId]);

  const canDelete = Boolean(deps && mode === 'delete' && deps.safeToDelete && onDelete);
  const canArchive = Boolean(deps && deps.safeToArchive);

  const handleConfirm = async () => {
    if (loading || !deps) return;
    if (canDelete) {
      setSubmitting(true);
      setError('');
      try {
        await onDelete!();
        onClose();
      } catch (err: any) {
        setError(err?.message || 'Operation failed.');
        api.admin.dependencies(resourceType, resourceId).then((res) => setDeps(res)).catch(() => {});
      } finally {
        setSubmitting(false);
      }
      return;
    }
    if (!canArchive) return;
    setSubmitting(true);
    setError('');
    try {
      await onArchive();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Operation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={mode === 'delete' ? 'Lifecycle & Dependency Check' : 'Confirm Archive'}>
      <div className="space-y-4 text-xs">
        <div className="rounded-[8px] border border-white/10 bg-white/[0.03] p-3">
          <p className="font-semibold text-white">{resourceLabel}</p>
          <p className="text-faint mt-1 uppercase font-mono text-[10px]">
            Resource: {resourceType} • Requested action: {mode}
          </p>
        </div>

        {loading && <p className="text-faint">Evaluating institutional dependencies...</p>}
        {error && <div className="rounded-[6px] border border-red-500/30 bg-red-500/10 p-3 text-red-300">{error}</div>}

        {deps && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(deps.summary || {}).map(([k, v]) => (
                <div key={k} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-white/[0.02] px-2.5 py-1.5">
                  <span className="text-faint capitalize">{k.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-white font-semibold">{String(v)}</span>
                </div>
              ))}
            </div>

            {Array.isArray(deps.blockingReasons) && deps.blockingReasons.length > 0 ? (
              <div className="rounded-[6px] border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> Protected Dependencies Found
                </p>
                <p>Historical records exist ({deps.blockingReasons.join(', ')}). Permanent deletion is blocked; archiving preserves academic history safely.</p>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-emerald-300">
                <Badge tone="success">Safe</Badge> No blocking historical dependencies detected.
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          {canDelete ? (
            <Button type="button" variant="danger" loading={submitting} onClick={handleConfirm}>
              <Trash2 className="h-3.5 w-3.5" /> Confirm Permanent Delete
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              loading={submitting}
              disabled={loading || !canArchive}
              onClick={handleConfirm}
            >
              <Archive className="h-3.5 w-3.5" /> {mode === 'delete' ? 'Archive Instead (Safe)' : 'Confirm Archive'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
