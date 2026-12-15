'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Database, FileCheck2, HeartPulse, Paintbrush, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';

interface CollegeOption {
  code: string;
  name: string;
}

export function EnterpriseOpsTab({ colleges }: { colleges: CollegeOption[] }) {
  const [selectedCode, setSelectedCode] = useState(colleges[0]?.code || '');
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [plans, setPlans] = useState<any[]>([]);
  const [subscription, setSubscription] = useState<any>(null);
  const [commercial, setCommercial] = useState<any>(null);
  const [csOverview, setCsOverview] = useState<any>(null);
  const [connectors, setConnectors] = useState<any[]>([]);
  const [auditPack, setAuditPack] = useState<any>(null);

  // Tenant SIS & White-label forms
  const [sisProvider, setSisProvider] = useState('oneroster_csv');
  const [sisApiUrl, setSisApiUrl] = useState('');
  const [portalTitle, setPortalTitle] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#8f8bff');
  const [accentColor, setAccentColor] = useState('#6fd8ff');
  const [supportEmail, setSupportEmail] = useState('');

  // Customer success intervention form
  const [interventionType, setInterventionType] = useState('Proactive Health Check');
  const [interventionNotes, setInterventionNotes] = useState('');

  useEffect(() => {
    if (!selectedCode && colleges.length > 0) {
      setSelectedCode(colleges[0].code);
    }
  }, [colleges, selectedCode]);

  const loadGlobalEnterprise = useCallback(async () => {
    setLoading(true);
    const [plansRes, commRes, csRes, sisRes, compRes] = await Promise.allSettled([
      api.enterprise.billingPlans(),
      api.enterprise.commercialMetrics(),
      api.enterprise.customerSuccessOverview(),
      api.enterprise.sisConnectors(),
      api.enterprise.complianceAuditPack(),
    ]);

    if (plansRes.status === 'fulfilled') setPlans(plansRes.value?.plans || []);
    if (commRes.status === 'fulfilled') setCommercial(commRes.value?.commercialMetrics || null);
    if (csRes.status === 'fulfilled') setCsOverview(csRes.value?.customerSuccess || null);
    if (sisRes.status === 'fulfilled') {
      const list = sisRes.value?.connectors || [];
      setConnectors(list);
      if (list[0]?.id) setSisProvider(list[0].id);
    }
    if (compRes.status === 'fulfilled') setAuditPack(compRes.value?.auditPack || null);
    setLoading(false);
  }, []);

  const loadTenantDetails = useCallback(async (code: string) => {
    if (!code) return;
    const [subRes, wlRes] = await Promise.allSettled([
      api.enterprise.subscription(code),
      api.enterprise.whiteLabelConfig(code),
    ]);
    if (subRes.status === 'fulfilled') setSubscription(subRes.value || null);
    else setSubscription(null);
    if (wlRes.status === 'fulfilled' && wlRes.value?.branding) {
      const b = wlRes.value.branding;
      setPortalTitle(b.portalTitle || b.portal_title || '');
      setPrimaryColor(b.primaryColor || b.primary_color || '#8f8bff');
      setAccentColor(b.accentColor || b.accent_color || '#6fd8ff');
      setSupportEmail(b.supportEmail || b.support_email || '');
    }
  }, []);

  useEffect(() => {
    loadGlobalEnterprise();
  }, [loadGlobalEnterprise]);

  useEffect(() => {
    if (selectedCode) loadTenantDetails(selectedCode);
  }, [selectedCode, loadTenantDetails]);

  const handleSaveSis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCode || busyAction) return;
    setBusyAction('sis-save');
    setMsg(null);
    try {
      const res = await api.enterprise.sisConfigure({
        collegeCode: selectedCode,
        provider: sisProvider,
        apiUrl: sisApiUrl.trim() || undefined,
        syncEnabled: true,
      });
      setMsg({ ok: true, text: res.message || `SIS configured for ${selectedCode}.` });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to configure SIS connector.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleRunSisSync = async () => {
    if (!selectedCode || busyAction) return;
    setBusyAction('sis-sync');
    setMsg(null);
    try {
      const res = await api.enterprise.sisSync({ collegeCode: selectedCode, provider: sisProvider });
      setMsg({ ok: true, text: res.message || `SIS sync completed for ${selectedCode}.` });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to run SIS sync.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCode || busyAction) return;
    setBusyAction('wl-save');
    setMsg(null);
    try {
      const res = await api.enterprise.whiteLabelUpdate({
        collegeCode: selectedCode,
        portalTitle: portalTitle.trim() || undefined,
        primaryColor,
        accentColor,
        supportEmail: supportEmail.trim() || undefined,
      });
      setMsg({ ok: true, text: res.message || `Branding saved for ${selectedCode}.` });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to update white-label branding.' });
    } finally {
      setBusyAction('');
    }
  };

  const handleLogIntervention = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCode || busyAction) return;
    setBusyAction('cs-log');
    setMsg(null);
    try {
      const res = await api.enterprise.logIntervention({
        collegeCode: selectedCode,
        interventionType,
        notes: interventionNotes.trim() || 'Executive health check logged.',
      });
      setInterventionNotes('');
      setMsg({ ok: true, text: res.message || 'Customer success intervention logged.' });
    } catch (err: any) {
      setMsg({ ok: false, text: err?.message || 'Unable to log intervention.' });
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="space-y-6">
      {msg && (
        <div
          role={msg.ok ? 'status' : 'alert'}
          className={`rounded-[6px] border px-4 py-3 text-xs font-mono ${msg.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
            }`}
        >
          {msg.text}
        </div>
      )}

      {/* Tenant Selector & Executive Commercial Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="p-6 lg:col-span-7">
          <CardHeader
            icon={<CreditCard className="h-5 w-5 text-accent" />}
            title="Commercial Scale & Billing Tiers"
            subtitle={commercial?.financials?.note || 'Live tenant tier distribution and SaaS scale metrics'}
          />
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <p className="font-mono text-[10px] text-faint uppercase">30d Scans</p>
              <p className="mt-1 font-display text-lg font-bold text-hi">
                {(commercial?.scale?.monthlyAttendanceTransactions ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <p className="font-mono text-[10px] text-faint uppercase">Pilot Tier</p>
              <p className="mt-1 font-display text-lg font-bold text-accent">
                {commercial?.tierDistribution?.pilot?.count ?? 0}
              </p>
            </div>
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <p className="font-mono text-[10px] text-faint uppercase">Standard Tier</p>
              <p className="mt-1 font-display text-lg font-bold text-hi">
                {commercial?.tierDistribution?.standard?.count ?? 0}
              </p>
            </div>
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <p className="font-mono text-[10px] text-faint uppercase">Enterprise Tier</p>
              <p className="mt-1 font-display text-lg font-bold text-emerald-400">
                {commercial?.tierDistribution?.enterprise?.count ?? 0}
              </p>
            </div>
          </div>

          {plans.length > 0 && (
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {plans.map((p: any) => (
                <div key={p.id} className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
                  <p className="font-semibold text-hi">{p.name}</p>
                  <p className="font-mono text-[11px] text-accent mt-0.5">
                    {p.pricePerStudentYearUSD ? `$${p.pricePerStudentYearUSD}/student/yr` : `$${p.fixedPriceUSD ?? 0} fixed`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-6 lg:col-span-5">
          <CardHeader
            icon={<HeartPulse className="h-5 w-5 text-emerald-400" />}
            title="Customer Success Portfolio"
            subtitle={`Status: ${csOverview?.portfolioStatus || (loading ? 'Loading' : 'Active')}`}
          />
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <span className="font-mono text-[10px] text-faint uppercase">Avg Health</span>
              <p className="mt-1 font-display text-lg font-bold text-hi">
                {csOverview?.averageHealthScore != null ? `${csOverview.averageHealthScore}/100` : 'â€”'}
              </p>
            </div>
            <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
              <span className="font-mono text-[10px] text-faint uppercase">At-Risk Tenants</span>
              <p className="mt-1 font-display text-lg font-bold text-amber-400">
                {csOverview?.atRiskCount ?? 0}
              </p>
            </div>
          </div>

          <form onSubmit={handleLogIntervention} className="mt-4 space-y-2.5 text-xs border-t border-white/10 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="font-mono text-[10.5px] uppercase text-faint">Target Tenant</label>
                <select
                  value={selectedCode}
                  onChange={(e) => setSelectedCode(e.target.value)}
                  className="w-full sm:w-auto rounded-[6px] border border-white/10 bg-surface px-2.5 py-1.5 text-base sm:text-xs text-hi"
                >
                  {colleges.length === 0 ? (
                    <option value="">No tenants</option>
                  ) : (
                    colleges.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <input
                type="text"
                value={interventionType}
                onChange={(e) => setInterventionType(e.target.value)}
                placeholder="Intervention type"
                className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 text-base sm:text-xs text-hi"
              />
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={interventionNotes}
                    onChange={(e) => setInterventionNotes(e.target.value)}
                    placeholder="CSM notes..."
                    className="min-w-0 flex-1 rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 text-base sm:text-xs text-hi"
                  />
                    <Button type="submit" variant="secondary" disabled={!selectedCode || Boolean(busyAction)} loading={busyAction === 'cs-log'} className="text-xs shrink-0">
                      Log Check-in
                    </Button>
                </div>
              </form>
            </Card>
          </div>

          {/* Tenant Subscription, SIS & White-Label Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-6">
              <CardHeader
                icon={<Database className="h-5 w-5 text-accent" />}
                title={`SIS Roster Sync${selectedCode ? ` (${selectedCode})` : ''}`}
                subtitle={
                  subscription?.subscription
                    ? `Plan: ${subscription.subscription.plan} Â· Status: ${subscription.subscription.status} Â· Quota: ${subscription.subscription.studentQuota}`
                    : 'Configure and sync automated 1EdTech / SIS campus rosters'
                }
              />
              <form onSubmit={handleSaveSis} className="mt-4 space-y-3 text-xs">
                <div>
                  <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">SIS Connector</label>
                  <select
                    value={sisProvider}
                    onChange={(e) => setSisProvider(e.target.value)}
                    className="w-full rounded-[6px] border border-white/10 bg-surface px-3 py-2 text-base sm:text-xs text-hi"
                  >
                    {connectors.length > 0 ? (
                      connectors.map((conn: any) => (
                        <option key={conn.id || conn.name} value={conn.id || conn.name}>
                          {conn.name || conn.id}
                        </option>
                      ))
                    ) : (
                      <option value="oneroster_csv">OneRoster 1.2 CSV</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">SIS API Endpoint (Optional)</label>
                  <input
                    type="url"
                    value={sisApiUrl}
                    onChange={(e) => setSisApiUrl(e.target.value)}
                    placeholder="https://sis.university.edu/ims/oneroster/v1p1"
                    className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 text-base sm:text-xs text-hi"
                  />
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button type="submit" variant="secondary" disabled={!selectedCode || Boolean(busyAction)} loading={busyAction === 'sis-save'} className="text-xs">
                    Save SIS Config
                  </Button>
                  <Button type="button" onClick={handleRunSisSync} disabled={!selectedCode || Boolean(busyAction)} loading={busyAction === 'sis-sync'} className="text-xs">
                    <RefreshCw className="h-3.5 w-3.5" /> Run Roster Sync
                  </Button>
                </div>
              </form>
            </Card>

            <Card className="p-6">
              <CardHeader
                icon={<Paintbrush className="h-5 w-5 text-accent2" />}
                title={`White-Label Branding${selectedCode ? ` (${selectedCode})` : ''}`}
                subtitle="Configure institutional portal title, colors, and support contact"
              />
              <form onSubmit={handleSaveBranding} className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">Portal Title</label>
                    <input
                      type="text"
                      value={portalTitle}
                      onChange={(e) => setPortalTitle(e.target.value)}
                      placeholder="Campus Attendance Portal"
                      className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 text-base sm:text-xs text-hi"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">Support Email</label>
                    <input
                      type="email"
                      value={supportEmail}
                      onChange={(e) => setSupportEmail(e.target.value)}
                      placeholder="support@university.edu"
                      className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 text-base sm:text-xs text-hi"
                    />
                  </div>
                </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">Primary Color</label>
                      <input
                        type="text"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 font-mono text-base sm:text-xs text-hi"
                      />
                    </div>
                    <div>
                      <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">Accent Color</label>
                      <input
                        type="text"
                        value={accentColor}
                        onChange={(e) => setAccentColor(e.target.value)}
                        className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 font-mono text-base sm:text-xs text-hi"
                      />
                    </div>
                  </div>
                  <Button type="submit" disabled={!selectedCode || Boolean(busyAction)} loading={busyAction === 'wl-save'} className="text-xs">
                    Save White-Label Branding
                  </Button>
              </form>
            </Card>
          </div>

          {/* Tender & Compliance Audit Pack */}
          <Card className="p-6">
            <CardHeader
              icon={<FileCheck2 className="h-5 w-5 text-emerald-400" />}
              title="Tender & Regulatory Compliance Audit Pack"
              subtitle={auditPack ? `${auditPack.product} Â· ${auditPack.version}` : 'Compliance posture summary'}
            />
            {Array.isArray(auditPack?.standards) ? (
              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {auditPack.standards.map((std: any) => (
                  <div key={std.framework} className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-hi flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        {std.framework}
                      </span>
                    </div>
                    <Badge tone="success">{std.status}</Badge>
                    {std.highlight && <p className="text-[11px] text-mid leading-relaxed">{std.highlight}</p>}
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-xs text-faint font-mono">Loading compliance audit pack...</p>
            )}
          </Card>
      </div>
      );
}
