'use client';

import React, { useState } from 'react';
import { Button } from '@/components/ui/Button';

interface Props {
  selectedIds: string[];
  onBulkUpdate: (payload: { user_ids: string[]; department?: string; section?: string }) => Promise<void>;
  onBulkStatus: (ids: string[], status: 'active' | 'suspended' | 'archived') => Promise<void>;
  onBulkArchive: (ids: string[]) => Promise<void>;
  onBulkRestore: (ids: string[]) => Promise<void>;
  onClear: () => void;
}

export function UserBulkActions({ selectedIds, onBulkUpdate, onBulkStatus, onBulkArchive, onBulkRestore, onClear }: Props) {
  const [dept, setDept] = useState('');
  const [sec, setSec] = useState('');
  if (selectedIds.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <input
        value={dept}
        onChange={(e) => setDept(e.target.value)}
        placeholder="Bulk Dept"
        className="w-28 rounded-[6px] border border-white/10 bg-[#08080c] px-2 py-1 text-white"
      />
      <input
        value={sec}
        onChange={(e) => setSec(e.target.value)}
        placeholder="Bulk Sec"
        className="w-24 rounded-[6px] border border-white/10 bg-[#08080c] px-2 py-1 text-white"
      />
      <Button
        variant="secondary"
        disabled={!dept.trim() && !sec.trim()}
        onClick={() => onBulkUpdate({ user_ids: selectedIds, department: dept.trim() || undefined, section: sec.trim() || undefined })}
      >
        Apply Placement
      </Button>
      <Button variant="secondary" onClick={() => onBulkStatus(selectedIds, 'active')}>Activate</Button>
      <Button variant="danger" onClick={() => onBulkStatus(selectedIds, 'suspended')}>Suspend</Button>
      <Button variant="secondary" onClick={() => onBulkArchive(selectedIds)}>Bulk Archive</Button>
      <Button variant="ghost" onClick={() => onBulkRestore(selectedIds)}>Bulk Restore</Button>
      <Button variant="ghost" onClick={onClear}>Clear</Button>
    </div>
  );
}
