'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { timetableApi } from '../api/timetable.api';
import { HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { Upload, GitCompare, Plus, RefreshCw } from 'lucide-react';

interface Props {
  hierarchy: HierarchySelection;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
}

export function SlotsConflictsVersionsPanel({ hierarchy, onNotice, onError, onRefreshDashboard }: Props) {
  const [slots, setSlots] = useState<any[]>([]);
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [versions, setVersions] = useState<any[]>([]);

  const [slotForm, setSlotForm] = useState({ name: '', start_time: '09:00', end_time: '10:00', category: 'lecture' });
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [diffResult, setDiffResult] = useState<any>(null);

  const [csvText, setCsvText] = useState('user_id,subject,subject_code,day_of_week,start_time,end_time,room,teacher_email,session_type\n');
  const [importPrev, setImportPrev] = useState<any>(null);

  const load = useCallback(async () => {
    try {
      const [sRes, cRes, vRes] = await Promise.all([
        timetableApi.slots.list(),
        timetableApi.conflicts(),
        timetableApi.versions.list({ department_id: hierarchy.department_id }),
      ]);
      setSlots(sRes.slots || []);
      setConflicts(cRes.conflicts || []);
      setVersions(vRes.versions || []);
    } catch {}
  }, [hierarchy.department_id]);

  useEffect(() => { load(); }, [load]);

  const parseCsv = () => {
    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    return lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const row: Record<string, string> = {};
      headers.forEach((h, i) => { row[h] = cols[i] || ''; });
      return row;
    });
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Time Slot Configuration */}
        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Institutional Time Slots ({slots.length})</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <input placeholder="Slot Name *" value={slotForm.name} onChange={(e) => setSlotForm({ ...slotForm, name: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white" />
            <input placeholder="09:00" value={slotForm.start_time} onChange={(e) => setSlotForm({ ...slotForm, start_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white" />
            <input placeholder="10:00" value={slotForm.end_time} onChange={(e) => setSlotForm({ ...slotForm, end_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white" />
            <select value={slotForm.category} onChange={(e) => setSlotForm({ ...slotForm, category: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2 py-1.5 text-white">
              <option value="lecture">Lecture</option>
              <option value="laboratory">Laboratory</option>
              <option value="practical">Practical</option>
              <option value="tutorial">Tutorial</option>
              <option value="break">Break</option>
              <option value="lunch">Lunch</option>
            </select>
          </div>
          <Button disabled={!slotForm.name} onClick={async () => {
            try {
              await timetableApi.slots.create({ ...slotForm, campus_id: hierarchy.campus_id || undefined });
              onNotice('Time slot configured.');
              setSlotForm({ ...slotForm, name: '' });
              load();
            } catch (err: any) { onError(err?.message || 'Slot creation failed.'); }
          }}><Plus className="h-3.5 w-3.5" /> Add Period</Button>
          <div className="max-h-40 space-y-1 overflow-y-auto pt-1">
            {slots.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5">
                <span className="text-white">{s.name} ({s.start_time}-{s.end_time}) â€¢ {s.category}</span>
                <div className="flex gap-1">
                  <Badge tone={s.status === 'active' ? 'success' : 'warning'}>{s.status}</Badge>
                  <button type="button" onClick={async () => { await timetableApi.slots.action(s.id, s.status === 'active' ? 'deactivate' : 'activate'); load(); }} className="text-faint hover:text-white px-1">Toggle</button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Conflict Resolution Centre */}
        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Conflict Management Centre ({conflicts.length})</h3>
            <Button variant="ghost" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Revalidate</Button>
          </div>
          <div className="max-h-56 space-y-1.5 overflow-y-auto">
            {conflicts.length === 0 ? (
              <p className="text-emerald-300">Zero hard scheduling conflicts detected across active versions.</p>
            ) : (
              conflicts.slice(0, 25).map((c) => (
                <div key={c.id} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                  <Badge tone={c.severity === 'high' ? 'danger' : 'warning'}>{c.category}</Badge>
                  <p className="mt-1 text-white">{c.detail}</p>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Version Comparison */}
        <Card className="p-4 space-y-2.5">
          <h3 className="text-sm font-semibold text-white">Timetable Versions &amp; Comparison ({versions.length})</h3>
          <div className="grid grid-cols-2 gap-2">
            <select value={compareA} onChange={(e) => setCompareA(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              <option value="">Base Version...</option>
              {versions.map((v) => <option key={v.id} value={v.id}>v{v.version_number} â€” {v.name} ({v.status})</option>)}
            </select>
            <select value={compareB} onChange={(e) => setCompareB(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              <option value="">Target Version...</option>
              {versions.map((v) => <option key={v.id} value={v.id}>v{v.version_number} â€” {v.name} ({v.status})</option>)}
            </select>
          </div>
          <Button variant="secondary" disabled={!compareA || !compareB} onClick={async () => {
            setDiffResult(await timetableApi.versions.compare(compareA, compareB));
          }}><GitCompare className="h-3.5 w-3.5" /> Compare Versions</Button>
          {diffResult?.diff && (
            <div className="rounded-[6px] border border-white/10 bg-[#08080c] p-2.5 space-y-1">
              <p className="text-emerald-300">Added: {diffResult.diff.added.length} â€¢ Removed: {diffResult.diff.removed.length} â€¢ Modified: {diffResult.diff.modified.length}</p>
            </div>
          )}
        </Card>

        {/* Timetable CSV Import (Strict Draft Output) */}
        <Card className="p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Bulk Timetable Import (Saves as Draft)</h3>
            <Button variant="ghost" onClick={() => timetableApi.importTemplate()}>Template CSV</Button>
          </div>
          <textarea rows={4} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] p-2.5 font-mono text-white" />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={async () => setImportPrev(await timetableApi.importPreview(parseCsv()))}>Validate &amp; Preview</Button>
            <Button disabled={!importPrev || importPrev.valid_count === 0} onClick={async () => {
              const out = await timetableApi.importConfirm({ rows: parseCsv() });
              onNotice(`Imported ${out.imported_count} lecture(s) into new draft version.`);
              load();
              onRefreshDashboard();
            }}><Upload className="h-3.5 w-3.5" /> Import as Draft</Button>
          </div>
          {importPrev && <p className="text-white">Valid: {importPrev.valid_count} â€¢ Invalid: {importPrev.error_count}</p>}
        </Card>
      </div>
    </div>
  );
}
