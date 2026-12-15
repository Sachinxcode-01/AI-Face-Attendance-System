'use client';

import React, { useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { timetableApi } from '../api/timetable.api';
import { Download, RefreshCw, AlertTriangle } from 'lucide-react';

interface Props {
  metrics: Record<string, any>;
  analytics: Record<string, any>;
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: string) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export function TimetableDashboardPanel({ metrics, analytics, loading, onRefresh, onNavigateTab, onNotice, onError }: Props) {
  const [emForm, setEmForm] = useState({ start_date: new Date().toISOString().slice(0, 10), end_date: new Date().toISOString().slice(0, 10), mode: 'emergency', reason: '' });
  const [emPreview, setEmPreview] = useState<any>(null);

  const cards = [
    { label: 'Published Timetables', value: metrics.published_timetables ?? 0, tab: 'versions', tone: 'text-emerald-300' },
    { label: 'Draft Timetables', value: metrics.draft_timetables ?? 0, tab: 'versions', tone: 'text-amber-300' },
    { label: 'Pending Publication', value: metrics.pending_publication ?? 0, tab: 'versions' },
    { label: 'Today Scheduled', value: metrics.todays_scheduled_lectures ?? 0, tab: 'board', tone: 'text-accent' },
    { label: 'Today Conducted', value: metrics.todays_conducted_lectures ?? 0, tab: 'board', tone: 'text-emerald-300' },
    { label: 'Upcoming Lectures', value: metrics.upcoming_lectures ?? 0, tab: 'board' },
    { label: 'Cancelled Lectures', value: metrics.cancelled_lectures ?? 0, tab: 'board', tone: 'text-red-300' },
    { label: 'Rescheduled', value: metrics.rescheduled_lectures ?? 0, tab: 'board', tone: 'text-amber-300' },
    { label: 'Unassigned Rules', value: metrics.unassigned_lectures ?? 0, tab: 'board', tone: 'text-amber-300' },
    { label: 'Faculty Conflicts', value: metrics.faculty_conflicts ?? 0, tab: 'versions', tone: 'text-red-300' },
    { label: 'Classroom Conflicts', value: metrics.classroom_conflicts ?? 0, tab: 'versions', tone: 'text-red-300' },
    { label: 'Section Conflicts', value: metrics.section_conflicts ?? 0, tab: 'versions', tone: 'text-red-300' },
    { label: 'Pending Substitutes', value: metrics.pending_substitutions ?? 0, tab: 'board' },
    { label: 'Available Rooms', value: metrics.available_classrooms ?? 0, tab: 'slots', tone: 'text-emerald-300' },
    { label: 'Workload Violations', value: metrics.faculty_workload_violations ?? 0, tab: 'versions', tone: 'text-red-300' },
  ];

  const byStatus = analytics?.occurrence_status_breakdown || {};
  const byType = analytics?.session_type_breakdown || {};

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-faint">Authoritative institutional scheduling metrics across drafts, published versions, rooms, faculty, and live occurrences.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => timetableApi.exportFile('csv')}><Download className="h-3.5 w-3.5" /> Export CSV</Button>
          <Button variant="secondary" onClick={() => timetableApi.exportFile('ics')}><Download className="h-3.5 w-3.5" /> Export ICS</Button>
          <Button variant="secondary" onClick={onRefresh} disabled={loading}><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => onNavigateTab(c.tab)}
            className="rounded-[8px] border border-white/10 bg-[#101016] p-3 text-left transition hover:border-white/25 hover:bg-white/[0.04]"
          >
            <p className="text-[11px] uppercase tracking-wide text-faint">{c.label}</p>
            <p className={`mt-1 text-xl font-bold ${c.tone || 'text-white'}`}>{loading ? 'â€¦' : c.value}</p>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-2.5 text-xs">
          <h3 className="text-sm font-semibold text-white">Operational Scheduling Analytics</h3>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(byStatus).map(([k, v]: [string, any]) => (
              <div key={k} className="rounded-[6px] border border-white/10 bg-[#08080c] p-2.5">
                <span className="text-faint capitalize">{k.replace('_', ' ')}</span>
                <p className="text-sm font-bold text-white">{v.count} occ ({v.hours}h)</p>
              </div>
            ))}
            {Object.entries(byType).map(([k, v]: [string, any]) => (
              <div key={k} className="rounded-[6px] border border-white/10 bg-[#08080c] p-2.5">
                <span className="text-faint capitalize">Rule Type: {k}</span>
                <p className="text-sm font-bold text-accent">{v.count} ({v.hours}h/wk)</p>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-4 space-y-2.5 text-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-white">Emergency Closure &amp; Holiday Schedule Exceptions</h3>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <input type="date" value={emForm.start_date} onChange={(e) => setEmForm({ ...emForm, start_date: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
            <input type="date" value={emForm.end_date} onChange={(e) => setEmForm({ ...emForm, end_date: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white" />
            <select value={emForm.mode} onChange={(e) => setEmForm({ ...emForm, mode: e.target.value })} className="rounded-[6px] border border-white/10 bg-[#08080c] px-2.5 py-2 text-white">
              <option value="emergency">Emergency Closure</option>
              <option value="holiday">Holiday Exemption</option>
            </select>
          </div>
          <input placeholder="Authorised order / holiday reason *" value={emForm.reason} onChange={(e) => setEmForm({ ...emForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={!emForm.reason} onClick={async () => {
              try { setEmPreview(await timetableApi.exceptions.emergencyClosure({ ...emForm, preview: true })); }
              catch (err: any) { onError(err?.message || 'Preview failed.'); }
            }}>Preview Affected Lectures</Button>
            <Button variant="danger" disabled={!emForm.reason} onClick={async () => {
              try {
                const res = await timetableApi.exceptions.emergencyClosure({ ...emForm, preview: false });
                onNotice(`Applied exception to ${res.modified_count} scheduled occurrence(s).`);
                setEmPreview(null);
                onRefresh();
              } catch (err: any) { onError(err?.message || 'Emergency update failed.'); }
            }}>Confirm Closure / Holiday</Button>
          </div>
          {emPreview && (
            <Badge tone="warning">{emPreview.affected_count} future scheduled lecture(s) will be suspended safely (sessions preserved).</Badge>
          )}
        </Card>
      </div>
    </div>
  );
}
