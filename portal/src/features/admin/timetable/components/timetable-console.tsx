'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { TimetableDashboardPanel } from './timetable-dashboard';
import { SchedulerBoard } from './scheduler-board';
import { SolverStudioPanel } from './solver-studio-panel';
import { SlotsConflictsVersionsPanel } from './slots-conflicts-versions-panel';
import { timetableApi } from '../api/timetable.api';
import { HierarchySelection } from '@/features/admin/academics/components/dependent-selectors';
import { HierarchyOptionsData } from '@/features/admin/academics/types/academic.types';

interface Props {
  hierarchy: HierarchySelection;
  opts: HierarchyOptionsData;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

type TimetableSubTab = 'dashboard' | 'board' | 'solver' | 'versions' | 'slots';

export function TimetableConsole({ hierarchy, opts, onNotice, onError }: Props) {
  const [subTab, setSubTab] = useState<TimetableSubTab>('board');
  const [metrics, setMetrics] = useState<Record<string, any>>({});
  const [analytics, setAnalytics] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(false);

  const loadDash = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, aRes] = await Promise.all([
        timetableApi.dashboard().catch(() => ({ metrics: {} })),
        timetableApi.analytics().catch(() => ({ analytics: {} })),
      ]);
      setMetrics(dRes?.metrics || {});
      setAnalytics(aRes?.analytics || {});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadDash(); }, [loadDash]);

  const TABS: Array<{ id: TimetableSubTab; label: string }> = [
    { id: 'board', label: 'Scheduler & Drag-Drop Board' },
    { id: 'dashboard', label: 'Control Centre & Emergency' },
    { id: 'solver', label: 'Auto-Generation Solver' },
    { id: 'versions', label: 'Conflicts, Versions & Import' },
    { id: 'slots', label: 'Time Slots Configuration' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-[6px] border px-3 py-1.5 text-xs font-medium transition ${
              subTab === t.id
                ? 'border-accent/40 bg-accent/20 text-accent'
                : 'border-white/10 bg-white/5 text-faint hover:bg-white/10 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'dashboard' && (
        <TimetableDashboardPanel
          metrics={metrics}
          analytics={analytics}
          loading={loading}
          onRefresh={loadDash}
          onNavigateTab={(t) => setSubTab(t as TimetableSubTab)}
          onNotice={onNotice}
          onError={onError}
        />
      )}

      {subTab === 'board' && (
        <SchedulerBoard
          hierarchy={hierarchy}
          opts={opts}
          onNotice={onNotice}
          onError={onError}
          onRefreshDashboard={loadDash}
        />
      )}

      {subTab === 'solver' && (
        <SolverStudioPanel
          hierarchy={hierarchy}
          onNotice={onNotice}
          onError={onError}
          onDraftSaved={() => { loadDash(); setSubTab('board'); }}
        />
      )}

      {(subTab === 'versions' || subTab === 'slots') && (
        <SlotsConflictsVersionsPanel
          hierarchy={hierarchy}
          onNotice={onNotice}
          onError={onError}
          onRefreshDashboard={loadDash}
        />
      )}
    </div>
  );
}
