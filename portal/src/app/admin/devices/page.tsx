'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { api } from '@/lib/api';
import { Cpu, Plus, KeyRound, Pencil, Wifi, ShieldOff, Archive, CheckCircle2 } from 'lucide-react';

export default function AdminDevicesPage() {
  const [devices, setDevices] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ device_id: '', name: '', device_type: 'kiosk', campus: 'Main Campus', classroom: '' });
  const [editing, setEditing] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({ name: '', campus: '', classroom: '', software_version: '' });
  const [connectivityResult, setConnectivityResult] = useState<any | null>(null);
  const [secretBanner, setSecretBanner] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const st = new URLSearchParams(window.location.search).get('status');
      if (st) setStatusFilter(st);
    }
  }, []);

  const loadDevices = useCallback(async () => {
    try {
      const res = await api.admin.devices.list();
      setDevices(res?.devices || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load devices.');
    }
  }, []);

  useEffect(() => { loadDevices(); }, [loadDevices]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.admin.devices.register(form);
      setSecretBanner(`Device ${form.device_id} registered. One-time secret: ${res.device_secret}`);
      setShowAdd(false);
      setForm({ device_id: '', name: '', device_type: 'kiosk', campus: 'Main Campus', classroom: '' });
      loadDevices();
    } catch (err: any) {
      setError(err?.message || 'Failed to register device.');
    }
  };

  const handleRotate = async (id: string, devId: string) => {
    try {
      const res = await api.admin.devices.rotateCredential(id);
      setSecretBanner(`Rotated secret for ${devId}: ${res.device_secret}`);
    } catch (err: any) {
      setError(err?.message || 'Failed to rotate credential.');
    }
  };

  const handleTestConnectivity = async (d: any) => {
    setError('');
    try {
      const res = await api.admin.devices.connectivity(d.id);
      setConnectivityResult(res);
    } catch (err: any) {
      setError(err?.message || 'Connectivity check failed.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    try {
      await api.admin.devices.update(editing.id, editForm);
      setNotice(`Updated device ${editing.device_id}.`);
      setEditing(null);
      loadDevices();
    } catch (err: any) {
      setError(err?.message || 'Failed to update device.');
    }
  };

  const filtered = devices.filter((d) => {
    const q = search.trim().toLowerCase();
    if (q && !`${d.name} ${d.device_id} ${d.campus} ${d.classroom}`.toLowerCase().includes(q)) return false;
    if (statusFilter === 'offline') {
      const hb = d.last_heartbeat ? Date.now() - new Date(d.last_heartbeat).getTime() : Infinity;
      return d.status !== 'active' || hb >= 5 * 60 * 1000;
    }
    if (statusFilter !== 'all' && d.status !== statusFilter) return false;
    return true;
  });

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Hardware Fleet"
        title="Campus Device Management"
        subtitle="Register attendance terminals, kiosks, and cameras with scoped credentials, genuine heartbeat telemetry, and lifecycle controls."
        actions={<Button onClick={() => setShowAdd(true)}><Plus className="h-4 w-4" /> Register Device</Button>}
      />

      {error && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
      {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}
      {secretBanner && <div className="mb-4 rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-4 py-3 font-mono text-xs text-amber-200 break-all">{secretBanner}</div>}

      <Card className="mb-4">
        <div className="flex flex-wrap gap-3 text-xs">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search device ID, name, campus, or room..." className="flex-1 min-w-[200px] rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="all">All Devices</option>
            <option value="active">Active</option>
            <option value="offline">Offline / No Heartbeat</option>
            <option value="suspended">Suspended</option>
            <option value="revoked">Revoked</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="min-w-[680px] w-full text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-faint font-mono uppercase">
                <th className="py-3 px-3">Device</th>
                <th className="py-3 px-3">Type</th>
                <th className="py-3 px-3">Campus / Room</th>
                <th className="py-3 px-3">Last Heartbeat</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filtered.length === 0 ? (
                <tr><td colSpan={6} className="py-8 text-center text-faint">No matching campus devices found.</td></tr>
              ) : filtered.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 px-3">
                    <p className="font-semibold text-white flex items-center gap-1.5"><Cpu className="h-3.5 w-3.5 text-accent" /> {d.name}</p>
                    <p className="font-mono text-[11px] text-faint">{d.device_id} â€¢ v{d.software_version || '2.0.0'}</p>
                  </td>
                  <td className="py-3 px-3 uppercase font-mono">{d.device_type}</td>
                  <td className="py-3 px-3">{d.campus} / {d.classroom || 'Unassigned'}</td>
                  <td className="py-3 px-3 text-faint">{d.last_heartbeat ? new Date(d.last_heartbeat).toLocaleString() : 'Never checked in'}</td>
                  <td className="py-3 px-3"><Badge tone={d.status === 'active' ? 'success' : d.status === 'revoked' ? 'danger' : 'warning'}>{d.status}</Badge></td>
                  <td className="py-3 px-3 text-right space-x-1">
                    <button onClick={() => handleTestConnectivity(d)} className="rounded bg-white/5 px-2 py-1 text-emerald-300 hover:bg-white/10" title="Test Connectivity"><Wifi className="h-3.5 w-3.5 inline" /></button>
                    <button onClick={() => { setEditing(d); setEditForm({ name: d.name, campus: d.campus || '', classroom: d.classroom || '', software_version: d.software_version || '2.0.0' }); }} className="rounded bg-white/5 px-2 py-1 text-accent hover:bg-white/10" title="Edit Metadata"><Pencil className="h-3.5 w-3.5 inline" /></button>
                    {d.status === 'pending' && (
                      <button
                        onClick={async () => {
                          setError('');
                          try {
                            await api.admin.devices.approve(d.id);
                            setNotice(`Device ${d.device_id} approved.`);
                            await loadDevices();
                          } catch (err: any) {
                            setError(err?.message || 'Failed to approve device.');
                          }
                        }}
                        className="rounded bg-emerald-500/15 px-2 py-1 text-emerald-300"
                        title="Approve"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 inline" />
                      </button>
                    )}
                    <button onClick={() => handleRotate(d.id, d.device_id)} className="rounded bg-white/5 px-2 py-1 text-accent hover:bg-white/10" title="Rotate Secret"><KeyRound className="h-3.5 w-3.5 inline" /></button>
                    {d.status !== 'revoked' && (
                      <button
                        onClick={async () => {
                          setError('');
                          try {
                            await api.admin.devices.update(d.id, { status: d.status === 'active' ? 'suspended' : 'active' });
                            setNotice(`Device ${d.device_id} updated.`);
                            await loadDevices();
                          } catch (err: any) {
                            setError(err?.message || 'Failed to update device status.');
                          }
                        }}
                        className="rounded bg-white/5 px-2 py-1 text-gray-300 hover:bg-white/10"
                      >
                        {d.status === 'active' ? 'Disable' : 'Enable'}
                      </button>
                    )}
                    {d.status !== 'revoked' && (
                      <button
                        onClick={async () => {
                          setError('');
                          try {
                            await api.admin.devices.revoke(d.id, 'Revoked via admin console');
                            setNotice(`Credentials revoked for ${d.device_id}.`);
                            await loadDevices();
                          } catch (err: any) {
                            setError(err?.message || 'Failed to revoke device credentials.');
                          }
                        }}
                        className="rounded bg-red-500/10 px-2 py-1 text-red-300"
                        title="Revoke Credentials"
                      >
                        <ShieldOff className="h-3.5 w-3.5 inline" />
                      </button>
                    )}
                    {d.status !== 'archived' && (
                      <button
                        onClick={async () => {
                          setError('');
                          try {
                            await api.admin.devices.archive(d.id);
                            setNotice(`Device ${d.device_id} archived.`);
                            await loadDevices();
                          } catch (err: any) {
                            setError(err?.message || 'Failed to archive device.');
                          }
                        }}
                        className="rounded bg-white/5 px-2 py-1 text-faint"
                        title="Archive"
                      >
                        <Archive className="h-3.5 w-3.5 inline" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal open={showAdd} onClose={() => setShowAdd(false)} title="Register Campus Device">
        <form onSubmit={handleRegister} className="space-y-3 text-xs">
          <input required placeholder="Device Identifier (e.g. KIOSK-LH101)" value={form.device_id} onChange={(e) => setForm({ ...form, device_id: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input required placeholder="Device Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <select value={form.device_type} onChange={(e) => setForm({ ...form, device_type: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
            <option value="kiosk">Classroom Kiosk</option>
            <option value="terminal">Attendance Terminal</option>
            <option value="usb_camera">USB Camera Station</option>
            <option value="ip_camera">IP Camera</option>
            <option value="edge_node">Edge Compute Node</option>
          </select>
          <input placeholder="Campus" value={form.campus} onChange={(e) => setForm({ ...form, campus: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Classroom / Location" value={form.classroom} onChange={(e) => setForm({ ...form, classroom: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>Cancel</Button>
            <Button type="submit">Register</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit Device Metadata">
        <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
          <input required placeholder="Name" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Campus" value={editForm.campus} onChange={(e) => setEditForm({ ...editForm, campus: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Classroom" value={editForm.classroom} onChange={(e) => setEditForm({ ...editForm, classroom: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <input placeholder="Firmware / Software Version" value={editForm.software_version} onChange={(e) => setEditForm({ ...editForm, software_version: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(connectivityResult)} onClose={() => setConnectivityResult(null)} title="Device Connectivity Telemetry">
        {connectivityResult && (
          <div className="space-y-2 text-xs">
            <p className="font-mono text-white">Device: {connectivityResult.device_id}</p>
            <p>Status: <Badge tone={connectivityResult.online ? 'success' : 'warning'}>{connectivityResult.online ? 'Online' : 'Offline'}</Badge></p>
            <p className="text-faint">Last Heartbeat: {connectivityResult.last_heartbeat ? new Date(connectivityResult.last_heartbeat).toLocaleString() : 'No heartbeat received yet'}</p>
            {connectivityResult.heartbeat_age_seconds != null && (
              <p className="text-faint">Heartbeat Age: {connectivityResult.heartbeat_age_seconds}s</p>
            )}
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
