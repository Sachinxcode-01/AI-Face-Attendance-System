'use client';

import React from 'react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { AcademicValidationIssue } from '../types/academic.types';
import { RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';

interface Props {
  counts: Record<string, number>;
  issues: AcademicValidationIssue[];
  loading: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: string) => void;
}

const KPI_CARDS = [
  { key: 'active_campuses', label: 'Campuses', tab: 'campuses_rooms' },
  { key: 'active_departments', label: 'Departments', tab: 'depts_programmes' },
  { key: 'active_programmes', label: 'Programmes', tab: 'depts_programmes' },
  { key: 'published_curricula', label: 'Published Curricula', tab: 'curricula_subjects' },
  { key: 'active_subjects', label: 'Subjects', tab: 'curricula_subjects' },
  { key: 'active_offerings', label: 'Active Offerings', tab: 'sections_offerings' },
  { key: 'active_sections', label: 'Active Sections', tab: 'sections_offerings' },
  { key: 'available_classrooms', label: 'Available Rooms', tab: 'campuses_rooms' },
  { key: 'active_years', label: 'Active Years', tab: 'years_terms' },
  { key: 'active_terms', label: 'Active Terms', tab: 'years_terms' },
  { key: 'active_cohorts', label: 'Cohorts', tab: 'years_terms' },
  { key: 'holidays', label: 'Holidays', tab: 'calendar_holidays' },
];

export function AcademicDashboardPanel({ counts, issues, loading, onRefresh, onNavigateTab }: Props) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-faint">Authoritative institutional academic hierarchy metrics &amp; integrity checks.</p>
        <Button variant="secondary" onClick={onRefresh} loading={loading}>
          <RefreshCw className="h-3.5 w-3.5" /> Revalidate Structure
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {KPI_CARDS.map((k) => (
          <button
            key={k.key}
            type="button"
            onClick={() => onNavigateTab(k.tab)}
            className="rounded-[8px] border border-white/10 bg-[#101016] p-3 text-left transition hover:border-accent/40 hover:bg-white/[0.04]"
          >
            <p className="text-[11px] font-mono uppercase tracking-wider text-faint">{k.label}</p>
            <p className="mt-1 font-display text-2xl font-bold text-white">{counts?.[k.key] ?? 0}</p>
          </button>
        ))}
      </div>

      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-white">
            {issues.length > 0 ? <AlertTriangle className="h-4 w-4 text-amber-400" /> : <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
            Academic Configuration Validation Centre ({issues.length} issue{issues.length === 1 ? '' : 's'})
          </h3>
          <Badge tone={issues.length === 0 ? 'success' : 'warning'}>
            {issues.length === 0 ? 'All Healthy' : 'Needs Review'}
          </Badge>
        </div>

        {issues.length === 0 ? (
          <p className="text-xs text-faint py-2">No orphaned offerings, unassigned faculty, or room conflicts detected across active academic entities.</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
            {issues.map((issue) => (
              <div key={issue.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge tone={issue.severity === 'critical' ? 'danger' : 'warning'}>{issue.severity}</Badge>
                    <span className="font-semibold text-white">{issue.title}</span>
                  </div>
                  <p className="mt-1 text-faint">{issue.detail}</p>
                </div>
                <Button variant="ghost" onClick={() => onNavigateTab(issue.target_tab === 'offerings' || issue.target_tab === 'sections' ? 'sections_offerings' : issue.target_tab === 'subjects' ? 'curricula_subjects' : issue.target_tab)}>
                  Inspect &amp; Fix
                </Button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
