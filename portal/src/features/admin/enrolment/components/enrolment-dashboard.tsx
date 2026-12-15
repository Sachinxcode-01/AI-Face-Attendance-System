'use client';

import React from 'react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { RefreshCw } from 'lucide-react';
import { EnrolmentDashboardMetrics } from '../types/enrolment.types';

interface Props {
  metrics: EnrolmentDashboardMetrics;
  issues: any[];
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: string) => void;
}

export function EnrolmentDashboardPanel({ metrics, issues, loading, onRefresh, onNavigateTab }: Props) {
  const cards: Array<{ label: string; value: string | number; tab: string; tone?: string }> = [
    { label: 'Total Admitted', value: metrics.total_admitted ?? 0, tab: 'admissions' },
    { label: 'Pending Admissions', value: metrics.pending_admissions ?? 0, tab: 'admissions', tone: 'text-amber-300' },
    { label: 'Active Enrolments', value: metrics.active_enrolments ?? 0, tab: 'enrolments', tone: 'text-emerald-300' },
    { label: 'Pending Enrolments', value: metrics.pending_enrolments ?? 0, tab: 'enrolments' },
    { label: 'Without Section', value: metrics.without_section ?? 0, tab: 'enrolments', tone: 'text-amber-300' },
    { label: 'Repeat Enrolments', value: metrics.repeat_enrolments ?? 0, tab: 'transfers_progression' },
    { label: 'Pending Transfers', value: metrics.pending_transfers ?? 0, tab: 'transfers_progression' },
    { label: 'Active Holds', value: metrics.active_holds ?? 0, tab: 'holds_completion', tone: 'text-red-300' },
    { label: 'Withdrawn', value: metrics.withdrawn_enrolments ?? 0, tab: 'holds_completion' },
    { label: 'Completed / Graduated', value: metrics.completed_programmes ?? 0, tab: 'holds_completion', tone: 'text-indigo-300' },
    { label: 'Archived Enrolments', value: metrics.archived_enrolments ?? 0, tab: 'enrolments' },
    { label: 'Capacity Utilisation', value: `${metrics.capacity_utilisation_pct ?? 0}%`, tab: 'enrolments', tone: 'text-accent' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-faint">Click any metric card to open the corresponding operational queue.</p>
        <Button variant="secondary" onClick={onRefresh} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => onNavigateTab(c.tab)}
            className="rounded-[8px] border border-white/10 bg-[#101016] p-3.5 text-left transition hover:border-white/25 hover:bg-white/[0.04]"
          >
            <p className="text-[11px] uppercase tracking-wide text-faint">{c.label}</p>
            <p className={`mt-1 text-xl font-bold ${c.tone || 'text-white'}`}>{loading ? 'â€¦' : c.value}</p>
          </button>
        ))}
      </div>

      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">Academic Data Quality Validation</h3>
            <p className="text-xs text-faint">Non-destructive scan for duplicate active enrolments, missing sections, or missing roll numbers.</p>
          </div>
          <Badge tone={issues.length === 0 ? 'success' : 'warning'}>{issues.length} issue(s)</Badge>
        </div>
        {issues.length === 0 ? (
          <p className="text-xs text-emerald-300">No academic data quality inconsistencies detected.</p>
        ) : (
          <div className="max-h-60 space-y-2 overflow-y-auto text-xs">
            {issues.slice(0, 20).map((iss, idx) => (
              <div key={idx} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2">
                <div>
                  <Badge tone={iss.severity === 'high' ? 'danger' : 'warning'}>{iss.category}</Badge>
                  <span className="ml-2 text-white">{iss.student_email}</span>
                  <p className="mt-1 text-faint">{iss.detail}</p>
                </div>
                <Button variant="secondary" onClick={() => onNavigateTab('enrolments')}>Inspect</Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
