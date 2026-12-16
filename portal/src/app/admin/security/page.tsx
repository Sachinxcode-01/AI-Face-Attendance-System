'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { AccountSecurityCard } from '@/components/auth/AccountSecurityCard';
import { Download, ShieldCheck } from 'lucide-react';

export default function AdminSecurityPage() {
  const [logs, setLogs] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any>(null);
  const [status, setStatus] = useState('Under review');
  const [severity, setSeverity] = useState('medium');
  const [assignedTo, setAssignedTo] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showAccountSecurity, setShowAccountSecurity] = useState(false);
  const [filterReady, setFilterReady] = useState(false);
  const logsReqIdRef = useRef(0);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const st = new URLSearchParams(window.location.search).get('status');
      if (st) setStatusFilter(st);
    }
    setFilterReady(true);
  }, []);

  const loadLogs = useCallback(async () => {
    const reqId = ++logsReqIdRef.current;
    try {
      const res = await api.admin.security.logs(statusFilter);
      if (reqId !== logsReqIdRef.current) return;
      setLogs(Array.isArray(res) ? res : []);
    } catch (err: any) {
      if (reqId !== logsReqIdRef.current) return;
      setError(err?.message || 'Failed to load security incidents.');
    }
  }, [statusFilter]);

  useEffect(() => {
    if (!filterReady) return;
    loadLogs();
  }, [filterReady, loadLogs]);

  const handleSave = async () => {
    if (!selected) return;
    try {
      await api.admin.security.updateIncident({
        log_id: selected.id,
        status,
        severity,
        assigned_to: assignedTo,
        resolution_notes: notes,
      });
      setSelected(null);
      setNotice(`Incident updated to ${status}.`);
      loadLogs();
    } catch (err: any) {
      setError(err?.message || 'Failed to update incident.');
    }
  };

  const filtered = logs.filter((l) => {
    if (severityFilter !== 'all' && (l.severity || 'medium') !== severityFilter) return false;
    const q = search.trim().toLowerCase();
    if (q && !`${l.location} ${l.type} ${l.assigned_to || ''} ${l.resolution_notes || ''}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(filtered, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `security_incidents_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Security Operations"
        title="Security Sentinel &amp; Incident Management"
        subtitle="Human-reviewed security incident lifecycle. Failed facial matches never automatically classify individuals as offenders."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setShowAccountSecurity((v) => !v)}>
              <ShieldCheck className="h-4 w-4" /> {showAccountSecurity ? 'Hide My MFA & Account' : 'My MFA & Account'}
            </Button>
            <Button variant="secondary" onClick={handleExport}>
              <Download className="h-4 w-4" /> Export Report
            </Button>
          </div>
        }
      />

      {showAccountSecurity && (
        <div className="mb-6">
          <AccountSecurityCard />
        </div>
      )}

      {error && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

      <Card className="mb-4">
        <div className="flex flex-wrap gap-3 text-xs">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search location, type, or assignee..." className="flex-1 min-w-[200px] rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="Acknowledged">Acknowledged</option>
            <option value="Under review">Under review</option>
            <option value="Investigating">Investigating</option>
            <option value="Escalated">Escalated</option>
            <option value="Resolved">Resolved</option>
            <option value="False positive">False positive</option>
          </select>
          <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="all">All Severities</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
        </div>
      </Card>

      <Card>
        <div className="space-y-3 text-xs">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-faint">No security incidents match current filters.</p>
          ) : filtered.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-white/5 bg-white/[0.02] p-3">
              <div>
                <p className="font-semibold text-white">{l.location} â€¢ <span className="uppercase text-faint">{l.type}</span> <Badge className="ml-1" tone="neutral">{l.severity || 'medium'}</Badge></p>
                <p className="text-[11px] text-faint">{new Date(l.timestamp).toLocaleString()} {l.assigned_to ? `â€¢ Assigned: ${l.assigned_to}` : ''}</p>
                {l.resolution_notes && <p className="mt-1 text-gray-300">{l.resolution_notes}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={l.status === 'Resolved' || l.status === 'False positive' ? 'success' : 'danger'}>{l.status}</Badge>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSelected(l);
                    setStatus(l.status || 'Under review');
                    setSeverity(l.severity || 'medium');
                    setAssignedTo(l.assigned_to || '');
                    setNotes(l.resolution_notes || '');
                  }}
                >
                  Review
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Incident Investigation">
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="Active">Active</option>
              <option value="Acknowledged">Acknowledged</option>
              <option value="Under review">Under review</option>
              <option value="Investigating">Investigating</option>
              <option value="Escalated">Escalated</option>
              <option value="Resolved">Resolved</option>
              <option value="False positive">False positive</option>
              <option value="Closed">Closed</option>
            </select>
            <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
          <input placeholder="Assign Reviewer Email" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <textarea rows={3} placeholder="Investigation Notes" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSelected(null)}>Cancel</Button>
            <Button onClick={handleSave}>Save</Button>
          </div>
        </div>
      </Modal>
    </DashboardLayout>
  );
}
