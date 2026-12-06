'use client';

import React from 'react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Download, RefreshCw } from 'lucide-react';
import { facultyApi } from '../api/faculty.api';

interface Props {
  metrics: Record<string, any>;
  conflicts: any[];
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: string) => void;
}

export function FacultyDashboardPanel({ metrics, conflicts, loading, onRefresh, onNavigateTab }: Props) {
  const cards = [
    { label: 'Active Faculty', value: metrics.total_active_faculty ?? 0, tab: 'faculty' },
    { label: 'With Assignments', value: metrics.faculty_with_assignments ?? 0, tab: 'assignments', tone: 'text-emerald-300' },
    { label: 'Without Assignments', value: metrics.faculty_without_assignments ?? 0, tab: 'assignments', tone: 'text-amber-300' },
    { label: 'Total Scheduled Hrs', value: `${metrics.total_scheduled_hours ?? 0}h`, tab: 'assignments', tone: 'text-accent' },
    { label: 'Avg Weekly Hours', value: `${metrics.avg_scheduled_hours ?? 0}h`, tab: 'assignments' },
    { label: 'Over Workload Limit', value: metrics.over_workload_limit ?? 0, tab: 'substitutes', tone: 'text-red-300' },
    { label: 'Under Min Threshold', value: metrics.under_workload_minimum ?? 0, tab: 'assignments' },
    { label: 'Unassigned Offerings', value: metrics.unassigned_offerings ?? 0, tab: 'assignments', tone: 'text-amber-300' },
    { label: 'Pending Substitutions', value: metrics.pending_substitutions ?? 0, tab: 'substitutes' },
    { label: 'Detected Conflicts', value: metrics.assignment_conflicts ?? 0, tab: 'workload_dashboard', tone: 'text-red-300' },
    { label: 'Pending HOD Appts', value: metrics.pending_department_appointments ?? 0, tab: 'responsibilities' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-faint">Click any metric card to jump to that workflow. Reports export live workload and assignment ledgers.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => facultyApi.exportReport('workload')}>
            <Download className="h-3.5 w-3.5" /> Workload Report CSV
          </Button>
          <Button variant="secondary" onClick={() => facultyApi.exportReport('assignments')}>
            <Download className="h-3.5 w-3.5" /> Assignments CSV
          </Button>
          <Button variant="secondary" onClick={onRefresh} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => onNavigateTab(c.tab)}
            className="rounded-2xl border border-white/10 bg-[#101016] p-3.5 text-left transition hover:border-white/25 hover:bg-white/[0.04]"
          >
            <p className="text-[11px] uppercase tracking-wide text-faint">{c.label}</p>
            <p className={`mt-1 text-xl font-bold ${c.tone || 'text-white'}`}>{loading ? '…' : c.value}</p>
          </button>
        ))}
      </div>

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Deterministic Workload &amp; Scheduling Conflict Scanner</h3>
            <p className="text-xs text-faint">Checks double-booking, unavailable windows, max weekly/daily hour breaches, and overlapping substitutions.</p>
          </div>
          <Badge tone={conflicts.length === 0 ? 'success' : 'danger'}>{conflicts.length} conflict(s)</Badge>
        </div>
        {conflicts.length === 0 ? (
          <p className="text-xs text-emerald-300">No faculty workload or scheduling conflicts detected.</p>
        ) : (
          <div className="max-h-60 space-y-2 overflow-y-auto text-xs">
            {conflicts.slice(0, 25).map((c, idx) => (
              <div key={idx} className="rounded-xl border border-white/10 bg-[#08080c] px-3 py-2">
                <Badge tone={c.severity === 'high' ? 'danger' : 'warning'}>{c.category}</Badge>
                <span className="ml-2 font-semibold text-white">{c.faculty_email}</span>
                <p className="mt-1 text-faint">{c.detail}</p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
