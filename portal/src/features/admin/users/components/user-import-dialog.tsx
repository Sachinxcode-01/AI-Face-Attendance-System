'use client';

import React, { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Download, Upload } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  onDownloadTemplate: (type: string) => Promise<void>;
  onPreview: (payload: { csv_text: string; default_role: string }) => Promise<any>;
  onConfirm: (payload: { csv_text: string; default_role: string; send_invites: boolean }) => Promise<any>;
}

export function UserImportDialog({ open, onClose, onDownloadTemplate, onPreview, onConfirm }: Props) {
  const [tplType, setTplType] = useState<'student' | 'teacher' | 'guardian' | 'staff'>('student');
  const [csvText, setCsvText] = useState('email,full_name,student_id,department,semester,section\n');
  const [sendInvites, setSendInvites] = useState(true);
  const [preview, setPreview] = useState<any>(null);
  const [outcome, setOutcome] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
      setPreview(null);
      setOutcome(null);
    };
    reader.readAsText(file);
  };

  const downloadFailedCsv = (csvContent: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `failed_import_rows_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const runPreview = async () => {
    setBusy(true);
    setOutcome(null);
    try {
      const res = await onPreview({ csv_text: csvText, default_role: tplType === 'guardian' ? 'parent' : tplType });
      setPreview(res);
    } finally {
      setBusy(false);
    }
  };

  const runConfirm = async () => {
    setBusy(true);
    try {
      const res = await onConfirm({
        csv_text: csvText,
        default_role: tplType === 'guardian' ? 'parent' : tplType,
        send_invites: sendInvites,
      });
      setOutcome(res);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Bulk CSV / Excel Tabular User Import" wide>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <select value={tplType} onChange={(e) => setTplType(e.target.value as any)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white">
              <option value="student">Student Template</option>
              <option value="teacher">Teacher Template</option>
              <option value="guardian">Guardian Template</option>
              <option value="staff">Staff Template</option>
            </select>
            <Button type="button" variant="ghost" onClick={() => onDownloadTemplate(tplType)}>
              <Download className="h-3.5 w-3.5" /> Template CSV
            </Button>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] border border-white/15 bg-white/[0.04] px-3 py-1.5 text-white hover:bg-white/10">
            <Upload className="h-3.5 w-3.5" /> Upload CSV/TSV
            <input type="file" accept=".csv,.tsv,.txt" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>

        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => { setCsvText(e.target.value); setPreview(null); setOutcome(null); }}
          className="w-full rounded-[6px] border border-white/10 bg-[#08080c] p-3 font-mono text-white"
        />

        <label className="flex items-center gap-2 rounded-[6px] border border-white/10 bg-white/[0.03] px-3 py-2 text-mid">
          <input type="checkbox" checked={sendInvites} onChange={(e) => setSendInvites(e.target.checked)} />
          <span>Issue onboarding invitation records automatically for created users</span>
        </label>

        {preview && (
          <div className="rounded-[6px] border border-white/10 bg-white/[0.03] p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-white">Validation Preview: {preview.valid_count} valid â€¢ {preview.error_count} errors</p>
              {preview.failed_rows_csv && (
                <Button type="button" variant="ghost" onClick={() => downloadFailedCsv(preview.failed_rows_csv)}>
                  Download Error Rows
                </Button>
              )}
            </div>
            {(preview.errors || []).slice(0, 5).map((err: any, idx: number) => (
              <p key={idx} className="text-red-300">Row {err.row} ({err.email || 'empty'}): {err.reason}</p>
            ))}
          </div>
        )}

        {outcome && (
          <div className="rounded-[6px] border border-emerald-500/25 bg-emerald-500/10 p-3 space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-white">{outcome.message}</p>
              {outcome.failed_rows_csv && (
                <Button type="button" variant="ghost" onClick={() => downloadFailedCsv(outcome.failed_rows_csv)}>
                  Failed Rows CSV
                </Button>
              )}
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
          <Button type="button" variant="secondary" loading={busy} onClick={runPreview}>Validate &amp; Preview</Button>
          <Button type="button" loading={busy} onClick={runConfirm} disabled={!preview || preview.valid_count === 0}>Confirm Import</Button>
        </div>
      </div>
    </Modal>
  );
}
