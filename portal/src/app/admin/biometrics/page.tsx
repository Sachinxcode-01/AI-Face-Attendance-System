'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { ScanFace, ShieldCheck, Trash2, Activity, PauseCircle, PlayCircle, ShieldOff } from 'lucide-react';

export default function AdminBiometricsPage() {
  const [records, setRecords] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [eraseTarget, setEraseTarget] = useState<any | null>(null);
  const [erasing, setErasing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [bioRes, accRes] = await Promise.allSettled([
        api.admin.biometrics.list(),
        api.accuracy.metrics(168),
      ]);
      if (bioRes.status === 'fulfilled') setRecords(bioRes.value?.records || []);
      if (accRes.status === 'fulfilled') setMetrics(accRes.value?.summary || null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load biometric operations.');
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const handleBiometricAction = async (r: any, action: 'suspend' | 'reenable' | 'revoke') => {
    setError('');
    try {
      await api.admin.biometrics.action(r.id, action, `Admin ${action} biometric verification`);
      setNotice(`Biometric profile ${action} completed for ${r.email}.`);
      loadData();
    } catch (err: any) {
      setError(err?.message || `Failed to ${action} biometric profile.`);
    }
  };

  const handleErase = async () => {
    if (!eraseTarget) return;
    setErasing(true);
    setError('');
    try {
      await api.admin.biometrics.eraseUser(eraseTarget.id);
      setNotice(`Biometric profile erased for ${eraseTarget.email}.`);
      setEraseTarget(null);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Failed to erase biometric profile.');
    } finally {
      setErasing(false);
    }
  };

  const enrolledCount = records.filter((r) => r.enrolled).length;
  const filtered = records.filter((r) => {
    const q = search.trim().toLowerCase();
    if (q && !`${r.full_name} ${r.email} ${r.department}`.toLowerCase().includes(q)) return false;
    if (statusFilter === 'enrolled' && !r.enrolled) return false;
    if (statusFilter === 'pending' && r.enrolled) return false;
    return true;
  });

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Biometric Operations"
        title="Biometric Enrolment &amp; Recognition Centre"
        subtitle="Monitor enrolment readiness, consent records, and verification eligibility. Raw embeddings are never exposed; non-biometric QR/manual alternatives remain enabled."
      />

      {error && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Enrolled Profiles" value={String(enrolledCount)} icon={<ScanFace className="h-4 w-4" />} footnote={`Of ${records.length} listed students`} />
        <StatCard label="Verification Success" value={metrics ? `${metrics.successRate}%` : 'â€”'} icon={<ShieldCheck className="h-4 w-4" />} footnote={metrics ? `${metrics.totalAttempts} attempts (7d)` : 'No recent attempts'} />
        <StatCard label="Estimated FAR / FRR" value={metrics ? `${metrics.estimatedFar} / ${metrics.estimatedFrr}` : 'â€”'} icon={<Activity className="h-4 w-4" />} footnote={metrics?.biometricEngine || 'ArcFace buffalo_l'} />
        <StatCard label="Deletion Requests" value={String(records.filter((r) => r.deletion_requested).length)} icon={<Trash2 className="h-4 w-4" />} footnote="Pending privacy review" />
      </div>

      <Card className="mb-4">
        <div className="flex flex-wrap gap-3 text-xs">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student or department..."
            className="flex-1 min-w-[200px] rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white"
          />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="all">All Students</option>
            <option value="enrolled">Enrolled Only</option>
            <option value="pending">Not Enrolled</option>
          </select>
        </div>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="min-w-[640px] w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-faint font-mono uppercase">
                <th className="py-3 px-3">Student</th>
                <th className="py-3 px-3">Department</th>
                <th className="py-3 px-3">Enrolment</th>
                <th className="py-3 px-3">Consent</th>
                <th className="py-3 px-3">Model Version</th>
                <th className="py-3 px-3 text-right">Governance Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.length === 0 ? (
                <tr><td colSpan={6} className="py-8 text-center text-faint">No biometric enrolment records found.</td></tr>
              ) : filtered.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 px-3">
                    <p className="font-semibold text-white">{r.full_name}</p>
                    <p className="text-[11px] text-faint">{r.email}</p>
                  </td>
                  <td className="py-3 px-3">{r.department || 'â€”'}</td>
                  <td className="py-3 px-3"><Badge tone={r.enrolled ? 'success' : 'warning'}>{r.enrolled ? 'Enrolled' : 'Not Enrolled'}</Badge></td>
                  <td className="py-3 px-3"><Badge tone={r.consent_given ? 'success' : 'neutral'}>{r.consent_given ? 'Granted' : 'Pending'}</Badge></td>
                  <td className="py-3 px-3 font-mono">{r.vector_version || 'â€”'}</td>
                  <td className="py-3 px-3 text-right space-x-1">
                    {r.enrolled && (
                      <>
                        <button onClick={() => handleBiometricAction(r, 'suspend')} className="rounded bg-amber-500/10 px-2 py-1 text-amber-300" title="Suspend Verification"><PauseCircle className="h-3.5 w-3.5 inline" /></button>
                        <button onClick={() => handleBiometricAction(r, 'reenable')} className="rounded bg-emerald-500/10 px-2 py-1 text-emerald-300" title="Re-enable Verification"><PlayCircle className="h-3.5 w-3.5 inline" /></button>
                        <button onClick={() => handleBiometricAction(r, 'revoke')} className="rounded bg-white/5 px-2 py-1 text-gray-300" title="Revoke Profile"><ShieldOff className="h-3.5 w-3.5 inline" /></button>
                        <button onClick={() => setEraseTarget(r)} className="rounded bg-red-500/15 px-2.5 py-1 text-red-300 hover:bg-red-500/25">Erase</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={Boolean(eraseTarget)} onClose={() => setEraseTarget(null)} title="Confirm Biometric Erasure">
        {eraseTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-mid">
              Erase the encrypted facial embedding for <strong className="text-white">{eraseTarget.full_name}</strong> ({eraseTarget.email})? They will continue to have non-biometric QR/manual attendance access.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setEraseTarget(null)}>Cancel</Button>
              <Button type="button" variant="danger" loading={erasing} onClick={handleErase}>Confirm Erasure</Button>
            </div>
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
