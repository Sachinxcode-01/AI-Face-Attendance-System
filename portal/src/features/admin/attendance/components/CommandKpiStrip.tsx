'use client';

import React from 'react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Radio, RefreshCw } from 'lucide-react';

interface CommandKpiStripProps {
  dashboard: any;
  isLiveConnected: boolean;
  onRefresh: () => void;
  lastPulse?: string | null;
}

export function CommandKpiStrip({ dashboard, isLiveConnected, onRefresh, lastPulse }: CommandKpiStripProps) {
  const k = dashboard?.kpis || {};
  const src = dashboard?.by_source || {};

  const cards = [
    {
      label: 'Live Active Classes',
      value: k.active_sessions ?? 'â€”',
      sub: `${k.scheduled_ready_sessions ?? 0} scheduled â€¢ ${k.awaiting_review_sessions ?? 0} awaiting review`,
      tone: 'text-emerald-300',
    },
    {
      label: "Today's Attendance Rate",
      value: k.today_rate_pct !== null && k.today_rate_pct !== undefined ? `${k.today_rate_pct}%` : 'â€”',
      sub: `${k.today_attended ?? 0}/${k.today_conducted ?? 0} conducted â€¢ ${k.today_late ?? 0} late`,
      tone: 'text-white',
    },
    {
      label: 'Institutional Overall',
      value: k.overall_rate_pct !== null && k.overall_rate_pct !== undefined ? `${k.overall_rate_pct}%` : 'â€”',
      sub: `${k.overall_attended ?? 0}/${k.overall_conducted ?? 0} across ${k.total_students ?? 0} students`,
      tone: 'text-accent',
    },
    {
      label: 'Shortage Students',
      value: k.shortage_students_count ?? 0,
      sub: `${k.critical_shortage_count ?? 0} critical â€¢ Policy >= ${dashboard?.policy?.minPercentage ?? 75}%`,
      tone: (k.shortage_students_count ?? 0) > 0 ? 'text-amber-300' : 'text-white',
    },
    {
      label: 'Governance Queue',
      value: (k.open_anomalies_count ?? 0) + (k.pending_reconciliations_count ?? 0) + (k.open_disputes_count ?? 0),
      sub: `${k.open_anomalies_count ?? 0} anomalies â€¢ ${k.pending_reconciliations_count ?? 0} reconcile â€¢ ${k.active_locks_count ?? 0} locks`,
      tone: (k.open_anomalies_count ?? 0) > 0 ? 'text-red-300' : 'text-white',
    },
  ];

  return (
    <div className="space-y-3 mb-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={isLiveConnected ? 'success' : 'neutral'}>
            <Radio className="h-3 w-3 inline mr-1" />
            {isLiveConnected ? 'WebSocket Live Sync Active' : 'Adaptive Polling Sync'}
          </Badge>
          {lastPulse && <span className="text-[11px] text-faint">Last event: {lastPulse}</span>}
          <span className="text-[11px] text-faint hidden md:inline">
            Sources: Face ({src.face ?? 0}) â€¢ QR ({src.qr ?? 0}) â€¢ Manual ({src.manual ?? 0}) â€¢ Bulk ({src.bulk ?? 0}) â€¢ Import ({src.import ?? 0})
          </span>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-gray-200 hover:bg-white/10"
        >
          <RefreshCw className="h-3 w-3" /> Refresh Command Data
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {cards.map((c) => (
          <Card key={c.label}>
            <p className="text-[11px] uppercase tracking-wider text-faint">{c.label}</p>
            <p className={`mt-1 font-display text-2xl font-bold ${c.tone}`}>{c.value}</p>
            <p className="mt-1 text-[11px] text-faint">{c.sub}</p>
          </Card>
        ))}
      </div>
    </div>
  );
}
