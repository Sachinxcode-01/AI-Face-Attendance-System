'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { BarChart3, AlertTriangle, Download, Activity, FileSpreadsheet, Trash2 } from 'lucide-react';

export default function AdminAnalyticsReportsPage() {
  const [summary, setSummary] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [risk, setRisk] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [jobsError, setJobsError] = useState('');
  const [category, setCategory] = useState('student_attendance');
  const [format, setFormat] = useState<'csv' | 'excel' | 'json'>('csv');
  const [generating, setGenerating] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setJobsError('');
    try {
      const [s, h, r, j] = await Promise.all([
        api.admin.principalSummary(),
        api.admin.healthScore(),
        api.admin.riskCritical(),
        api.admin.reports.jobs().catch((err: any) => ({ __error: err?.message || 'Failed to load generated reports.' })),
      ]);
      setSummary(s);
      setHealth(h);
      setRisk(r);
      if (j && '__error' in j) {
        setJobs([]);
        setJobsError(j.__error);
      } else {
        setJobs(j?.jobs || []);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load institutional analytics.');
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const handleGenerateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    setError('');
    try {
      const res = await api.admin.reports.generate({ category, format });
      setNotice(`Report generated (${res.job?.record_count ?? 0} rows).`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to generate report.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Institutional Intelligence"
        title="Analytics, Early Warning &amp; Report Centre"
        subtitle="Verified attendance distributions, department comparisons, shortage risk monitoring, and institutional report generation."
        actions={
          <Button variant="secondary" onClick={() => api.admin.exportStudentsCsv()}>
            <Download className="h-4 w-4" /> Export Student Roster CSV
          </Button>
        }
      />

      {error && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Institutional Health" value={health ? `${health.health_score}/100` : 'â€”'} icon={<Activity className="h-4 w-4" />} />
        <StatCard label="Overall Attendance" value={summary ? `${summary.institution_attendance}%` : 'â€”'} icon={<BarChart3 className="h-4 w-4" />} />
        <StatCard label="Critical (<60%)" value={String(risk?.below_60?.length ?? 0)} icon={<AlertTriangle className="h-4 w-4" />} accent="text-red-400" />
        <StatCard label="Warning (<75%)" value={String(risk?.below_75?.length ?? 0)} icon={<AlertTriangle className="h-4 w-4" />} accent="text-amber-400" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Department Attendance Comparison</h3>
          <div className="space-y-3 text-xs">
            {Object.entries(summary?.department_comparison || {}).map(([dept, rate]: [string, any]) => (
              <div key={dept} className="space-y-1">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-white font-semibold min-w-0 truncate">{dept}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-accent">{rate}%</span>
                    <button onClick={() => api.admin.exportDepartmentReport(dept, 'csv')} className="rounded bg-white/5 px-2 py-0.5 text-[10px] text-gray-300 hover:bg-white/10">CSV</button>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                  <div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, Number(rate) || 0)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h3 className="font-display text-sm font-bold text-white mb-3">Early Warning Shortage Students</h3>
          <div className="space-y-2 text-xs max-h-72 overflow-y-auto">
            {[...(risk?.below_60 || []), ...(risk?.below_75 || [])].slice(0, 25).map((s: any, i: number) => (
              <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-2.5">
                <div className="min-w-0">
                  <p className="font-semibold text-white truncate">{s.name}</p>
                  <p className="text-[11px] text-faint">{s.student_id} â€¢ {s.absences} absences</p>
                </div>
                <Badge className="shrink-0" tone={s.risk === 'Critical' ? 'danger' : 'warning'}>{s.attendance}%</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Report Management Centre */}
      <Card>
        <h3 className="font-display text-sm font-bold text-white mb-3 flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-accent" /> Institutional Report Centre
        </h3>
        <form onSubmit={handleGenerateReport} className="flex flex-wrap gap-3 mb-4 text-xs">
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="student_attendance">Student Attendance</option>
            <option value="attendance_shortage">Attendance Shortage</option>
            <option value="approved_leave">Approved Leave</option>
            <option value="attendance_disputes">Attendance Disputes</option>
            <option value="device_activity">Device Activity</option>
            <option value="security_incidents">Security Incidents</option>
          </select>
          <select value={format} onChange={(e) => setFormat(e.target.value as any)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="csv">CSV</option>
            <option value="excel">Excel (.xls)</option>
            <option value="json">JSON</option>
          </select>
          <Button type="submit" loading={generating}>Generate Report</Button>
        </form>
        <div className="space-y-2 text-xs">
          {jobsError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-red-500/30 bg-red-500/10 p-3 text-red-300">
              <span>{jobsError}</span>
              <Button variant="secondary" onClick={loadData}>Retry</Button>
            </div>
          ) : jobs.length === 0 ? <p className="text-faint">No generated reports yet.</p> : jobs.map((j) => (
            <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-2.5">
              <div>
                <p className="font-semibold text-white capitalize">{String(j.category).replace(/_/g, ' ')}</p>
                <p className="text-[11px] text-faint">{j.record_count} row(s) â€¢ {j.format.toUpperCase()} â€¢ {new Date(j.created_at).toLocaleString()}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={j.status === 'completed' ? 'success' : 'warning'}>{j.status}</Badge>
                <button onClick={() => api.admin.reports.download(j.id, j.format)} className="rounded bg-white/5 px-2.5 py-1 text-accent hover:bg-white/10"><Download className="h-3.5 w-3.5 inline mr-1" />Download</button>
                <button
                  onClick={async () => {
                    setError('');
                    try {
                      await api.admin.reports.remove(j.id);
                      setNotice('Report removed.');
                      loadData();
                    } catch (err: any) {
                      setError(err?.message || 'Failed to delete report.');
                    }
                  }}
                  className="rounded bg-red-500/10 p-1 text-red-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </DashboardLayout>
  );
}
