'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { attendanceCmdApi } from '../api/attendance.api';

interface AnalyticsShortagesPanelProps {
  onError: (msg: string) => void;
}

export function AnalyticsShortagesPanel({ onError }: AnalyticsShortagesPanelProps) {
  const [riskFilter, setRiskFilter] = useState('shortage');
  const [thresholdOverride, setThresholdOverride] = useState('');
  const [data, setData] = useState<any | null>(null);
  const [historical, setHistorical] = useState<any | null>(null);
  const [loading, setLoading] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, hRes] = await Promise.all([
        attendanceCmdApi.shortages({
          risk_level: riskFilter,
          ...(thresholdOverride ? { threshold_override: thresholdOverride } : {}),
        }),
        attendanceCmdApi.historical().catch(() => null),
      ]);
      setData(sRes);
      setHistorical(hRes);
    } catch (err: any) {
      onError(err?.message || 'Failed to load shortage analytics.');
    } finally {
      setLoading(false);
    }
  }, [riskFilter, thresholdOverride, onError]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-display text-sm font-bold text-white">Shortage Monitoring &amp; Recovery Forecasting</h3>
            <p className="text-[11px] text-faint">Deterministic policy-driven threshold calculations (`classesNeeded` &amp; `allowableAbsences`).</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select value={riskFilter} onChange={(e) => setRiskFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white">
              <option value="shortage">Below Threshold Only</option>
              <option value="critical">Critical Shortage</option>
              <option value="at_risk">At Risk &amp; Critical</option>
              <option value="all">All Evaluated Students</option>
            </select>
            <input
              type="number"
              min={1}
              max={100}
              value={thresholdOverride}
              onChange={(e) => setThresholdOverride(e.target.value)}
              placeholder={`Policy (${data?.threshold_percentage ?? 75}%)`}
              className="w-28 rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white"
            />
            <Button type="button" variant="secondary" onClick={loadAnalytics}>Recalculate</Button>
          </div>
        </div>

        {data?.summary && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4 text-xs">
            <div className="rounded-[6px] border border-white/5 bg-[#08080c] p-3">
              <p className="text-faint">Evaluated</p>
              <p className="text-lg font-bold text-white">{data.summary.total_evaluated}</p>
            </div>
            <div className="rounded-[6px] border border-white/5 bg-[#08080c] p-3">
              <p className="text-faint">In Shortage</p>
              <p className="text-lg font-bold text-amber-300">{data.summary.shortage_count}</p>
            </div>
            <div className="rounded-[6px] border border-white/5 bg-[#08080c] p-3">
              <p className="text-faint">Critical</p>
              <p className="text-lg font-bold text-red-300">{data.summary.critical_count}</p>
            </div>
            <div className="rounded-[6px] border border-white/5 bg-[#08080c] p-3">
              <p className="text-faint">Zero Conducted</p>
              <p className="text-lg font-bold text-gray-300">{data.summary.zero_conducted_count}</p>
            </div>
          </div>
        )}

        {loading ? (
          <p className="text-xs text-faint">Computing deterministic risk metrics...</p>
        ) : (
          <div className="space-y-2 text-xs max-h-80 overflow-y-auto">
            {(data?.students || []).length === 0 ? (
              <p className="text-faint">No students match this filter criteria.</p>
            ) : data.students.map((st: any) => (
              <div key={st.student_email} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
                <div>
                  <p className="font-semibold text-white">{st.full_name} <span className="text-faint font-normal">({st.student_id || st.student_email})</span></p>
                  <p className="text-[11px] text-faint">{st.department || 'â€”'} â€¢ Sec {st.section || 'â€”'} â€¢ Sem {st.semester || 'â€”'}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-white">{st.attended}/{st.conducted} ({st.percentage !== null ? `${st.percentage}%` : 'N/A'})</span>
                  <Badge tone={st.risk_level === 'Critical shortage' ? 'danger' : st.eligible ? 'success' : 'warning'}>{st.risk_level}</Badge>
                  {st.classes_needed ? <span className="text-[11px] text-amber-300">Needs +{st.classes_needed} classes</span> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <h4 className="font-display text-sm font-bold text-white mb-3">Subject-Wise Attendance Breakdown</h4>
          <div className="space-y-2 text-xs max-h-60 overflow-y-auto">
            {(data?.subject_breakdown || []).map((s: any) => (
              <div key={s.subject} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
                <span className="text-white">{s.subject}</span>
                <span className="font-mono text-gray-300">{s.attended}/{s.conducted} ({s.percentage !== null ? `${s.percentage}%` : 'N/A'})</span>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h4 className="font-display text-sm font-bold text-white mb-3">Historical Academic-Year Ledger Summary</h4>
          <div className="space-y-2 text-xs max-h-60 overflow-y-auto">
            {(historical?.periods || []).length === 0 ? (
              <p className="text-faint">No historical records bucketed yet.</p>
            ) : historical.periods.map((p: any, idx: number) => (
              <div key={idx} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
                <div>
                  <p className="font-medium text-white">{p.academic_year} â€¢ {p.semester}</p>
                  <p className="text-[11px] text-faint">{p.finalised_records}/{p.total_records} finalised</p>
                </div>
                <span className="font-mono text-accent">{p.rate_pct !== null ? `${p.rate_pct}%` : 'N/A'}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
