'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { timetableApi } from '../api/timetable.api';
import { HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';
import { Plus, Lock, Unlock, Copy, Trash2, Calendar, Printer, Download, ChevronLeft, ChevronRight, Ban, RotateCcw, RefreshCw, Sparkles } from 'lucide-react';

interface Props {
  hierarchy: HierarchySelection;
  opts: HierarchyOptionsData;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onRefreshDashboard: () => void;
}

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function SchedulerBoard({ hierarchy, opts, onNotice, onError, onRefreshDashboard }: Props) {
  const [versions, setVersions] = useState<any[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [viewMode, setViewMode] = useState<'weekly' | 'daily' | 'monthly' | 'section' | 'teacher' | 'classroom' | 'laboratory' | 'institution'>('weekly');
  const [dateRef, setDateRef] = useState(new Date().toISOString().slice(0, 10));
  const [searchQ, setSearchQ] = useState('');

  const [rules, setRules] = useState<any[]>([]);
  const [occurrences, setOccurrences] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const [draggedRule, setDraggedRule] = useState<any>(null);
  const [showVersionModal, setShowVersionModal] = useState(false);
  const [verName, setVerName] = useState('');

  const [showAddRule, setShowAddRule] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    user_id: '', subject: '', subject_id: '', subject_offering_id: '', session_type: 'lecture', batch_group: '',
    day: 'Monday', start_time: '09:00', end_time: '10:00', room: '', teacher_email: '', pattern: 'weekly', locked: false,
  });
  const [availSuggestions, setAvailSuggestions] = useState<any>(null);

  const [occModal, setOccModal] = useState<{ item: any; mode: 'reschedule' | 'cancel' | 'substitute' | 'makeup' } | null>(null);
  const [occForm, setOccForm] = useState({ new_date: '', start_time: '10:00', end_time: '11:00', room: '', substitute_faculty_id: '', reason: '' });

  const loadBoard = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, viewRes] = await Promise.all([
        timetableApi.versions.list({ department_id: hierarchy.department_id, programme_id: hierarchy.programme_id, term_id: hierarchy.term_id, section_id: hierarchy.section_id }),
        timetableApi.view({
          view: viewMode,
          date: dateRef,
          q: searchQ,
          version_id: selectedVersionId,
          department_id: hierarchy.department_id,
          programme_id: hierarchy.programme_id,
          section_id: hierarchy.section_id,
        }),
      ]);
      const vList = vRes.versions || [];
      setVersions(vList);
      if (!selectedVersionId && vList.length > 0) setSelectedVersionId(vList[0].id);
      setRules(viewRes.rules || []);
      setOccurrences(viewRes.occurrences || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load timetable board.');
    } finally {
      setLoading(false);
    }
  }, [hierarchy, viewMode, dateRef, searchQ, selectedVersionId, onError]);

  useEffect(() => { loadBoard(); }, [loadBoard]);

  const shiftDate = (deltaDays: number) => {
    const dt = new Date(`${dateRef}T00:00:00.000Z`);
    dt.setUTCDate(dt.getUTCDate() + deltaDays);
    setDateRef(dt.toISOString().slice(0, 10));
  };

  const handleDropToDay = async (targetDay: string) => {
    if (!draggedRule) return;
    const rule = draggedRule;
    setDraggedRule(null);
    if ((rule.days_of_week || [])[0] === targetDay) return;

    const snapshot = [...rules];
    // Optimistic preview
    setRules((prev) => prev.map((r) => (r.id === rule.id ? { ...r, days_of_week: [targetDay] } : r)));
    try {
      await timetableApi.rules.update(rule.id, {
        day: targetDay,
        expected_version: rule.version || 1,
        confirm_published_amendment: true,
      });
      onNotice(`Moved "${rule.subject}" to ${targetDay}.`);
      loadBoard();
      onRefreshDashboard();
    } catch (err: any) {
      setRules(snapshot); // Authoritative revert
      onError(err?.message || 'Move blocked by scheduling conflict.');
    }
  };

  const activeVersion = versions.find((v) => v.id === selectedVersionId) || null;

  return (
    <div className="space-y-4 text-xs">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-white/10 bg-[#101016] p-3">
        <div className="flex flex-wrap items-center gap-2">
          <select value={selectedVersionId} onChange={(e) => setSelectedVersionId(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white">
            <option value="">All Active Versions</option>
            {versions.map((v) => <option key={v.id} value={v.id}>v{v.version_number} â€” {v.name} ({v.status})</option>)}
          </select>
          <select value={viewMode} onChange={(e) => setViewMode(e.target.value as any)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white">
            <option value="weekly">Weekly Grid</option>
            <option value="daily">Daily Schedule</option>
            <option value="monthly">Monthly Occurrences</option>
            <option value="section">Section Timetable</option>
            <option value="teacher">Teacher Timetable</option>
            <option value="classroom">Classroom Timetable</option>
            <option value="laboratory">Laboratory &amp; Practicals</option>
            <option value="institution">Institution-Wide</option>
          </select>
          <div className="flex items-center gap-1 rounded-[6px] border border-white/10 bg-[#08080c] px-1.5 py-1">
            <button type="button" onClick={() => shiftDate(-7)} className="p-1 text-faint hover:text-white" title="Previous"><ChevronLeft className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => setDateRef(new Date().toISOString().slice(0, 10))} className="px-1.5 text-white">Today</button>
            <input type="date" value={dateRef} onChange={(e) => setDateRef(e.target.value)} className="bg-transparent text-white outline-none" />
            <button type="button" onClick={() => shiftDate(7)} className="p-1 text-faint hover:text-white" title="Next"><ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
          <input placeholder="Filter subject, group, room..." value={searchQ} onChange={(e) => setSearchQ(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-1.5 text-white" />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="secondary" onClick={() => setShowVersionModal(true)}><Plus className="h-3.5 w-3.5" /> New Draft</Button>
          <Button disabled={!selectedVersionId} onClick={() => { setAvailSuggestions(null); setShowAddRule(true); }}><Plus className="h-3.5 w-3.5" /> Add Lecture / Lab</Button>
          <Button variant="secondary" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print</Button>
          <Button variant="secondary" onClick={() => timetableApi.exportFile('ics', { version_id: selectedVersionId })}><Download className="h-3.5 w-3.5" /> ICS</Button>
        </div>
      </div>

      {/* Publication Banner */}
      {activeVersion && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/10 bg-white/[0.02] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-white">{activeVersion.name} (v{activeVersion.version_number})</span>
            <Badge tone={activeVersion.status === 'published' ? 'success' : activeVersion.status === 'validated' ? 'neutral' : 'warning'}>{activeVersion.status}</Badge>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="secondary" onClick={async () => {
              const out = await timetableApi.versions.action(activeVersion.id, 'validate');
              onNotice(`Validated: ${out.validation.hard_violations} hard violation(s), score ${out.quality.preference_score}%.`);
              loadBoard();
            }}>Validate</Button>
            {activeVersion.status !== 'published' && (
              <Button onClick={async () => {
                try {
                  const res = await timetableApi.versions.action(activeVersion.id, 'publish');
                  onNotice(`Published v${res.version.version_number} (${res.occurrences_generated} occurrences synced).`);
                  loadBoard();
                  onRefreshDashboard();
                } catch (err: any) { onError(err?.message || 'Publication blocked.'); }
              }}>Publish Version</Button>
            )}
            <Button variant="ghost" onClick={async () => {
              const dup = await timetableApi.versions.action(activeVersion.id, 'duplicate');
              setSelectedVersionId(dup.version.id);
              onNotice('Duplicated version into editable draft.');
              loadBoard();
            }}>Duplicate Draft</Button>
          </div>
        </div>
      )}

      {/* Drag-and-Drop Weekly Board */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
        {DAYS.map((day) => {
          const dayRules = rules.filter((r) => (r.days_of_week || []).includes(day));
          return (
            <div
              key={day}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => handleDropToDay(day)}
              className="min-h-[220px] rounded-[8px] border border-white/10 bg-[#101016] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                <span className="font-semibold text-white">{day}</span>
                <span className="text-[11px] text-faint">{dayRules.length}</span>
              </div>
              {loading && <p className="text-faint">Loading...</p>}
              {dayRules.map((r) => (
                <div
                  key={r.id}
                  draggable={!r.locked}
                  onDragStart={() => setDraggedRule(r)}
                  className={`rounded-[6px] border p-2 transition ${r.locked ? 'border-amber-500/40 bg-amber-500/5' : 'border-white/10 bg-[#08080c] cursor-grab hover:border-accent/40'}`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-semibold text-white truncate">{r.subject}</span>
                    <Badge tone={r.session_type === 'lab' || r.session_type === 'practical' ? 'warning' : 'neutral'}>{r.session_type}</Badge>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-accent">{r.start_time}-{r.end_time}</p>
                  <p className="text-[11px] text-faint">{r.user_id}{r.batch_group ? ` (${r.batch_group})` : ''} â€¢ {r.room || 'TBA'}</p>
                  <p className="truncate text-[11px] text-mid">{r.teacher_email || 'Unassigned'}</p>
                  <div className="mt-1.5 flex items-center justify-end gap-1">
                    <button type="button" title={r.locked ? 'Unlock' : 'Lock'} onClick={async () => { await timetableApi.rules.update(r.id, { locked: !r.locked, confirm_published_amendment: true }); loadBoard(); }} className="p-1 text-amber-300 hover:bg-white/10 rounded">
                      {r.locked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    </button>
                    <button type="button" title="Duplicate" onClick={async () => { await timetableApi.rules.duplicate(r.id); loadBoard(); }} className="p-1 text-gray-300 hover:bg-white/10 rounded">
                      <Copy className="h-3 w-3" />
                    </button>
                    <button type="button" title="Delete draft rule" onClick={async () => { try { await timetableApi.rules.remove(r.id); loadBoard(); } catch (err: any) { onError(err?.message); } }} className="p-1 text-red-300 hover:bg-white/10 rounded">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {/* Scheduled Occurrences & Exception Controls */}
      <Card className="p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">Published Lecture Occurrences &amp; Exceptions ({occurrences.length})</h3>
          <Button variant="secondary" onClick={() => { setOccForm({ new_date: dateRef, start_time: '10:00', end_time: '11:00', room: '', substitute_faculty_id: '', reason: '' }); setOccModal({ item: null, mode: 'makeup' }); }}>
            <Calendar className="h-3.5 w-3.5" /> Add Makeup Class
          </Button>
        </div>
        <div className="max-h-64 space-y-1.5 overflow-y-auto">
          {occurrences.slice(0, 35).map((o) => (
            <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
              <div>
                <span className="font-mono text-accent">{o.date} {o.time}</span>
                <span className="ml-2 font-semibold text-white">{o.subject}</span>
                <span className="ml-2 text-faint">â€¢ {o.user_id} â€¢ {o.room || 'TBA'} â€¢ {o.substitute_faculty ? `Sub: ${o.substitute_faculty}` : o.teacher_email}</span>
                <Badge tone={o.status === 'published' ? 'success' : o.status === 'cancelled' || o.status === 'holiday_skipped' ? 'danger' : 'warning'} className="ml-2">{o.status}</Badge>
              </div>
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => { setOccForm({ new_date: o.date, start_time: o.start_time, end_time: o.end_time, room: o.room, substitute_faculty_id: '', reason: '' }); setOccModal({ item: o, mode: 'reschedule' }); }} className="rounded bg-white/5 px-2 py-1 text-white hover:bg-white/10" title="Reschedule"><RefreshCw className="h-3 w-3 inline" /> Reschedule</button>
                <button type="button" onClick={() => { setOccForm({ ...occForm, reason: '' }); setOccModal({ item: o, mode: 'substitute' }); }} className="rounded bg-indigo-500/10 px-2 py-1 text-indigo-300 hover:bg-indigo-500/20">Substitute</button>
                {o.status === 'cancelled' ? (
                  <button type="button" onClick={async () => { await timetableApi.exceptions.restore(o.id, { reason: 'Admin restored' }); loadBoard(); }} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300"><RotateCcw className="h-3 w-3 inline" /> Restore</button>
                ) : (
                  <button type="button" onClick={async () => { try { await timetableApi.exceptions.cancel(o.id, { reason: 'Cancelled by admin' }); loadBoard(); onRefreshDashboard(); } catch (err: any) { onError(err?.message); } }} className="rounded bg-red-500/10 px-2 py-1 text-red-300"><Ban className="h-3 w-3 inline" /> Cancel</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Modals */}
      <Modal open={showVersionModal} onClose={() => setShowVersionModal(false)} title="Create New Timetable Draft">
        <div className="space-y-3 text-xs">
          <input placeholder="Timetable Draft Name (e.g. CSE Sem 3 Regular)" value={verName} onChange={(e) => setVerName(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setShowVersionModal(false)}>Cancel</Button>
            <Button disabled={!verName.trim()} onClick={async () => {
              const res = await timetableApi.versions.create({ name: verName, ...hierarchy });
              setSelectedVersionId(res.version.id);
              setVerName('');
              setShowVersionModal(false);
              onNotice('Timetable draft created.');
              loadBoard();
            }}>Create Draft</Button>
          </div>
        </div>
      </Modal>

      <Modal open={showAddRule} onClose={() => setShowAddRule(false)} title="Add Lecture / Practical / Batch Rule" wide>
        <form className="space-y-3 text-xs" onSubmit={async (e) => {
          e.preventDefault();
          try {
            await timetableApi.versions.addRule(selectedVersionId, { ...ruleForm, ...hierarchy });
            onNotice('Scheduled lecture added and validated.');
            setShowAddRule(false);
            loadBoard();
            onRefreshDashboard();
          } catch (err: any) { onError(err?.message || 'Conflict detected.'); }
        }}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <input required placeholder="Section / Group Key (e.g. CSE_3_A)" value={ruleForm.user_id} onChange={(e) => setRuleForm({ ...ruleForm, user_id: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input required placeholder="Subject Name *" value={ruleForm.subject} onChange={(e) => setRuleForm({ ...ruleForm, subject: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Batch (e.g. Lab Batch 1)" value={ruleForm.batch_group} onChange={(e) => setRuleForm({ ...ruleForm, batch_group: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <select value={ruleForm.day} onChange={(e) => setRuleForm({ ...ruleForm, day: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <input required value={ruleForm.start_time} onChange={(e) => setRuleForm({ ...ruleForm, start_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input required value={ruleForm.end_time} onChange={(e) => setRuleForm({ ...ruleForm, end_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <select value={ruleForm.session_type} onChange={(e) => setRuleForm({ ...ruleForm, session_type: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              <option value="lecture">Lecture</option>
              <option value="lab">Laboratory</option>
              <option value="practical">Practical</option>
              <option value="tutorial">Tutorial</option>
              <option value="special">Special</option>
            </select>
            <select value={ruleForm.pattern} onChange={(e) => setRuleForm({ ...ruleForm, pattern: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              <option value="weekly">Weekly</option>
              <option value="daily">Daily</option>
              <option value="alternate_weeks">Alternate Weeks</option>
              <option value="single_date">Single Date</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input placeholder="Room Number (e.g. LH-201)" value={ruleForm.room} onChange={(e) => setRuleForm({ ...ruleForm, room: e.target.value })} className="flex-1 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <input placeholder="Teacher Email" value={ruleForm.teacher_email} onChange={(e) => setRuleForm({ ...ruleForm, teacher_email: e.target.value })} className="flex-1 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <Button type="button" variant="secondary" onClick={async () => {
              setAvailSuggestions(await timetableApi.availableResources({ day: ruleForm.day, start_time: ruleForm.start_time, end_time: ruleForm.end_time }));
            }}><Sparkles className="h-3.5 w-3.5" /> Free Rooms &amp; Staff</Button>
          </div>
          {availSuggestions && (
            <div className="rounded-[6px] border border-indigo-500/30 bg-indigo-500/10 p-2.5 space-y-1">
              <p className="text-indigo-200">Available Rooms: {(availSuggestions.available_classrooms || []).slice(0, 6).map((rm: any) => rm.room_number).join(', ') || 'None'}</p>
              <p className="text-indigo-200">Available Faculty: {(availSuggestions.available_faculty || []).slice(0, 6).map((f: any) => f.email).join(', ') || 'None'}</p>
            </div>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowAddRule(false)}>Cancel</Button>
            <Button type="submit">Add to Draft</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(occModal)} onClose={() => setOccModal(null)} title={occModal?.mode === 'makeup' ? 'Schedule Makeup Class' : `Manage Occurrence (${occModal?.mode})`}>
        {occModal && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <input type="date" value={occForm.new_date} onChange={(e) => setOccForm({ ...occForm, new_date: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Room Number" value={occForm.room} onChange={(e) => setOccForm({ ...occForm, room: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="Start 10:00" value={occForm.start_time} onChange={(e) => setOccForm({ ...occForm, start_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              <input placeholder="End 11:00" value={occForm.end_time} onChange={(e) => setOccForm({ ...occForm, end_time: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            {occModal.mode === 'substitute' && (
              <input placeholder="Substitute Faculty Email/ID *" value={occForm.substitute_faculty_id} onChange={(e) => setOccForm({ ...occForm, substitute_faculty_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            )}
            <input placeholder="Reason / decision note *" value={occForm.reason} onChange={(e) => setOccForm({ ...occForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOccModal(null)}>Cancel</Button>
              <Button onClick={async () => {
                try {
                  if (occModal.mode === 'reschedule') await timetableApi.exceptions.reschedule(occModal.item.id, occForm);
                  else if (occModal.mode === 'substitute') await timetableApi.exceptions.substitute(occModal.item.id, occForm);
                  else await timetableApi.exceptions.makeup({ ...occForm, date: occForm.new_date, subject: ruleForm.subject || 'Makeup Session', timetable_version_id: selectedVersionId });
                  onNotice('Schedule exception applied.');
                  setOccModal(null);
                  loadBoard();
                  onRefreshDashboard();
                } catch (err: any) { onError(err?.message || 'Operation failed.'); }
              }}>Confirm</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
