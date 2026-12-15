'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { AccountSecurityCard } from '@/components/auth/AccountSecurityCard';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { MotionPage } from '@/lib/motion';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import { api, ApiError } from '@/lib/api';
import { KeyRound, Laptop, LogOut, ShieldCheck, Activity } from 'lucide-react';

export function StudentSecurityView() {
  const { user, logout } = useAuth();
  const qc = useQueryClient();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [devMsg, setDevMsg] = useState<{ ok: boolean; msg: string } | null>(null);

  const { data: devData, isLoading: devLoading } = useQuery({
    queryKey: [...studentKeys.all(user?.email), 'security-devices'],
    queryFn: ({ signal }) => api.devices.list(signal),
    enabled: Boolean(user?.email),
    staleTime: 25_000,
    select: (res) => res?.devices || [],
  });

  const { data: activityEvents = [], isLoading: actLoading } = useQuery({
    queryKey: studentKeys.securityActivity(user?.email),
    queryFn: ({ signal }) => api.student.securityActivity(signal),
    enabled: Boolean(user?.email),
    staleTime: 25_000,
    select: (res) => res?.data?.events || [],
  });

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (newPassword.length < 8) {
      setPwMsg({ ok: false, msg: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ ok: false, msg: 'Passwords do not match.' });
      return;
    }
    setPwBusy(true);
    try {
      await api.auth.changePassword({ current_password: currentPassword, new_password: newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg({ ok: true, msg: 'Password updated successfully.' });
    } catch (err) {
      setPwMsg({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to update password.' });
    } finally {
      setPwBusy(false);
    }
  };

  const handleDisconnect = async (id: string) => {
    setDevMsg(null);
    try {
      await api.devices.disconnect(id);
      await qc.invalidateQueries({ queryKey: [...studentKeys.all(user?.email), 'security-devices'] });
      setDevMsg({ ok: true, msg: 'Device session revoked.' });
    } catch (err) {
      setDevMsg({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to revoke session.' });
    }
  };

  const handleLogoutAll = async () => {
    setDevMsg(null);
    try {
      await api.devices.logoutAll();
      await qc.invalidateQueries({ queryKey: [...studentKeys.all(user?.email), 'security-devices'] });
      setDevMsg({ ok: true, msg: 'All other active sessions terminated.' });
    } catch (err) {
      setDevMsg({ ok: false, msg: err instanceof ApiError ? err.message : 'Unable to revoke sessions.' });
    }
  };

  const devices: any[] = devData || [];

  return (
    <DashboardLayout>
      <MotionPage>
        <PageHeader
          kicker="Account Â· Security"
          title="Security & Active Devices"
          subtitle="Manage your password, OAuth links, active login sessions, and recent security activity."
          actions={
            <Button variant="danger" onClick={logout} className="min-h-0 h-9 px-4 text-xs">
              <LogOut className="h-3.5 w-3.5" /> Sign Out Current Session
            </Button>
          }
        />

        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="p-6">
              <CardHeader icon={<KeyRound className="h-5 w-5 text-accent" />} title="Change Password" subtitle="Requires your current password for verification" />
              <form onSubmit={handlePasswordChange} className="space-y-3.5">
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  required
                  className="input-bytune w-full text-sm"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  required
                  className="input-bytune w-full text-sm"
                />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm new password"
                  required
                  className="input-bytune w-full text-sm"
                />
                {pwMsg && (
                  <p className={`text-xs ${pwMsg.ok ? 'text-emerald-400' : 'text-red-300'}`}>{pwMsg.msg}</p>
                )}
                <Button type="submit" loading={pwBusy} className="w-full py-2.5 text-xs">Update Password</Button>
              </form>
            </Card>

            <AccountSecurityCard />
          </div>

          <Card className="p-6">
            <CardHeader
              icon={<Laptop className="h-5 w-5 text-accent" />}
              title="Active Sessions & Linked Devices"
              subtitle="Revoke unfamiliar browsers or devices immediately"
              right={
                devices.length > 0 ? (
                  <Button variant="danger" onClick={handleLogoutAll} className="min-h-0 h-8 px-3 text-xs">
                    Sign Out Other Devices
                  </Button>
                ) : undefined
              }
            />
            {devMsg && (
              <p className={`mb-3 text-xs ${devMsg.ok ? 'text-emerald-400' : 'text-red-300'}`}>{devMsg.msg}</p>
            )}
            {devLoading ? (
              <SkeletonCard />
            ) : devices.length === 0 ? (
              <p className="text-xs text-mid">No active secondary sessions registered.</p>
            ) : (
              <div className="space-y-2.5">
                {devices.map((d: any) => (
                  <div key={d.id || d._id} className="rounded-[6px] border border-edge bg-surface/50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-hi">{d.device_name || d.browser || 'Authenticated Session'}</span>
                        {d.is_current && <Badge tone="success">Current</Badge>}
                      </div>
                      <p className="font-mono text-[10.5px] text-faint mt-0.5">
                        {d.ip_address || 'IP masked'} Â· Last active {d.last_active ? new Date(d.last_active).toLocaleString() : 'recently'}
                      </p>
                    </div>
                    {!d.is_current && (
                      <Button variant="danger" onClick={() => handleDisconnect(d.id || d._id)} className="min-h-0 h-7 px-3 text-[11px]">
                        Revoke
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-6">
            <CardHeader
              icon={<Activity className="h-5 w-5 text-accent" />}
              title="Recent Security & Account Activity"
              subtitle="Authoritative audit log scoped strictly to your account"
              right={<ShieldCheck className="h-4 w-4 text-emerald-400" />}
            />
            {actLoading ? (
              <SkeletonCard />
            ) : activityEvents.length === 0 ? (
              <p className="text-xs text-mid">No security events logged yet.</p>
            ) : (
              <div className="space-y-2">
                {activityEvents.slice(0, 15).map((ev: any) => (
                  <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[6px] border border-edge/60 bg-white/[0.02] px-3.5 py-2.5 text-xs">
                    <span className="font-mono text-hi">{ev.action}</span>
                    <span className="font-mono text-[10.5px] text-faint">
                      {ev.ip_address || 'Campus'} Â· {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </MotionPage>
    </DashboardLayout>
  );
}
