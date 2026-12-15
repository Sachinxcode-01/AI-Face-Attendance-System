'use client';

import React, { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Eye, Plus, Activity } from 'lucide-react';
import { attendanceCmdApi } from '../api/attendance.api';

interface LiveMonitorSessionsPanelProps {
  liveSessions: any[];
  sessions: any[];
  onRefresh: () => Promise<void> | void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  onSelectSessionForMarking: (sessionId: string) => void;
}

export function LiveMonitorSessionsPanel({
  liveSessions,
  sessions,
  onRefresh,
  onNotice,
  onError,
  onSelectSessionForMarking,
}: LiveMonitorSessionsPanelProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    teacher_email: '',
    subject: '',
    department: '',
    section: '',
    semester: '',
    room: '',
    duration_minutes: 60,
    session_type: 'lecture',
    status: 'active',
    override_faculty_authority: false,
    override_reason: '',
  });

  const [interveneModal, setInterveneModal] = useState<{ session: any; action: string } | null>(null);
  const [interveneReason, setInterveneReason] = useState('');
  const [extendMinutes, setExtendMinutes] = useState(15);
  const [intervening, setIntervening] = useState(false);

  const [rosterData, setRosterData] = useState<any | null>(null);

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    onError('');
    try {
      const res = await attendanceCmdApi.createSession(form);
      onNotice(`Attendance session "${res.session?.subject}" created (${res.session?.status}).`);
      setCreateOpen(false);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Failed to create attendance session.');
    } finally {
      setCreating(false);
    }
  };

  const handleIntervene = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interveneModal || interveneReason.trim().length < 3) return;
    setIntervening(true);
    onError('');
    try {
      await attendanceCmdApi.interveneSession(interveneModal.session.id, {
        action: interveneModal.action,
        reason: interveneReason.trim(),
        ...(interveneModal.action === 'extend' ? { extend_minutes: extendMinutes } : {}),
      });
      onNotice(`Session transitioned via "${interveneModal.action}" with audit log.`);
      setInterveneModal(null);
      setInterveneReason('');
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Session intervention failed.');
    } finally {
      setIntervening(false);
    }
  };

  const openRoster = async (sessionId: string) => {
    onError('');
    try {
      const res = await attendanceCmdApi.eligibleRoster(sessionId);
      setRosterData(res);
    } catch (err: any) {
      onError(err?.message || 'Failed to load eligible session roster.');
    }
  };

  const getAllowedActions = (status: string) => {
    switch (status) {
      case 'scheduled': return ['ready', 'start', 'cancel', 'archive'];
      case 'ready': return ['start', 'cancel', 'archive'];
      case 'active': return ['pause', 'extend', 'close', 'review', 'cancel'];
      case 'paused': return ['resume', 'extend', 'close', 'cancel'];
      case 'resumed': return ['pause', 'extend', 'close', 'review', 'cancel'];
      case 'closed': return ['review', 'finalise', 'archive'];
      case 'under_review': return ['finalise', 'close'];
      case 'finalised': return ['archive'];
      case 'cancelled': return ['archive'];
      default: return [];
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" />
              Live Attendance Monitor ({liveSessions.length} active / pre-live)
            </h3>
            <p className="text-[11px] text-faint">Real-time eligible roster progress, verification methods, and unrecorded alerts.</p>
          </div>
          <Button type="button" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1" /> Launch / Schedule Session
          </Button>
        </div>

        {liveSessions.length === 0 ? (
          <p className="text-xs text-faint py-4">No currently active, scheduled, or under-review sessions right now.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {liveSessions.map((s) => (
              <div key={s.id} className="rounded-[6px] border border-white/10 bg-[#08080c] p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-white">{s.subject} {s.section ? `â€¢ Sec ${s.section}` : ''}</p>
                    <p className="text-[11px] text-faint">{s.teacher_name} â€¢ {s.room || 'Room N/A'} â€¢ {s.department || 'General'}</p>
                  </div>
                  <Badge tone={s.is_active ? 'success' : s.status === 'under_review' ? 'warning' : 'neutral'}>{s.status}</Badge>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center rounded-[6px] bg-white/[0.02] p-2 text-[11px]">
                  <div><p className="text-faint">Eligible</p><p className="font-semibold text-white">{s.eligible_count}</p></div>
                  <div><p className="text-faint">Marked</p><p className="font-semibold text-emerald-300">{s.marked_count}</p></div>
                  <div><p className="text-faint">Unrecorded</p><p className="font-semibold text-amber-300">{s.unrecorded_count}</p></div>
                  <div><p className="text-faint">Face / QR</p><p className="font-semibold text-white">{s.method_counts?.face ?? 0} / {s.method_counts?.qr ?? 0}</p></div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openRoster(s.id)}
                    className="rounded bg-white/5 px-2.5 py-1 text-accent hover:bg-white/10"
                  >
                    <Eye className="h-3 w-3 inline mr-1" /> Eligible Roster
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectSessionForMarking(s.id)}
                    className="rounded bg-accent/15 px-2.5 py-1 text-accent hover:bg-accent/25"
                  >
                    Mark / Bulk Sheet
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <h3 className="font-display text-sm font-bold text-white mb-3">Institutional Attendance Sessions &amp; Lifecycle Controls ({sessions.length})</h3>
        <div className="space-y-2 text-xs">
          {sessions.length === 0 ? (
            <p className="text-faint">No attendance sessions recorded yet.</p>
          ) : sessions.map((s) => {
            const allowed = getAllowedActions(s.status);
            return (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                <div>
                  <p className="font-semibold text-white">
                    {s.subject} {s.section ? `â€¢ Sec ${s.section}` : ''} <span className="text-faint font-normal">â€¢ {s.teacher_name}</span>
                  </p>
                  <p className="text-[11px] text-faint">
                    {s.attendance_count} records (P:{s.present_count} / L:{s.late_count} / A:{s.absent_count}) â€¢ {s.start_time ? new Date(s.start_time).toLocaleString() : 'Scheduled'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={s.is_active ? 'success' : s.status === 'finalised' ? 'neutral' : s.status === 'cancelled' ? 'danger' : 'warning'}>
                    {s.status}
                  </Badge>
                  <button type="button" onClick={() => openRoster(s.id)} className="rounded bg-white/5 px-2 py-1 text-accent hover:bg-white/10">
                    Roster
                  </button>
                  <button type="button" onClick={() => onSelectSessionForMarking(s.id)} className="rounded bg-white/5 px-2 py-1 text-gray-200 hover:bg-white/10">
                    Mark
                  </button>
                  {allowed.map((act) => (
                    <button
                      key={act}
                      type="button"
                      onClick={() => {
                        setInterveneModal({ session: s, action: act });
                        setInterveneReason(act === 'finalise' ? 'Finalised after review' : `Admin session ${act}`);
                      }}
                      className={`rounded px-2 py-1 capitalize ${
                        act === 'finalise'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : act === 'cancel'
                          ? 'bg-red-500/15 text-red-300'
                          : 'bg-white/5 text-gray-300 hover:bg-white/10'
                      }`}
                    >
                      {act.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create / Schedule Attendance Session">
        <form onSubmit={handleCreateSession} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-faint mb-1">Faculty Email *</label>
              <input required type="email" value={form.teacher_email} onChange={(e) => setForm({ ...form, teacher_email: e.target.value })} placeholder="faculty@college.edu" className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-faint mb-1">Subject *</label>
              <input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="Algorithms" className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-faint mb-1">Department</label>
              <input value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} placeholder="CSE" className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-faint mb-1">Section</label>
              <input value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })} placeholder="A" className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
            <div>
              <label className="block text-faint mb-1">Initial State</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                <option value="active">Active (Live Now)</option>
                <option value="ready">Ready</option>
                <option value="scheduled">Scheduled</option>
              </select>
            </div>
            <div>
              <label className="block text-faint mb-1">Duration (mins)</label>
              <input type="number" min={10} max={240} value={form.duration_minutes} onChange={(e) => setForm({ ...form, duration_minutes: Number(e.target.value) })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-gray-300">
            <input type="checkbox" checked={form.override_faculty_authority} onChange={(e) => setForm({ ...form, override_faculty_authority: e.target.checked })} />
            <span>Override faculty timetable assignment check (audited admin action)</span>
          </label>
          {form.override_faculty_authority && (
            <input required minLength={5} value={form.override_reason} onChange={(e) => setForm({ ...form, override_reason: e.target.value })} placeholder="Override audit justification..." className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={creating}>Create Session</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(interveneModal)} onClose={() => setInterveneModal(null)} title="Confirm Session Intervention">
        {interveneModal && (
          <form onSubmit={handleIntervene} className="space-y-3 text-xs">
            <p className="text-mid">
              Transition <strong className="text-white">{interveneModal.session.subject}</strong> via <strong className="text-accent uppercase">{interveneModal.action}</strong>.
            </p>
            {interveneModal.action === 'extend' && (
              <div>
                <label className="block text-faint mb-1">Extend Minutes</label>
                <input type="number" min={5} max={120} value={extendMinutes} onChange={(e) => setExtendMinutes(Number(e.target.value))} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
              </div>
            )}
            <input required minLength={3} value={interveneReason} onChange={(e) => setInterveneReason(e.target.value)} placeholder="Mandatory audit reason..." className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setInterveneModal(null)}>Cancel</Button>
              <Button type="submit" loading={intervening}>Confirm</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(rosterData)} onClose={() => setRosterData(null)} title="Session Eligible Roster & Status" wide>
        {rosterData && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap gap-3 rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <span>Eligible: <strong className="text-white">{rosterData.summary?.eligible_count ?? 0}</strong></span>
              <span>Recorded: <strong className="text-emerald-300">{rosterData.summary?.recorded_count ?? 0}</strong></span>
              <span>Unrecorded: <strong className="text-amber-300">{rosterData.summary?.unrecorded_count ?? 0}</strong></span>
              <span>Present: <strong className="text-white">{rosterData.summary?.present_count ?? 0}</strong></span>
              <span>Absent: <strong className="text-red-300">{rosterData.summary?.absent_count ?? 0}</strong></span>
            </div>
            <div className="max-h-80 overflow-y-auto space-y-1.5">
              {(rosterData.roster || []).length === 0 ? (
                <p className="text-faint">No students in eligible cohort.</p>
              ) : rosterData.roster.map((r: any) => (
                <div key={r.student_email} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-white/[0.02] px-3 py-2">
                  <div>
                    <p className="font-medium text-white">{r.full_name} <span className="text-faint">({r.student_id || r.student_email})</span></p>
                    {!r.eligible && <p className="text-[11px] text-amber-300">{r.eligibility_reason}</p>}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={r.status === 'Present' ? 'success' : r.status === 'Absent' ? 'danger' : r.status === 'Unrecorded' ? 'neutral' : 'warning'}>
                      {r.status}
                    </Badge>
                    {r.is_finalised && <Badge tone="neutral">Final</Badge>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
