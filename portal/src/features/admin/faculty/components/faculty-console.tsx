'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { FacultyDashboardPanel } from './faculty-dashboard';
import { AssignmentsPanel } from './assignments-panel';
import { SubstitutesTransfersPanel } from './substitutes-transfers-panel';
import { FacultyHistoryModal } from './faculty-history-modal';
import { facultyApi } from '../api/faculty.api';

export type FacultyTab =
  | 'faculty'
  | 'parents'
  | 'workload_dashboard'
  | 'assignments'
  | 'substitutes';

interface Props {
  activeTab: FacultyTab;
  onTabChange: (tab: FacultyTab) => void;
  facCount: number;
  parCount: number;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  inspectedFacultyId: string | null;
  onInspectFaculty: (id: string | null) => void;
  children: React.ReactNode;
}

export function FacultyConsole({
  activeTab,
  onTabChange,
  facCount,
  parCount,
  onNotice,
  onError,
  inspectedFacultyId,
  onInspectFaculty,
  children,
}: Props) {
  const [metrics, setMetrics] = useState<Record<string, any>>({});
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [dashLoading, setDashLoading] = useState(false);
  const [metricsError, setMetricsError] = useState('');
  const [conflictsError, setConflictsError] = useState('');
  const dashReqIdRef = useRef(0);

  const loadDashboard = useCallback(async () => {
    const reqId = ++dashReqIdRef.current;
    setDashLoading(true);
    setMetricsError('');
    setConflictsError('');
    try {
      const [dRes, cRes] = await Promise.allSettled([
          facultyApi.dashboard(),
          facultyApi.conflicts(),
        ]);
      if (reqId !== dashReqIdRef.current) return;
      if (dRes.status === 'fulfilled') {
        setMetrics(dRes.value?.metrics || {});
      } else {
        setMetrics({});
        setMetricsError((dRes.reason as any)?.message || 'Failed to load faculty workload metrics.');
      }
      if (cRes.status === 'fulfilled') {
        setConflicts(cRes.value?.conflicts || []);
      } else {
        setConflicts([]);
        setConflictsError((cRes.reason as any)?.message || 'Failed to run faculty conflict scan.');
      }
    } finally {
      if (reqId === dashReqIdRef.current) setDashLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!['faculty', 'parents'].includes(activeTab)) loadDashboard();
    return () => {
      dashReqIdRef.current += 1;
    };
  }, [activeTab, loadDashboard]);

  const TABS: Array<{ id: FacultyTab; label: string }> = [
    { id: 'faculty', label: `Faculty (${facCount})` },
    { id: 'parents', label: `Parents & Guardians (${parCount})` },
    { id: 'workload_dashboard', label: 'Workload & Conflicts' },
    { id: 'assignments', label: 'Assignments & Offerings' },
    { id: 'substitutes', label: 'Substitutes, Dept & Policies' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTabChange(t.id)}
            className={`rounded-[6px] px-3 py-1.5 text-xs font-medium transition ${activeTab === t.id
                ? 'bg-accent/20 text-accent border border-accent/40'
                : 'bg-white/5 text-faint hover:bg-white/10 hover:text-white'
              }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {['faculty', 'parents'].includes(activeTab) && children}
      {activeTab === 'workload_dashboard' && (
        <FacultyDashboardPanel
          metrics={metrics}
          conflicts={conflicts}
          loading={dashLoading}
          metricsError={metricsError}
          conflictsError={conflictsError}
          onRefresh={loadDashboard}
          onNavigateTab={onTabChange}
          onError={onError}
        />
      )}
      {activeTab === 'assignments' && (
        <AssignmentsPanel
          onNotice={onNotice}
          onError={onError}
          onRefreshDashboard={loadDashboard}
          onInspectFaculty={(fid) => onInspectFaculty(fid)}
        />
      )}
      {activeTab === 'substitutes' && (
        <SubstitutesTransfersPanel
          onNotice={onNotice}
          onError={onError}
          onRefreshDashboard={loadDashboard}
        />
      )}

      <FacultyHistoryModal facultyId={inspectedFacultyId} onClose={() => onInspectFaculty(null)} />
    </div>
  );
}
