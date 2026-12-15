'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { api } from '@/lib/api';
import { Download, ShieldCheck, Database, KeyRound, Plug } from 'lucide-react';

export default function AdminGovernancePage() {
  const [tab, setTab] = useState<'settings' | 'audit' | 'roles' | 'governance' | 'integrations'>('settings');
  const [sysLogs, setSysLogs] = useState<any[]>([]);
  const [auditModule, setAuditModule] = useState('all');
  const [auditActor, setAuditActor] = useState('');
  const [backups, setBackups] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);

  const [rolesData, setRolesData] = useState<any>(null);
  const [newRole, setNewRole] = useState({ name: '', description: '', base_role: 'management', permissions: [] as string[] });
  const [govRequests, setGovRequests] = useState<any[]>([]);
  const [govForm, setGovForm] = useState({ request_type: 'data_export', target_email: '', reason: '' });
  const [sisConnectors, setSisConnectors] = useState<any[]>([]);
  const [sisProvider, setSisProvider] = useState('none');
  const [sisUrl, setSisUrl] = useState('');
  const [rolesError, setRolesError] = useState('');
  const [govError, setGovError] = useState('');

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadReqIdRef = useRef(0);
  const auditReqIdRef = useRef(0);
  const sisDirtyRef = useRef(false);

  const loadAuditLogs = useCallback(async () => {
    const reqId = ++auditReqIdRef.current;
    try {
      const aRes = await api.admin.auditLogs(auditModule, auditActor ? { actor: auditActor } : {});
      if (reqId !== auditReqIdRef.current) return;
      setSysLogs(aRes?.system_logs || []);
    } catch (err: any) {
      if (reqId !== auditReqIdRef.current) return;
      setError(err?.message || 'Failed to load audit trail.');
    }
  }, [auditModule, auditActor]);

  const loadAll = useCallback(async () => {
    const reqId = ++loadReqIdRef.current;
    setRolesError('');
    setGovError('');
    try {
      const [bRes, sRes, rRes, gRes, sisRes] = await Promise.all([
        api.admin.backups(),
        api.admin.settings.get(),
        api.admin.roles.list().catch((err: any) => ({ __error: err?.message || 'Failed to load roles & permissions.' })),
        api.admin.governance.requests().catch((err: any) => ({ __error: err?.message || 'Failed to load governance requests.' })),
        api.enterprise.sisConnectors().catch(() => ({ connectors: [] })),
      ]);
      if (reqId !== loadReqIdRef.current) return;
      setBackups(bRes?.backups || []);
      const loadedSettings = sRes?.settings || null;
      setSettings(loadedSettings);
      if (loadedSettings?.sis_config && !sisDirtyRef.current) {
        setSisProvider(loadedSettings.sis_config.provider || 'none');
        setSisUrl(loadedSettings.sis_config.api_url || '');
      }
      if (rRes && '__error' in rRes) {
        setRolesData(null);
        setRolesError(rRes.__error);
      } else {
        setRolesData(rRes);
      }
      if (gRes && '__error' in gRes) {
        setGovRequests([]);
        setGovError(gRes.__error);
      } else {
        setGovRequests(gRes?.requests || []);
      }
      setSisConnectors(sisRes?.connectors || []);
    } catch (err: any) {
      if (reqId !== loadReqIdRef.current) return;
      setError(err?.message || 'Failed to load governance data.');
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);
  useEffect(() => { loadAuditLogs(); }, [loadAuditLogs]);

const handleSaveSettings = async (e: React.FormEvent) => {
  e.preventDefault();
  if (!settings) return;
  setError('');
  try {
    await api.admin.settings.update({
      name: settings.name,
      address: settings.address,
      admin_email: settings.admin_email,
      campuses: settings.campuses,
      contact_info: settings.contact_info,
      academic_terminology: settings.academic_terminology,
      registration_policy: settings.registration_policy,
      governance_config: settings.governance_config,
    });
    setNotice('Institutional settings & retention policies updated.');
  } catch (err: any) {
    setError(err?.message || 'Failed to update settings.');
  }
};

const handleCreateRole = async (e: React.FormEvent) => {
  e.preventDefault();
  setError('');
  try {
    await api.admin.roles.create(newRole);
    setNotice(`Custom role '${newRole.name}' created.`);
    setNewRole({ name: '', description: '', base_role: 'management', permissions: [] });
    loadAll();
  } catch (err: any) {
    setError(err?.message || 'Failed to create role.');
  }
};

const handleCreateGovReq = async (e: React.FormEvent) => {
  e.preventDefault();
  setError('');
  try {
    await api.admin.governance.createRequest(govForm);
    setNotice('Data governance request logged with dependency snapshot.');
    setGovForm({ request_type: 'data_export', target_email: '', reason: '' });
    loadAll();
  } catch (err: any) {
    setError(err?.message || 'Failed to create governance request.');
  }
};

return (
  <DashboardLayout>
    <PageHeader
      kicker="Compliance & Audit"
      title="Governance, RBAC, Integrations &amp; Audit Centre"
      subtitle="Protected append-only audit trail, institution settings, delegated permissions, data governance, and SIS integrations."
    />

    {error && <div className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">{error}</div>}
    {notice && <div className="mb-4 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">{notice}</div>}

                <div className="mb-6 flex flex-wrap gap-2">
                  <Button variant={tab === 'settings' ? 'primary' : 'secondary'} onClick={() => setTab('settings')}>Settings &amp; Backups</Button>
                  <Button variant={tab === 'audit' ? 'primary' : 'secondary'} onClick={() => setTab('audit')}>Audit Trail ({sysLogs.length})</Button>
                  <Button variant={tab === 'roles' ? 'primary' : 'secondary'} onClick={() => setTab('roles')}>Roles &amp; Permissions</Button>
                  <Button variant={tab === 'governance' ? 'primary' : 'secondary'} onClick={() => setTab('governance')}>Data Governance ({govRequests.length})</Button>
                  <Button variant={tab === 'integrations' ? 'primary' : 'secondary'} onClick={() => setTab('integrations')}>Integrations</Button>
                </div>

                {tab === 'settings' && (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <Card>
                      <h3 className="font-display text-sm font-bold text-white mb-3">Institutional Settings &amp; Data Retention</h3>
                      {settings ? (
                        <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
                          <input value={settings.name || ''} onChange={(e) => setSettings({ ...settings, name: e.target.value })} placeholder="Institution Name" className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                          <input value={settings.address || ''} onChange={(e) => setSettings({ ...settings, address: e.target.value })} placeholder="Campus Address" className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                          <input value={settings.admin_email || ''} onChange={(e) => setSettings({ ...settings, admin_email: e.target.value })} placeholder="Official Admin Email" className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="text-faint block mb-1">Attendance Retention (Days)</label>
                              <input type="number" value={settings.governance_config?.attendance_retention_days ?? 1825} onChange={(e) => setSettings({ ...settings, governance_config: { ...settings.governance_config, attendance_retention_days: Number(e.target.value) } })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                            </div>
                            <div>
                              <label className="text-faint block mb-1">Security Snapshot Retention (Days)</label>
                              <input type="number" value={settings.governance_config?.security_snapshot_retention_days ?? 30} onChange={(e) => setSettings({ ...settings, governance_config: { ...settings.governance_config, security_snapshot_retention_days: Number(e.target.value) } })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                            </div>
                          </div>
                            <Button type="submit">Save Configuration</Button>
                        </form>
                      ) : <p className="text-xs text-faint">No institution settings linked.</p>}
                    </Card>

                    <Card>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <h3 className="font-display text-sm font-bold text-white">Backup &amp; Recovery Readiness ({backups.length})</h3>
                        <Button
                          variant="secondary"
                          onClick={async () => {
                            setError('');
                            setNotice('');
                            try {
                              await api.admin.verifyBackup();
                              setNotice('Backup snapshot verified.');
                              loadAll();
                            } catch (err: any) {
                              setError(err?.message || 'Failed to verify backup snapshot.');
                            }
                          }}
                        >
                          Verify Snapshot
                        </Button>
                      </div>
                      <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                        {backups.length === 0 ? <p className="text-faint">No backup metadata records recorded yet.</p> : backups.map((b) => (
                          <div key={b.id} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-white/[0.02] p-2.5">
                            <div>
                              <p className="font-mono text-white">{b.backup_id}</p>
                              <p className="text-faint">{b.backup_type} â€¢ {new Date(b.restore_point).toLocaleString()}</p>
                            </div>
                            <Badge tone={b.status === 'SUCCESS' ? 'success' : 'warning'}>{b.status}</Badge>
                          </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {tab === 'audit' && (
          <Card>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="font-display text-sm font-bold text-white">Protected Administrative Audit Trail</h3>
                <div className="flex flex-wrap gap-2 text-xs">
                  <input value={auditActor} onChange={(e) => setAuditActor(e.target.value)} placeholder="Filter actor email..." className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white" />
                  <select value={auditModule} onChange={(e) => setAuditModule(e.target.value)} className="rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-1.5 text-white">
                    <option value="all">All Modules</option>
                    <option value="ADMIN">ADMIN</option>
                    <option value="ACADEMIC">ACADEMIC</option>
                    <option value="ATTENDANCE">ATTENDANCE</option>
                    <option value="SECURITY">SECURITY</option>
                    <option value="GOVERNANCE">GOVERNANCE</option>
                    <option value="DEVICE">DEVICE</option>
                    <option value="NOTIFICATION">NOTIFICATION</option>
                  </select>
                  <Button variant="secondary" onClick={() => api.admin.exportAuditLogsCsv()}>
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </Button>
                </div>
              </div>
                    <div className="space-y-2 text-xs max-h-96 overflow-y-auto font-mono">
                      {sysLogs.map((l) => (
                        <div key={l.id} className="flex flex-wrap justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-2.5">
                          <div>
                            <span className="text-accent">[{l.module}]</span> <span className="text-white font-semibold">{l.action}</span> â€” {l.actor_email}
                          </div>
                          <span className="text-faint">{new Date(l.created_at).toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  </Card>
      )}

                        {tab === 'roles' && rolesError && (
                          <Card>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-red-300">
                              <span>{rolesError}</span>
                              <Button variant="secondary" onClick={loadAll}>Retry</Button>
                            </div>
                          </Card>
                        )}

                        {tab === 'roles' && !rolesError && rolesData && (
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            <Card>
                              <h3 className="font-display text-sm font-bold text-white mb-3 flex items-center gap-2"><KeyRound className="h-4 w-4 text-accent" /> Create Custom Institutional Role</h3>
                              <form onSubmit={handleCreateRole} className="space-y-3 text-xs">
                                <input required placeholder="Role identifier (e.g. exam_cell)" value={newRole.name} onChange={(e) => setNewRole({ ...newRole, name: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                                <input placeholder="Description" value={newRole.description} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                                <div className="max-h-40 overflow-y-auto grid grid-cols-2 gap-1.5">
                                  {(rolesData.available_permissions || []).map((p: string) => (
                                    <label key={p} className="flex items-center gap-1.5 rounded border border-white/5 bg-white/[0.02] px-2 py-1">
                                      <input
                                        type="checkbox"
                                        checked={newRole.permissions.includes(p)}
                                        onChange={(e) => setNewRole((r) => ({ ...r, permissions: e.target.checked ? [...r.permissions, p] : r.permissions.filter((x) => x !== p) }))}
                                      />
                                      <span className="font-mono text-[10px] truncate">{p}</span>
                                    </label>
                                  ))}
                                </div>
                                <Button type="submit">Create Role</Button>
                              </form>
                            </Card>

                            <Card>
                              <h3 className="font-display text-sm font-bold text-white mb-3 flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-400" /> System &amp; Custom Roles</h3>
                              <div className="space-y-2 text-xs max-h-80 overflow-y-auto">
                                {[...(rolesData.custom_roles || []), ...(rolesData.system_roles || [])].map((r: any, idx: number) => (
                                  <div key={idx} className="rounded-[6px] border border-white/5 bg-white/[0.02] p-2.5">
                                    <div className="flex justify-between items-center">
                                      <span className="font-semibold text-white uppercase font-mono">{r.name}</span>
                                      <Badge tone={r.is_system ? 'neutral' : 'success'}>{r.is_system ? 'System' : 'Custom'}</Badge>
                                    </div>
                                    <p className="text-[11px] text-faint mt-1">{(r.permissions || []).length} permission(s) assigned</p>
                                  </div>
                                ))}
                              </div>
                            </Card>
                          </div>
      )}

                      {tab === 'governance' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                          <Card>
                            <h3 className="font-display text-sm font-bold text-white mb-3 flex items-center gap-2"><Database className="h-4 w-4 text-accent" /> Submit Lifecycle / Privacy Request</h3>
                            <form onSubmit={handleCreateGovReq} className="space-y-3 text-xs">
                              <select value={govForm.request_type} onChange={(e) => setGovForm({ ...govForm, request_type: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                                <option value="data_export">Authorised Data Export</option>
                                <option value="biometric_erasure">Biometric Profile Erasure</option>
                                <option value="record_archival">Academic Record Archival</option>
                                <option value="account_deletion">Personal Account Deletion</option>
                              </select>
                              <input required type="email" placeholder="Target User Email" value={govForm.target_email} onChange={(e) => setGovForm({ ...govForm, target_email: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                              <textarea rows={2} placeholder="Reason / Legal Basis" value={govForm.reason} onChange={(e) => setGovForm({ ...govForm, reason: e.target.value })} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                              <Button type="submit">Log Governance Request</Button>
                            </form>
                          </Card>

                          <Card>
                            <h3 className="font-display text-sm font-bold text-white mb-3">Governance Request Queue</h3>
                            {govError ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
                                <span>{govError}</span>
                                <Button variant="secondary" onClick={loadAll}>Retry</Button>
                              </div>
                            ) : (
                            <div className="space-y-2 text-xs max-h-72 overflow-y-auto">
                              {govRequests.length === 0 ? <p className="text-faint">No governance requests recorded.</p> : govRequests.map((g) => (
                                <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-white/[0.02] p-2.5">
                                  <div>
                                    <p className="font-semibold text-white">{g.request_type} â€¢ {g.target_email}</p>
                                    <p className="text-[11px] text-faint">{g.reason || 'No notes'}</p>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <Badge tone={g.status === 'completed' || g.status === 'approved' ? 'success' : g.status === 'rejected' || g.status === 'failed' ? 'danger' : 'warning'}>{g.status}</Badge>
                                    {(g.status === 'pending' || g.status === 'failed') && (
                                      <>
                                        <button
                                          onClick={async () => {
                                            setError('');
                                            try {
                                              await api.admin.governance.reviewRequest(g.id, 'approved');
                                              setNotice('Governance request approved.');
                                              loadAll();
                                            } catch (err: any) {
                                              setError(err?.message || 'Failed to approve governance request.');
                                            }
                                          }}
                                          className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300"
                                        >
                                          Approve
                                        </button>
                                        <button
                                          onClick={async () => {
                                            setError('');
                                            try {
                                              await api.admin.governance.reviewRequest(g.id, 'rejected');
                                              setNotice('Governance request rejected.');
                                              loadAll();
                                            } catch (err: any) {
                                              setError(err?.message || 'Failed to reject governance request.');
                                            }
                                          }}
                                          className="rounded bg-red-500/15 px-2 py-0.5 text-red-300"
                                        >
                                          Reject
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                            )}
                          </Card>
                        </div>
                      )}

                      {tab === 'integrations' && (
                        <Card>
                          <h3 className="font-display text-sm font-bold text-white mb-3 flex items-center gap-2"><Plug className="h-4 w-4 text-accent" /> Institutional Integrations (SIS / LMS)</h3>
                          <div className="space-y-3 text-xs max-w-xl">
                            <select value={sisProvider} onChange={(e) => { sisDirtyRef.current = true; setSisProvider(e.target.value); }} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white">
                              <option value="none">Select SIS Provider...</option>
                              {sisConnectors.map((c: any) => <option key={c.id || c.provider} value={c.id || c.provider}>{c.name || c.provider}</option>)}
                              <option value="oneroster">OneRoster 1.1</option>
                              <option value="canvas">Canvas LMS</option>
                              <option value="moodle">Moodle</option>
                            </select>
                            <input placeholder="External SIS API Base URL (https://...)" value={sisUrl} onChange={(e) => { sisDirtyRef.current = true; setSisUrl(e.target.value); }} className="w-full rounded-[6px] border border-white/10 bg-[#08080c] px-3 py-2 text-white" />
                            <div className="flex flex-wrap gap-2">
                              <Button
                                variant="secondary"
                                disabled={!settings?.code}
                                onClick={async () => {
                                  if (!settings?.code) {
                                    setError('Institution settings are not loaded yet.');
                                    return;
                                  }
                                  setError('');
                                  try {
                                    await api.enterprise.sisConfigure({ collegeCode: settings.code, provider: sisProvider, apiUrl: sisUrl || undefined, syncEnabled: true });
                                    sisDirtyRef.current = false;
                                    setNotice('SIS connector configuration saved.');
                                    loadAll();
                                  } catch (err: any) { setError(err?.message || 'SIS config failed.'); }
                                }}
                              >
                                Save SIS Config
                              </Button>
                              <Button
                                disabled={!settings?.code}
                                onClick={async () => {
                                  if (!settings?.code) {
                                    setError('Institution settings are not loaded yet.');
                                    return;
                                  }
                                  setError('');
                                  try {
                                    await api.enterprise.sisSync({
                                      collegeCode: settings.code,
                                      ...(sisProvider && sisProvider !== 'none' ? { provider: sisProvider } : {}),
                                    });
                                    setNotice('SIS synchronisation triggered.');
                                    loadAll();
                                  } catch (err: any) { setError(err?.message || 'SIS sync failed.'); }
                                }}
                              >
                                Run Synchronisation
                              </Button>
                            </div>
                          </div>
                        </Card>
                      )}
                    </DashboardLayout>
                  );
}
