'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { EnrolmentDashboardPanel } from './enrolment-dashboard';
import { AdmissionsPanel } from './admissions-panel';
import { EnrolmentsPanel } from './enrolments-panel';
import { IdentifiersPanel } from './identifiers-panel';
import { TransfersProgressionPanel } from './transfers-progression-panel';
import { HoldsCompletionPanel } from './holds-completion-panel';
import { StudentAcademicHistoryModal } from './student-history-modal';
import { enrolmentApi } from '../api/enrolment.api';
import { EnrolmentDashboardMetrics } from '../types/enrolment.types';

export type EnrolmentTab =
  | 'registry'
  | 'overview'
  | 'admissions'
  | 'enrolments'
  | 'identifiers'
  | 'transfers_progression'
  | 'holds_completion';

interface Props {
  activeTab: EnrolmentTab;
  onTabChange: (tab: EnrolmentTab) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
  registryContent: React.ReactNode;
  inspectedStudentId: string | null;
  onInspectStudent: (id: string | null) => void;
}

const DEFAULT_METRICS: EnrolmentDashboardMetrics = {
  total_admitted: 0,
  pending_admissions: 0,
  active_enrolments: 0,
  pending_enrolments: 0,
  without_section: 0,
  repeat_enrolments: 0,
  pending_transfers: 0,
  active_holds: 0,
  withdrawn_enrolments: 0,
  completed_programmes: 0,
  archived_enrolments: 0,
  capacity_utilisation_pct: 0,
};

export function EnrolmentConsole({
  activeTab,
  onTabChange,
  onNotice,
  onError,
  registryContent,
  inspectedStudentId,
  onInspectStudent,
}: Props) {
  const [metrics, setMetrics] = useState<EnrolmentDashboardMetrics>(DEFAULT_METRICS);
  const [issues, setIssues] = useState<any[]>([]);
  const [dashLoading, setDashLoading] = useState(false);

  const loadDashboard = useCallback(async () => {
    setDashLoading(true);
    try {
      const [dRes, vRes] = await Promise.all([
        enrolmentApi.dashboard().catch(() => ({ metrics: DEFAULT_METRICS })),
        enrolmentApi.validation().catch(() => ({ issues: [] })),
      ]);
      if (dRes?.metrics) setMetrics(dRes.metrics);
      setIssues(vRes?.issues || []);
    } finally {
      setDashLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'registry') loadDashboard();
  }, [activeTab, loadDashboard]);

  const TABS: Array<{ id: EnrolmentTab; label: string }> = [
    { id: 'registry', label: 'Student Registry' },
    { id: 'overview', label: 'Lifecycle Overview' },
    { id: 'admissions', label: 'Admissions' },
    { id: 'enrolments', label: 'Enrolments & Subjects' },
    { id: 'identifiers', label: 'Identifiers & Roll Nos' },
    { id: 'transfers_progression', label: 'Transfers & Progression' },
    { id: 'holds_completion', label: 'Holds, Exit & Completion' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTabChange(t.id)}
            className={`rounded-[6px] px-3 py-1.5 text-xs font-medium transition ${
              activeTab === t.id
                ? 'bg-accent/20 text-accent border border-accent/40'
                : 'bg-white/5 text-faint hover:bg-white/10 hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'registry' && registryContent}
      {activeTab === 'overview' && (
        <EnrolmentDashboardPanel
          metrics={metrics}
          issues={issues}
          loading={dashLoading}
          onRefresh={loadDashboard}
          onNavigateTab={(t) => onTabChange(t as EnrolmentTab)}
        />
      )}
      {activeTab === 'admissions' && (
        <AdmissionsPanel onNotice={onNotice} onError={onError} onRefreshDashboard={loadDashboard} />
      )}
      {activeTab === 'enrolments' && (
        <EnrolmentsPanel
          onNotice={onNotice}
          onError={onError}
          onRefreshDashboard={loadDashboard}
          onInspectStudent={(sid) => onInspectStudent(sid)}
        />
      )}
      {activeTab === 'identifiers' && <IdentifiersPanel onNotice={onNotice} onError={onError} />}
      {activeTab === 'transfers_progression' && (
        <TransfersProgressionPanel onNotice={onNotice} onError={onError} onRefreshDashboard={loadDashboard} />
      )}
      {activeTab === 'holds_completion' && (
        <HoldsCompletionPanel onNotice={onNotice} onError={onError} onRefreshDashboard={loadDashboard} />
      )}

      <StudentAcademicHistoryModal studentId={inspectedStudentId} onClose={() => onInspectStudent(null)} />
    </div>
  );
}
