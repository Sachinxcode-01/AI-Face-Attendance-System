'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import {
  Building2,
  Users,
  ShieldAlert,
  Activity,
  Cpu,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Server,
  TrendingUp,
  LogOut,
  Sliders,
  Briefcase,
  Radio,
} from 'lucide-react';
import { api } from '@/lib/api';
import { EnterpriseOpsTab } from '@/features/super-admin/EnterpriseOpsTab';

interface College {
  id: string;
  name: string;
  code: string;
  plan: string;
  status: string;
  activeStudents: number;
  activeKiosks: number;
  attendanceRateToday: string;
  adminEmail?: string;
}

interface AdminUser {
  id: string;
  name: string;
  email: string;
  department: string;
  role: string;
  biometricRegistered: boolean;
  createdAt: string;
}

const FAILURE_REASON_LABELS: Record<string, string> = {
  lowConfidence: 'Low Cosine Confidence',
  poorLighting: 'Poor Illumination',
  occlusionOrAngle: 'Occlusion / Head Angle',
  noFaceDetected: 'No Face Detected',
  spoofAttemptsBlocked: 'Spoof / Intruder Alerts',
};

export default function SuperAdminPage() {
  const [activeTab, setActiveTab] = useState<'colleges' | 'admins' | 'accuracy' | 'health' | 'security' | 'config' | 'enterprise'>('colleges');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [togglingCollegeId, setTogglingCollegeId] = useState<string | null>(null);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  const [recentScans, setRecentScans] = useState<any[]>([]);
  const [platformConfig, setPlatformConfig] = useState({
    faceMatchThreshold: 0.65,
    sessionTimeoutMinutes: 60,
    maxDailyFailedLogins: 5,
    multiTenantMode: true,
  });

  const [colleges, setColleges] = useState<College[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [globalStats, setGlobalStats] = useState({
    totalColleges: 0,
    totalUsers: 0,
    totalStudents: 0,
    totalTeachers: 0,
    dailyScans: 0,
    avgComplianceRate: 0,
    biometricPrecision: 0,
    activeSensors: 0,
  });

  const [healthData, setHealthData] = useState<Record<string, any> | null>(null);
  const [accuracyData, setAccuracyData] = useState<{
    totalAttempts: number;
    successRate: number;
    overallAccuracy: number;
    estimatedFar: number;
    estimatedFrr: number;
    biometricEngine: string;
    livenessDetection?: string;
    failureBreakdown: Record<string, number>;
  }>({
    totalAttempts: 0,
    successRate: 0,
    overallAccuracy: 0,
    estimatedFar: 0,
    estimatedFrr: 0,
    biometricEngine: 'InsightFace ArcFace (buffalo_l)',
    failureBreakdown: {},
  });

  const [securityData, setSecurityData] = useState<{
    activeSessionsCount: number;
    recentAlerts: any[];
    securityPolicies?: Record<string, boolean>;
  }>({
    activeSessionsCount: 0,
    recentAlerts: [],
  });

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newCollegeName, setNewCollegeName] = useState('');
  const [newCollegeCode, setNewCollegeCode] = useState('');
  const [newCollegePlan, setNewCollegePlan] = useState('Enterprise Pro');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');

    const [colRes, admRes, statRes, healthRes, accRes, secRes, cfgRes, attRes] = await Promise.allSettled([
      api.superAdmin.colleges(),
      api.superAdmin.admins(),
      api.superAdmin.globalAnalytics(),
      api.superAdmin.healthOverview(),
      api.accuracy.metrics(168),
      api.superAdmin.securityDashboard(),
      api.superAdmin.config.get(),
      api.superAdmin.globalAttendance(),
    ]);

    const errors: string[] = [];
    let summedKiosks = 0;

    if (colRes.status === 'fulfilled' && Array.isArray(colRes.value?.colleges)) {
      const mapped = colRes.value.colleges.map((c: any, idx: number): College => {
        const kiosks = typeof c.activeKiosks === 'number' ? c.activeKiosks : 0;
        summedKiosks += kiosks;
        return {
          id: c.id || c._id || c.code || `college-${idx}`,
          name: c.name || 'Unnamed Institution',
          code: c.code || 'â€”',
          plan: c.plan || 'Standard',
          status: c.status || 'active',
          activeStudents: typeof c.activeStudents === 'number' ? c.activeStudents : 0,
          activeKiosks: kiosks,
          attendanceRateToday: c.attendanceRateToday || '0.0%',
          adminEmail: c.adminEmail,
        };
      });
      setColleges(mapped);
    } else if (colRes.status === 'rejected') {
      errors.push(colRes.reason?.message || 'Unable to load tenant colleges.');
    }

    if (admRes.status === 'fulfilled' && Array.isArray(admRes.value?.admins)) {
      setAdmins(
        admRes.value.admins.map((a: any, idx: number): AdminUser => ({
          id: a._id || a.id || a.email || `admin-${idx}`,
          name: a.full_name || a.name || a.email || 'Administrator',
          email: a.email || 'â€”',
          department: a.department || a.collegeCode || 'Platform-wide',
          role: a.role || 'admin',
          biometricRegistered: Boolean(a.biometric_registered),
          createdAt: a.created_at ? new Date(a.created_at).toLocaleDateString() : 'â€”',
        }))
      );
    } else if (admRes.status === 'rejected') {
      errors.push(admRes.reason?.message || 'Unable to load administrator roster.');
    }

    if (statRes.status === 'fulfilled' && statRes.value?.platform) {
      const p = statRes.value.platform;
      setGlobalStats({
        totalColleges: p.totalInstitutions ?? 0,
        totalUsers: p.totalUsers ?? 0,
        totalStudents: p.totalStudents ?? 0,
        totalTeachers: p.totalTeachers ?? 0,
        dailyScans: p.totalAttendanceScans ?? 0,
        avgComplianceRate: p.overallAttendanceRate ?? 0,
        biometricPrecision: p.biometricPrecision ?? 0,
        activeSensors: summedKiosks,
      });
    } else if (statRes.status === 'rejected') {
      errors.push(statRes.reason?.message || 'Unable to load global analytics.');
    } else {
      setGlobalStats((prev) => ({ ...prev, activeSensors: summedKiosks }));
    }

    if (healthRes.status === 'fulfilled' && healthRes.value?.services) {
      setHealthData(healthRes.value.services);
    } else if (healthRes.status === 'rejected') {
      setHealthData(null);
    }

    if (accRes.status === 'fulfilled' && accRes.value?.summary) {
      setAccuracyData({
        totalAttempts: accRes.value.summary.totalAttempts ?? 0,
        successRate: accRes.value.summary.successRate ?? 0,
        overallAccuracy: accRes.value.summary.overallAccuracy ?? 0,
        estimatedFar: accRes.value.summary.estimatedFar ?? 0,
        estimatedFrr: accRes.value.summary.estimatedFrr ?? 0,
        biometricEngine: accRes.value.summary.biometricEngine || 'InsightFace ArcFace (buffalo_l)',
        livenessDetection: (accRes.value.summary as any).livenessDetection,
        failureBreakdown: accRes.value.failureBreakdown || {},
      });
    }

    if (secRes.status === 'fulfilled' && secRes.value) {
      setSecurityData({
        activeSessionsCount: secRes.value.activeSessionsCount ?? 0,
        recentAlerts: Array.isArray(secRes.value.recentAlerts) ? secRes.value.recentAlerts : [],
        securityPolicies: (secRes.value as any).securityPolicies,
      });
    }

    if (cfgRes.status === 'fulfilled' && cfgRes.value?.config) {
      setPlatformConfig((prev) => ({ ...prev, ...cfgRes.value.config }));
    }

    if (attRes.status === 'fulfilled' && Array.isArray(attRes.value?.recentScans)) {
      setRecentScans(attRes.value.recentScans);
    }

    if (errors.length > 0) {
      setErrorMsg(errors[0]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!showCreateModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) setShowCreateModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showCreateModal, submitting]);

  const handleCreateCollege = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !newCollegeName.trim() || !newCollegeCode.trim()) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      await api.superAdmin.createCollege({
        name: newCollegeName.trim(),
        code: newCollegeCode.trim().toUpperCase(),
        plan: newCollegePlan,
        adminEmail: newAdminEmail.trim() || undefined,
      });
      setSuccessMsg(`College "${newCollegeName.trim()}" provisioned successfully.`);
      setShowCreateModal(false);
      setNewCollegeName('');
      setNewCollegeCode('');
      setNewAdminEmail('');
      await loadData();
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to provision college: ${newCollegeName}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleCollegeStatus = async (col: College) => {
    if (togglingCollegeId) return;
    const nextStatus = col.status === 'active' ? 'inactive' : 'active';
    setTogglingCollegeId(col.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await api.superAdmin.updateCollege(col.id, { status: nextStatus });
      setSuccessMsg(`${col.name} marked ${nextStatus}.`);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err?.message || `Unable to update ${col.name} status.`);
    } finally {
      setTogglingCollegeId(null);
    }
  };

  const handleRevokeMySessions = async () => {
    if (revokingSessions) return;
    setRevokingSessions(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await api.devices.logoutAll();
      setSuccessMsg(res?.message || `Revoked ${res?.revokedCount ?? 0} active session(s).`);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to revoke active sessions.');
    } finally {
      setRevokingSessions(false);
    }
  };

  const handleSavePlatformConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingConfig) return;
    setSavingConfig(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await api.superAdmin.config.update(platformConfig);
      if (res?.config) setPlatformConfig((prev) => ({ ...prev, ...res.config }));
      setSuccessMsg(res?.message || 'Platform configuration updated.');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to update platform configuration.');
    } finally {
      setSavingConfig(false);
    }
  };

  const failureEntries = Object.entries(accuracyData.failureBreakdown || {});

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Global Governance"
        title="Super Admin Control Plane"
        subtitle="Multi-college tenant partition management, platform cluster health, global biometrics telemetry, and cross-organization security."
      />

      {successMsg && (
        <div role="status" className="mb-6 flex items-center justify-between gap-2 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300 font-mono">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg('')} className="text-emerald-200 hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && !showCreateModal && (
        <div role="alert" className="mb-6 flex items-center justify-between gap-2 rounded-[6px] border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300 font-mono">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={loadData} className="text-red-200 underline">
            Retry
          </button>
        </div>
      )}

      {/* KPI Top Bar */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 mb-8">
          {[
            {
              label: 'Active Tenants',
              value: globalStats.totalColleges,
              icon: Building2,
              sub: `${colleges.length} total partition(s)`,
            },
            {
              label: 'Managed Students',
              value: globalStats.totalStudents.toLocaleString(),
              icon: Users,
              sub: `${globalStats.totalTeachers} faculty Â· ${globalStats.totalUsers} users`,
            },
            {
              label: 'Total Attendance Scans',
              value: globalStats.dailyScans.toLocaleString(),
              icon: Activity,
              sub: `Precision ${globalStats.biometricPrecision}%`,
            },
            {
              label: 'Global Attendance Rate',
              value: `${globalStats.avgComplianceRate}%`,
              icon: TrendingUp,
              sub: 'Across recorded logs',
            },
            {
              label: 'Active Kiosks',
              value: globalStats.activeSensors,
              icon: Cpu,
              sub: 'Registered active devices',
            },
          ].map((stat) => (
            <Card key={stat.label} className="p-4 border-white/[0.08] bg-surface/80">
              <div className="flex items-center justify-between text-faint mb-2">
                <span className="font-mono text-[11px] uppercase tracking-wider">{stat.label}</span>
                <stat.icon className="h-4 w-4 text-accent" />
              </div>
              <div className="font-display text-xl font-bold text-hi">{stat.value}</div>
              <div className="text-[10px] font-mono text-mid mt-1 truncate">{stat.sub}</div>
            </Card>
          ))}
        </div>

        {/* Navigation Tabs */}
            <div className="flex flex-col gap-3 border-b border-white/[0.08] pb-4 mb-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
                {[
                  { key: 'colleges', label: 'Multi-College Tenants', icon: Building2 },
                  { key: 'admins', label: 'Campus Administrators', icon: Users },
                  { key: 'accuracy', label: 'Accuracy & Biometrics', icon: Cpu },
                  { key: 'health', label: 'Cluster Health & Probes', icon: Server },
                  { key: 'security', label: 'Global Security & Sessions', icon: ShieldAlert },
                  { key: 'config', label: 'Config & Live Scans', icon: Sliders },
                  { key: 'enterprise', label: 'Enterprise & Billing', icon: Briefcase },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key as any)}
                    className={`shrink-0 whitespace-nowrap flex items-center gap-2 rounded-[6px] px-4 py-2 text-xs font-semibold transition-all cursor-pointer ${activeTab === tab.key
                        ? 'bg-accent text-[#050507] shadow-lg shadow-accent/20'
                        : 'bg-white/[0.03] text-mid hover:bg-white/[0.06] hover:text-hi'
                      }`}
                  >
                    <tab.icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button variant="ghost" className="px-3 py-1.5 text-xs" onClick={loadData} disabled={loading}>
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Sync
                </Button>
                <Button className="px-3 py-1.5 text-xs" onClick={() => setShowCreateModal(true)}>
                  <Plus className="h-3.5 w-3.5" /> Onboard College
                </Button>
              </div>
            </div>

            {/* Tab 1: Colleges */}
            {activeTab === 'colleges' && (
              <Card className="p-6">
                <CardHeader
                  icon={<Building2 className="h-5 w-5 text-accent" />}
                  title="Multi-Tenant College Directory"
                  subtitle="Isolated institutional partitions with per-tenant configuration, kiosk counts, and status controls."
                />
                <div className="overflow-x-auto mt-4">
                    <table className="min-w-[640px] w-full text-left text-xs">
                      <thead className="border-b border-white/[0.08] font-mono uppercase text-faint">
                        <tr>
                          <th className="py-3 px-4">College Name</th>
                          <th className="py-3 px-4">Partition Code</th>
                          <th className="py-3 px-4">Tier / Plan</th>
                          <th className="py-3 px-4">Students</th>
                          <th className="py-3 px-4">Kiosks / Today</th>
                          <th className="py-3 px-4">Status</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.04]">
                        {colleges.length === 0 ? (
                          <tr>
                            <td colSpan={7} className="py-8 text-center font-mono text-faint">
                              {loading ? 'Loading institutional tenants...' : 'No institutional tenants provisioned yet.'}
                            </td>
                          </tr>
                        ) : (
                          colleges.map((col) => {
                            const isActive = col.status === 'active';
                            return (
                              <tr key={col.id} className="hover:bg-white/[0.02]">
                                <td className="py-3.5 px-4 font-semibold text-hi">
                                  <div className="flex items-center gap-2">
                                    <div className="h-7 w-7 shrink-0 rounded-[6px] bg-accent/10 border border-accent/20 flex items-center justify-center text-accent font-bold">
                                      {(col.name || 'C').slice(0, 1).toUpperCase()}
                                    </div>
                                    <div>
                                      <div>{col.name}</div>
                                      {col.adminEmail && (
                                        <div className="font-mono text-[10px] font-normal text-faint">{col.adminEmail}</div>
                                      )}
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 font-mono text-accent">{col.code}</td>
                                <td className="py-3.5 px-4">
                                  <span className="rounded-[6px] bg-white/[0.05] border border-white/10 px-2.5 py-1 text-[11px] font-mono text-mid">
                                    {col.plan}
                                  </span>
                                </td>
                                <td className="py-3.5 px-4 font-mono text-hi">{col.activeStudents.toLocaleString()}</td>
                                <td className="py-3.5 px-4 font-mono text-mid">
                                  {col.activeKiosks} Â· {col.attendanceRateToday}
                                </td>
                                <td className="py-3.5 px-4">
                                  <Badge tone={isActive ? 'success' : 'warning'}>
                                    {isActive ? 'Active' : 'Inactive'}
                                  </Badge>
                                </td>
                                <td className="py-3.5 px-4 text-right">
                                  <button
                                    type="button"
                                    disabled={togglingCollegeId === col.id}
                                    onClick={() => handleToggleCollegeStatus(col)}
                                    className="text-xs font-mono text-accent hover:underline disabled:opacity-50 cursor-pointer"
                                  >
                                    {togglingCollegeId === col.id
                                      ? 'Updating...'
                                      : isActive
                                        ? 'Suspend Tenant'
                                        : 'Activate Tenant'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                </div>
              </Card>
            )}

            {/* Tab 2: Admins */}
            {activeTab === 'admins' && (
              <Card className="p-6">
                <CardHeader
                  icon={<Users className="h-5 w-5 text-accent" />}
                  title="Institutional Campus Administrators"
                  subtitle="Privileged accounts with administrative or governance roles across the platform."
                />
                <div className="overflow-x-auto mt-4">
                    <table className="min-w-[580px] w-full text-left text-xs">
                      <thead className="border-b border-white/[0.08] font-mono uppercase text-faint">
                        <tr>
                          <th className="py-3 px-4">Administrator</th>
                          <th className="py-3 px-4">Department / Scope</th>
                          <th className="py-3 px-4">RBAC Role</th>
                          <th className="py-3 px-4">Biometric Profile</th>
                          <th className="py-3 px-4">Provisioned</th>
                          <th className="py-3 px-4 text-right">Governance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.04]">
                        {admins.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center font-mono text-faint">
                              {loading ? 'Loading administrators...' : 'No administrator accounts found.'}
                            </td>
                          </tr>
                        ) : (
                          admins.map((adm) => (
                            <tr key={adm.id} className="hover:bg-white/[0.02]">
                              <td className="py-3.5 px-4">
                                <div className="font-semibold text-hi">{adm.name}</div>
                                <div className="font-mono text-[11px] text-faint">{adm.email}</div>
                              </td>
                              <td className="py-3.5 px-4 font-mono text-accent">{adm.department}</td>
                              <td className="py-3.5 px-4 font-mono text-mid">{adm.role}</td>
                              <td className="py-3.5 px-4">
                                <Badge tone={adm.biometricRegistered ? 'success' : 'neutral'}>
                                  {adm.biometricRegistered ? 'Enrolled' : 'Not Enrolled'}
                                </Badge>
                              </td>
                              <td className="py-3.5 px-4 font-mono text-faint">{adm.createdAt}</td>
                              <td className="py-3.5 px-4 text-right">
                                <Link href="/admin/faculty" className="text-xs font-mono text-accent hover:underline">
                                  Manage Roles â†’
                                </Link>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                </div>
              </Card>
            )}

            {/* Tab 3: Accuracy & Biometrics */}
            {activeTab === 'accuracy' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <Card className="p-5 border-emerald-500/20 bg-emerald-950/10">
                    <div className="text-[11px] font-mono uppercase text-emerald-400 mb-1">Overall Accuracy</div>
                    <div className="text-2xl font-bold font-display text-emerald-300">{accuracyData.overallAccuracy}%</div>
                    <div className="text-[10px] font-mono text-faint mt-1">Last 7 days biometric window</div>
                  </Card>
                  <Card className="p-5 border-blue-500/20 bg-blue-950/10">
                    <div className="text-[11px] font-mono uppercase text-blue-400 mb-1">Success Rate</div>
                    <div className="text-2xl font-bold font-display text-blue-300">{accuracyData.successRate}%</div>
                    <div className="text-[10px] font-mono text-faint mt-1">{accuracyData.totalAttempts.toLocaleString()} attempts logged</div>
                  </Card>
                  <Card className="p-5 border-purple-500/20 bg-purple-950/10">
                    <div className="text-[11px] font-mono uppercase text-purple-400 mb-1">Estimated FAR</div>
                    <div className="text-2xl font-bold font-display text-purple-300">{Number(accuracyData.estimatedFar).toFixed(3)}%</div>
                    <div className="text-[10px] font-mono text-faint mt-1">False Acceptance Rate</div>
                  </Card>
                  <Card className="p-5 border-amber-500/20 bg-amber-950/10">
                    <div className="text-[11px] font-mono uppercase text-amber-400 mb-1">Estimated FRR</div>
                    <div className="text-2xl font-bold font-display text-amber-300">{Number(accuracyData.estimatedFrr).toFixed(2)}%</div>
                    <div className="text-[10px] font-mono text-faint mt-1">False Rejection Rate</div>
                  </Card>
                </div>

                <Card className="p-6">
                  <CardHeader
                    icon={<Cpu className="h-5 w-5 text-accent" />}
                    title="Biometric Recognition Engine & Telemetry"
                    subtitle={`Model architecture: ${accuracyData.biometricEngine}`}
                  />
                  <div className="mt-4 grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-[6px] border border-white/[0.06] bg-white/[0.02] p-4">
                      <h4 className="font-semibold text-hi text-sm mb-3">Verification Failure Breakdown</h4>
                      <div className="space-y-3 font-mono text-xs">
                        {failureEntries.length > 0 ? (
                          failureEntries.map(([key, count]) => (
                            <div key={key} className="flex items-center justify-between">
                              <span className="text-mid">{FAILURE_REASON_LABELS[key] || key}</span>
                              <span className="text-hi font-bold">{Number(count || 0).toLocaleString()}</span>
                            </div>
                          ))
                        ) : (
                          <p className="text-faint text-xs">No verification failure events recorded in this interval.</p>
                        )}
                      </div>
                    </div>

                    <div className="rounded-[6px] border border-white/[0.06] bg-white/[0.02] p-4">
                      <h4 className="font-semibold text-hi text-sm mb-3">Core Attendance Engine Integrity</h4>
                      <div className="space-y-2.5 font-mono text-xs text-mid">
                        <div className="flex items-center justify-between pb-2 border-b border-white/5">
                          <span>Biometric Model:</span>
                          <span className="text-emerald-400 font-bold">{accuracyData.biometricEngine}</span>
                        </div>
                        <div className="flex items-center justify-between pb-2 border-b border-white/5">
                          <span>Embedding Dimension:</span>
                          <span className="text-hi">512-D L2 Normalized</span>
                        </div>
                        <div className="flex items-center justify-between pb-2 border-b border-white/5">
                          <span>Default Cosine Threshold:</span>
                          <span className="text-accent font-bold">0.60 (Configurable)</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Liveness Mode:</span>
                          <span className="text-emerald-400">{accuracyData.livenessDetection || 'Client-assisted + Lighting Heuristics'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </Card>
              </div>
            )}

            {/* Tab 4: Health */}
            {activeTab === 'health' && (
              <Card className="p-6">
                <CardHeader
                  icon={<Server className="h-5 w-5 text-accent" />}
                  title="Cluster Observability & Probes"
                  subtitle="Live backend service status reported by /api/v1/super-admin/health-overview."
                />
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
                  {healthData ? (
                    Object.entries(healthData).map(([key, val]: [string, any]) => {
                      const statusText = String(val?.status || val || 'unknown');
                      const healthy = /health|connect|ready|ok|redis|memory/i.test(statusText);
                      return (
                        <div key={key} className="rounded-[6px] border border-white/[0.08] bg-white/[0.02] p-4">
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="font-semibold text-hi text-xs capitalize">
                              {key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim()}
                            </span>
                            <Badge tone={healthy ? 'success' : 'warning'}>{statusText}</Badge>
                          </div>
                          {typeof val?.uptime === 'number' && (
                            <div className="text-[11px] font-mono text-faint">Uptime: {Math.round(val.uptime)}s</div>
                          )}
                          {val?.host && (
                            <div className="text-[11px] font-mono text-faint truncate">Host: {val.host}</div>
                          )}
                          {typeof val?.processed === 'number' && (
                            <div className="text-[11px] font-mono text-faint">Jobs processed: {val.processed}</div>
                          )}
                        </div>
                      );
                    })
                  ) : (
                    <p className="text-xs text-faint col-span-full">
                      {loading ? 'Querying service probes...' : 'Health telemetry unavailable.'}
                    </p>
                  )}
                </div>
              </Card>
            )}

            {/* Tab 5: Security */}
            {activeTab === 'security' && (
              <Card className="p-6">
                <CardHeader
                  icon={<ShieldAlert className="h-5 w-5 text-accent" />}
                  title="Global Security Sentinel & Session Control"
                  subtitle={`Active sessions tracked: ${securityData.activeSessionsCount.toLocaleString()} Â· Recent security logs: ${securityData.recentAlerts.length}`}
                />
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-4">
                  <div className="rounded-[6px] border border-white/[0.06] bg-white/[0.02] p-4">
                    <h4 className="font-semibold text-hi text-sm mb-3">Recent Platform Security Events</h4>
                    {securityData.recentAlerts.length === 0 ? (
                      <p className="text-xs text-faint font-mono">No recent security alerts recorded.</p>
                    ) : (
                      <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                        {securityData.recentAlerts.slice(0, 8).map((evt: any, idx: number) => (
                          <div key={evt._id || evt.id || idx} className="flex items-center justify-between gap-3 rounded-[6px] border border-white/5 bg-black/20 px-3 py-2 text-xs">
                            <div className="min-w-0">
                              <p className="font-medium text-hi truncate">{evt.type || evt.action || 'Security Event'}</p>
                              <p className="font-mono text-[10px] text-faint truncate">
                                {evt.location || evt.ip_address || 'System'} Â· {evt.timestamp ? new Date(evt.timestamp).toLocaleString() : 'â€”'}
                              </p>
                            </div>
                            <Badge tone={evt.status === 'Resolved' ? 'success' : 'warning'}>{evt.status || 'Logged'}</Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-[6px] border border-white/[0.06] bg-white/[0.02] p-4 flex flex-col justify-between gap-4">
                    <div>
                      <h4 className="font-semibold text-hi text-sm mb-3">Security & Governance Actions</h4>
                      <ul className="space-y-2 font-mono text-xs text-mid">
                        <li className="flex items-center gap-2 text-emerald-400">
                          <CheckCircle2 className="h-4 w-4 shrink-0" /> Active User Sessions: {securityData.activeSessionsCount.toLocaleString()}
                        </li>
                        <li className="flex items-center gap-2 text-emerald-400">
                          <CheckCircle2 className="h-4 w-4 shrink-0" /> Dual-token rotation & brute-force lockout active
                        </li>
                        <li className="flex items-center gap-2 text-emerald-400">
                          <CheckCircle2 className="h-4 w-4 shrink-0" /> Multi-tenant IDOR & RBAC enforcement enabled
                        </li>
                      </ul>
                    </div>
                    <div className="space-y-2.5">
                      <Button
                        variant="danger"
                        onClick={handleRevokeMySessions}
                        disabled={revokingSessions}
                        className="w-full text-xs font-mono justify-center"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        {revokingSessions ? 'Revoking Sessions...' : 'Revoke My Active Device Sessions'}
                      </Button>
                      <div className="grid grid-cols-2 gap-2">
                        <Link href="/admin/security" className="btn-pill-glass h-9 justify-center text-xs font-mono">
                          Incident Queue â†’
                        </Link>
                        <Link href="/admin/governance" className="btn-pill-glass h-9 justify-center text-xs font-mono">
                          Audit Logs â†’
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              </Card>
            )}

            {/* Tab 6: Platform Config & Global Live Scans */}
            {activeTab === 'config' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <Card className="p-6 lg:col-span-5">
                  <CardHeader
                    icon={<Sliders className="h-5 w-5 text-accent" />}
                    title="Global Platform Parameters"
                    subtitle="Runtime platform defaults managed via /api/v1/super-admin/config"
                  />
                  <form onSubmit={handleSavePlatformConfig} className="mt-4 space-y-4 text-xs">
                    <div>
                      <div className="flex justify-between mb-1">
                        <label className="font-mono text-[11px] uppercase text-faint">Face Match Threshold</label>
                        <span className="font-mono font-bold text-accent">{platformConfig.faceMatchThreshold.toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0.50"
                        max="0.90"
                        step="0.01"
                        value={platformConfig.faceMatchThreshold}
                        onChange={(e) => setPlatformConfig((p) => ({ ...p, faceMatchThreshold: parseFloat(e.target.value) }))}
                        className="w-full accent-accent cursor-pointer"
                      />
                    </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">Session Timeout (Min)</label>
                          <input
                            type="number"
                            min={5}
                            max={1440}
                            value={platformConfig.sessionTimeoutMinutes}
                            onChange={(e) => setPlatformConfig((p) => ({ ...p, sessionTimeoutMinutes: Number(e.target.value) }))}
                            className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 text-base sm:text-xs text-hi"
                          />
                        </div>
                        <div>
                          <label className="block font-mono text-[10.5px] uppercase text-faint mb-1">Max Failed Logins</label>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={platformConfig.maxDailyFailedLogins}
                            onChange={(e) => setPlatformConfig((p) => ({ ...p, maxDailyFailedLogins: Number(e.target.value) }))}
                            className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3 py-2 text-base sm:text-xs text-hi"
                          />
                        </div>
                      </div>
                      <label className="flex items-center justify-between rounded-[6px] border border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-mid cursor-pointer">
                        <span>Multi-Tenant Partition Isolation</span>
                        <input
                          type="checkbox"
                          checked={platformConfig.multiTenantMode}
                          onChange={(e) => setPlatformConfig((p) => ({ ...p, multiTenantMode: e.target.checked }))}
                          className="accent-accent"
                        />
                      </label>
                      <Button type="submit" loading={savingConfig} disabled={savingConfig} className="w-full justify-center text-xs">
                        Save Platform Config
                      </Button>
                  </form>
                </Card>

                <Card className="p-6 lg:col-span-7">
                  <CardHeader
                    icon={<Radio className="h-5 w-5 text-emerald-400" />}
                    title="Global Recent Attendance Scans"
                    subtitle="Latest 25 verified check-ins across all tenants (/api/v1/super-admin/global-attendance)"
                  />
                  <div className="overflow-x-auto mt-4">
                      <table className="min-w-[540px] w-full text-left text-xs">
                        <thead className="border-b border-white/[0.08] font-mono uppercase text-faint">
                          <tr>
                            <th className="py-2.5 px-3">Student</th>
                            <th className="py-2.5 px-3">Method</th>
                            <th className="py-2.5 px-3">Lighting</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-3 text-right">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04]">
                          {recentScans.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-8 text-center font-mono text-faint">
                                No global attendance scans recorded yet.
                              </td>
                            </tr>
                          ) : (
                            recentScans.map((scan: any) => (
                              <tr key={scan.id} className="hover:bg-white/[0.02]">
                                <td className="py-2.5 px-3 font-mono text-hi">{scan.studentEmail}</td>
                                <td className="py-2.5 px-3 font-mono text-accent">{scan.verifiedBy || 'â€”'}</td>
                                <td className="py-2.5 px-3 text-mid">{scan.lighting || 'Good'}</td>
                                <td className="py-2.5 px-3">
                                  <Badge tone={scan.status === 'Present' ? 'success' : 'warning'}>{scan.status}</Badge>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono text-faint">
                                  {scan.timestamp ? new Date(scan.timestamp).toLocaleString() : 'â€”'}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                  </div>
                </Card>
              </div>
            )}

            {/* Tab 7: Enterprise & Commercial Ops */}
            {activeTab === 'enterprise' && (
              <EnterpriseOpsTab colleges={colleges.map((c) => ({ code: c.code, name: c.name }))} />
            )}

            {/* Onboard Modal */}
            {showCreateModal && (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
                role="dialog"
                aria-modal="true"
                aria-labelledby="onboard-college-title"
                onClick={(e) => {
                  if (e.target === e.currentTarget && !submitting) setShowCreateModal(false);
                }}
              >
                  <div className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[8px] border border-white/10 bg-[#0d0d12] p-5 sm:p-6 shadow-2xl">
                    <h3 id="onboard-college-title" className="font-display text-lg font-bold text-white mb-2">
                      Onboard New University Tenant
                    </h3>
                    <p className="text-xs text-mid mb-4">
                      Allocates an isolated tenant partition code and initial institutional administrator email.
                    </p>
                    {errorMsg && (
                      <div role="alert" className="mb-4 rounded-[6px] border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                        {errorMsg}
                      </div>
                    )}
                    <form onSubmit={handleCreateCollege} className="space-y-4">
                      <div>
                        <label className="block text-[11px] font-mono uppercase text-faint mb-1">University / College Name</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g., Cambridge Institute of Technology"
                          value={newCollegeName}
                          onChange={(e) => setNewCollegeName(e.target.value)}
                          className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3.5 py-2 text-base sm:text-xs text-white focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-mono uppercase text-faint mb-1">Tenant Code (Uppercase)</label>
                        <input
                          type="text"
                          required
                          placeholder="e.g., CIT-UK"
                          value={newCollegeCode}
                          onChange={(e) => setNewCollegeCode(e.target.value)}
                          className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3.5 py-2 text-base sm:text-xs text-white font-mono focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-mono uppercase text-faint mb-1">Initial Administrator Email</label>
                        <input
                          type="email"
                          placeholder="admin@cit.edu"
                          value={newAdminEmail}
                          onChange={(e) => setNewAdminEmail(e.target.value)}
                          className="w-full rounded-[6px] border border-white/10 bg-white/[0.04] px-3.5 py-2 text-base sm:text-xs text-white focus:border-accent focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-mono uppercase text-faint mb-1">Subscription Tier</label>
                        <select
                          value={newCollegePlan}
                          onChange={(e) => setNewCollegePlan(e.target.value)}
                          className="w-full rounded-[6px] border border-white/10 bg-surface px-3 py-2 text-base sm:text-xs text-white focus:border-accent focus:outline-none"
                        >
                          <option value="Standard Tier">Standard Tier (Up to 5,000 Students)</option>
                          <option value="Enterprise Pro">Enterprise Pro (Up to 25,000 Students)</option>
                          <option value="Enterprise Ultra">Enterprise Ultra (Unlimited + Dedicated GPU Core)</option>
                        </select>
                      </div>
                      <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
                        <Button variant="ghost" className="px-3 py-1.5 text-xs" type="button" disabled={submitting} onClick={() => setShowCreateModal(false)}>
                          Cancel
                        </Button>
                        <Button className="px-3 py-1.5 text-xs" type="submit" loading={submitting} disabled={submitting}>
                          Provision Tenant
                        </Button>
                      </div>
                    </form>
                  </div>
                </div>
      )}
              </DashboardLayout>
            );
}
