'use client';

import React, { useState, useEffect, useId, useRef } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { useAuth } from '@/contexts/AuthContext';
import { studentKeys } from '@/core/query/queryKeys';
import {
  UserRound, Mail, Phone, Building2, Hash, ShieldCheck, Save, CheckCircle2,
  ScanFace, Upload, Laptop, Smartphone, Trash2, LogOut, Shield, KeyRound, BellRing, Download,
} from 'lucide-react';
import { ApiError, resolveMediaUrl } from '@/lib/api';
import { AccountSecurityCard } from '@/components/auth/AccountSecurityCard';
import { studentProfileApi } from '../profile.api';
import {
  useStudentProfileExtrasQuery,
  useUpdateProfileMutation,
  useUploadAvatarMutation,
  useDeleteBiometricMutation,
  useDisconnectDeviceMutation,
  useLogoutAllDevicesMutation,
  useUpdateNotificationPreferencesMutation,
} from '../profile.queries';

const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/jpg']);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

export function StudentProfileView() {
  const { user, updateUser, logout } = useAuth();
  const qc = useQueryClient();
  const nameId = useId();
  const phoneId = useId();
  const emailId = useId();
  const langId = useId();

  const profile = user || { id: '', name: '', email: '', phone: '', avatar: '', role: 'student' as const };
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone || '');
  const [language, setLanguage] = useState(profile.language_preference || 'English');
  const [avatar, setAvatar] = useState(profile.avatar || '');
  const [profileDirty, setProfileDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [uploadError, setUploadError] = useState('');
  const lastSnapshotRef = useRef<string>('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [prefs, setPrefs] = useState({ email: true, push: true, in_app: true, shortage_alerts: true });
  const [prefsMsg, setPrefsMsg] = useState('');
  const [bioMsg, setBioMsg] = useState('');
  const [confirmBioDelete, setConfirmBioDelete] = useState(false);
  const [deviceMsg, setDeviceMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [privacyMsg, setPrivacyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [deleteReqBusy, setDeleteReqBusy] = useState(false);
  const [confirmDeletionReq, setConfirmDeletionReq] = useState(false);

  const { data: extras, isLoading: extrasLoading, isError: extrasError } = useStudentProfileExtrasQuery(user?.email);
  const updateProfileMut = useUpdateProfileMutation(user?.email);
  const uploadAvatarMut = useUploadAvatarMutation(user?.email);
  const deleteBioMut = useDeleteBiometricMutation(user?.email);
  const disconnectDeviceMut = useDisconnectDeviceMutation(user?.email);
  const logoutAllMut = useLogoutAllDevicesMutation(user?.email);
  const updatePrefsMut = useUpdateNotificationPreferencesMutation(user?.email);

  const devices = extras?.devices ?? [];
  const bioStatus = extras?.bioStatus ?? null;

  useEffect(() => {
    if (!user) return;
    const snap = `${user.id}|${user.name || ''}|${user.phone || ''}|${user.language_preference || 'English'}|${user.avatar || ''}`;
    if (snap === lastSnapshotRef.current) return;
    lastSnapshotRef.current = snap;
    if (!profileDirty) {
      setName(user.name || '');
      setPhone(user.phone || '');
      setLanguage(user.language_preference || 'English');
    }
    setAvatar(user.avatar || '');
  }, [user, profileDirty]);

  useEffect(() => {
    if (extras?.notificationPreferences) {
      const p = extras.notificationPreferences;
      setPrefs({
        email: p.email !== false,
        push: p.push !== false,
        in_app: p.in_app !== false,
        shortage_alerts: p.shortage_alerts !== false,
      });
    }
  }, [extras?.notificationPreferences]);

  const handleDisconnectDevice = async (id: string) => {
    if (disconnectingId) return;
    setDisconnectingId(id);
    setDeviceMsg(null);
    try {
      await disconnectDeviceMut.mutateAsync(id);
      setDeviceMsg({ ok: true, text: 'Device session revoked successfully.' });
    } catch (err: unknown) {
      setDeviceMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Failed to disconnect device.' });
    } finally {
      setDisconnectingId(null);
      setTimeout(() => setDeviceMsg(null), 3500);
    }
  };

  const handleLogoutAllDevices = async () => {
    setConfirmRevokeAll(false);
    setDeviceMsg(null);
    try {
      await logoutAllMut.mutateAsync();
      setDeviceMsg({ ok: true, text: 'All active sessions revoked. Signing outâ€¦' });
      logout();
    } catch (err: unknown) {
      setDeviceMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Failed to terminate active sessions.' });
      setTimeout(() => setDeviceMsg(null), 3500);
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError('');
    if (!name.trim()) {
      setSaveError('Full name is required.');
      return;
    }
    try {
      await updateProfileMut.mutateAsync({ full_name: name.trim(), phone: phone.trim(), language_preference: language });
      setProfileDirty(false);
      updateUser({ name: name.trim(), phone: phone.trim(), language_preference: language });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err: unknown) {
      setSaveError(err instanceof ApiError ? err.message : 'Failed to update profile.');
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    if (!ALLOWED_AVATAR_TYPES.has(file.type.toLowerCase())) {
      setUploadError('Only JPEG, PNG, and WebP images are accepted.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setUploadError('Image exceeds the 2 MB limit.');
      e.target.value = '';
      return;
    }
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await uploadAvatarMut.mutateAsync(fd);
      const nextAvatar = resolveMediaUrl(res?.profilePhotoUrl || res?.avatar_url || '');
      if (nextAvatar) {
        setAvatar(nextAvatar);
        updateUser({ avatar: nextAvatar });
      }
    } catch (err: unknown) {
      setUploadError(err instanceof ApiError ? err.message : 'Failed to upload photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    if (!currentPassword) {
      setPwMsg({ ok: false, text: 'Enter your current password.' });
      return;
    }
    if (newPassword.length < 8) {
      setPwMsg({ ok: false, text: 'New password must be at least 8 characters.' });
      return;
    }
    if (
      newPassword.length < 12 &&
      (!/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/[0-9]/.test(newPassword) || !/[^A-Za-z0-9]/.test(newPassword))
    ) {
      setPwMsg({ ok: false, text: 'Passwords under 12 characters require uppercase, lowercase, number, and symbol.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMsg({ ok: false, text: 'New password and confirmation do not match.' });
      return;
    }
    setPwBusy(true);
    try {
      await studentProfileApi.changePassword({ current_password: currentPassword, new_password: newPassword });
      setPwMsg({ ok: true, text: 'Password updated. Other device sessions were signed out.' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      if (user?.email) {
        qc.invalidateQueries({ queryKey: studentKeys.profileExtras(user.email) });
      }
    } catch (err: unknown) {
      setPwMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Failed to update password.' });
    } finally {
      setPwBusy(false);
    }
  };

  const togglePref = async (key: keyof typeof prefs) => {
    if (updatePrefsMut.isPending) return;
    const prev = prefs;
    const next = { ...prev, [key]: !prev[key] };
    setPrefs(next);
    setPrefsMsg('');
    try {
      await updatePrefsMut.mutateAsync(next);
      setPrefsMsg('Preferences saved.');
      setTimeout(() => setPrefsMsg(''), 2000);
    } catch {
      setPrefs(prev);
      setPrefsMsg('Failed to update preferences.');
    }
  };

  const handleDeleteBiometric = async () => {
    setConfirmBioDelete(false);
    try {
      await deleteBioMut.mutateAsync();
      updateUser({ biometric_registered: false });
      setBioMsg('Biometric template deleted and consent withdrawn.');
    } catch (err: unknown) {
      setBioMsg(err instanceof ApiError ? err.message : 'Failed to delete biometric data.');
    }
  };

  const handleExportPersonalData = async () => {
    if (exportBusy) return;
    setExportBusy(true);
    setPrivacyMsg(null);
    try {
      const data = await studentProfileApi.exportPrivacyData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `smartface_personal_data_${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setPrivacyMsg({ ok: true, text: 'Personal data export downloaded (biometric embeddings excluded).' });
    } catch (err: unknown) {
      setPrivacyMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Unable to export personal data.' });
    } finally {
      setExportBusy(false);
    }
  };

  const handleDeletionRequest = async () => {
    if (deleteReqBusy) return;
    setConfirmDeletionReq(false);
    setDeleteReqBusy(true);
    setPrivacyMsg(null);
    try {
      const res = await studentProfileApi.requestAccountDeletion('Student requested personal data deletion review');
      setPrivacyMsg({ ok: true, text: res.message });
    } catch (err: unknown) {
      setPrivacyMsg({ ok: false, text: err instanceof ApiError ? err.message : 'Unable to log deletion request.' });
    } finally {
      setDeleteReqBusy(false);
    }
  };

  useEffect(() => {
    if (!profileDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [profileDirty]);

  const cancelProfileEdits = () => {
    setName(profile.name || '');
    setPhone(profile.phone || '');
    setLanguage(profile.language_preference || 'English');
    setProfileDirty(false);
    setSaveError('');
  };

  return (
    <DashboardLayout>
      <PageHeader
        kicker="Account"
        title="Student Profile"
        subtitle="Manage your personal details, notification preferences, biometric consent, and active sessions."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/student/digital-id" className="btn-pill-glass min-h-0 h-8 px-3 text-xs">Digital ID</Link>
            <Link href="/student/security" className="btn-pill-glass min-h-0 h-8 px-3 text-xs">Security &amp; Devices</Link>
            <Link href="/student/preferences" className="btn-pill-glass min-h-0 h-8 px-3 text-xs">Preferences</Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="page-enter flex flex-col items-center p-6 text-center">
          <Avatar src={avatar || profile.avatar} name={name || 'Student'} size="xl" />
          <label className="mt-3 btn-pill-glass cursor-pointer text-[11px] h-7 px-3 flex items-center gap-1.5 font-medium">
            <Upload className="h-3 w-3 text-accent" />
            <span>{uploadAvatarMut.isPending ? 'Uploadingâ€¦' : 'Change Photo'}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoUpload} className="hidden" disabled={uploadAvatarMut.isPending} />
          </label>
          {uploadError && <p role="alert" className="mt-2 text-xs text-red-400 font-mono">{uploadError}</p>}
          <h2 className="mt-4 font-display text-lg font-semibold text-hi">{name || 'Student'}</h2>
          <p className="font-mono text-xs text-accent uppercase tracking-wider">{profile.rollNo || profile.student_id || 'Unassigned ID'}</p>
          {profile.department && (
            <span className="mt-1.5 chip-bytune text-[11px] h-6 px-3">{profile.department}</span>
          )}

          <div className="mt-6 w-full space-y-3 border-t border-white/[0.08] pt-5 text-left text-xs">
            {[
              { icon: Mail, label: 'Email', value: profile.email || 'â€”' },
              { icon: Phone, label: 'Phone', value: phone || 'Not set' },
              { icon: Building2, label: 'Department', value: profile.department || 'Not assigned' },
              { icon: Hash, label: 'Roll / ID', value: profile.rollNo || profile.student_id || 'Not assigned' },
              { icon: ShieldCheck, label: 'Semester & Sec', value: [profile.semester, profile.section].filter(Boolean).join(' Â· ') || 'Not assigned' },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-mono text-[11px] text-faint shrink-0">
                  <row.icon className="h-3.5 w-3.5 text-accent" /> {row.label}
                </span>
                <span className="truncate font-mono text-xs text-mid">{row.value}</span>
              </div>
            ))}
          </div>

          <div className={`mt-5 flex w-full flex-wrap items-center justify-between gap-2 rounded-[6px] border px-3.5 py-2.5 font-mono text-[11px] ${bioStatus?.enrolled
              ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/20 bg-amber-500/10 text-amber-300'
            }`}>
            <span className="flex items-center gap-2">
              <ScanFace className="h-4 w-4 shrink-0" />
              {extrasLoading && bioStatus === null
                ? 'Checking biometric statusâ€¦'
                : extrasError && bioStatus === null
                  ? 'Biometric status unavailable'
                  : bioStatus?.enrolled
                    ? 'Biometric Enrolled'
                    : 'Not Enrolled'}
            </span>
            {bioStatus?.enrolled ? (
              confirmBioDelete ? (
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deleteBioMut.isPending}
                    onClick={handleDeleteBiometric}
                    className="font-semibold text-red-300 underline hover:text-red-200 disabled:opacity-50 cursor-pointer"
                  >
                    {deleteBioMut.isPending ? 'Deletingâ€¦' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={deleteBioMut.isPending}
                    onClick={() => setConfirmBioDelete(false)}
                    className="text-mid hover:text-hi cursor-pointer"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBioDelete(true)}
                  className="text-[10px] underline hover:text-red-300 cursor-pointer"
                >
                  Delete
                </button>
              )
            ) : bioStatus && !bioStatus.enrolled ? (
              <Link href="/student/checkin" className="text-[10px] underline hover:text-white">
                Enroll
              </Link>
            ) : null}
          </div>
          {bioMsg && <p className="mt-2 font-mono text-[10.5px] text-mid">{bioMsg}</p>}
        </Card>

        <Card className="page-enter p-6 lg:col-span-2">
          <CardHeader icon={<UserRound className="h-5 w-5 text-accent" />} title="Edit Profile" subtitle="Institution-assigned identifiers are locked and managed by administration." />
          <form onSubmit={save} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor={nameId} className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">Full name</label>
                <input
                  id={nameId}
                  value={name}
                  onChange={(e) => { setName(e.target.value); setProfileDirty(true); }}
                  maxLength={120}
                  className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3.5 py-2.5 text-base sm:text-xs text-hi focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/30"
                />
              </div>
              <div>
                <label htmlFor={phoneId} className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">Phone</label>
                <input
                  id={phoneId}
                  type="tel"
                  value={phone}
                  onChange={(e) => { setPhone(e.target.value); setProfileDirty(true); }}
                  maxLength={30}
                  placeholder="+91 98765 43210"
                  className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3.5 py-2.5 text-base sm:text-xs text-hi placeholder:text-faint focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent/30"
                />
              </div>
              <div>
                <label htmlFor={emailId} className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-faint">Email (Institutional Lock)</label>
                <input
                  id={emailId}
                  value={profile.email}
                  disabled
                  className="w-full rounded-[6px] border border-white/[0.04] bg-white/[0.02] px-3.5 py-2.5 text-base sm:text-xs text-faint font-mono"
                />
              </div>
              <div>
                <label htmlFor={langId} className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">Language Preference</label>
                <select
                  id={langId}
                  value={language}
                  onChange={(e) => { setLanguage(e.target.value); setProfileDirty(true); }}
                  className="w-full rounded-[6px] border border-[var(--hairline)] bg-surface px-3.5 py-2.5 text-base sm:text-xs text-hi focus:border-accent focus:outline-none"
                >
                  <option value="English">English</option>
                  <option value="Hindi">Hindi</option>
                  <option value="Kannada">Kannada</option>
                </select>
              </div>
            </div>
            {saved && (
              <p role="status" className="flex items-center gap-2 rounded-[6px] border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-300 font-mono">
                <CheckCircle2 className="h-4 w-4" /> Profile updated successfully.
              </p>
            )}
            {saveError && (
              <p role="alert" className="flex items-center gap-2 rounded-[6px] border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300 font-mono">
                {saveError}
              </p>
            )}
            <div className="flex flex-wrap gap-3 pt-2">
              <Button type="submit" loading={updateProfileMut.isPending}><Save className="h-3.5 w-3.5" /> Save Changes</Button>
              {profileDirty && (
                <Button type="button" variant="secondary" onClick={cancelProfileEdits}>Cancel</Button>
              )}
              <Button type="button" variant="danger" onClick={logout}>Sign out</Button>
            </div>
          </form>

          <div className="mt-8 rounded-[8px] border border-white/[0.06] bg-surface p-5">
            <CardHeader icon={<KeyRound className="h-4 w-4 text-accent" />} title="Change Password" subtitle="Requires your current password and strong complexity (8+ mixed or 12+ passphrase)" />
            <form onSubmit={handleChangePassword} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                disabled={pwBusy}
                className="rounded-[6px] border border-[var(--hairline)] bg-[#0c0c12] px-3 py-2 text-base sm:text-xs text-hi focus:border-accent focus:outline-none disabled:opacity-60"
              />
              <input
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password"
                disabled={pwBusy}
                className="rounded-[6px] border border-[var(--hairline)] bg-[#0c0c12] px-3 py-2 text-base sm:text-xs text-hi focus:border-accent focus:outline-none disabled:opacity-60"
              />
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
                disabled={pwBusy}
                className="rounded-[6px] border border-[var(--hairline)] bg-[#0c0c12] px-3 py-2 text-base sm:text-xs text-hi focus:border-accent focus:outline-none disabled:opacity-60"
              />
              <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3">
                {pwMsg ? (
                  <p role={pwMsg.ok ? 'status' : 'alert'} className={`text-xs font-mono ${pwMsg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{pwMsg.text}</p>
                ) : <span />}
                <Button type="submit" variant="secondary" loading={pwBusy} className="text-xs">Update Password</Button>
              </div>
            </form>
          </div>

          <div className="mt-6">
            <AccountSecurityCard />
          </div>

          <div className="mt-6 rounded-[8px] border border-white/[0.06] bg-surface p-5">
            <CardHeader
              icon={<BellRing className="h-4 w-4 text-accent" />}
              title="Notification Preferences"
              right={prefsMsg ? <span className="font-mono text-[11px] text-emerald-400">{prefsMsg}</span> : null}
            />
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4 text-xs">
                {(
                  [
                    ['email', 'Email Alerts'],
                    ['push', 'Push Alerts'],
                    ['in_app', 'In-App Feed'],
                    ['shortage_alerts', 'Shortage Warnings'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={prefs[k]}
                    disabled={updatePrefsMut.isPending}
                    onClick={() => togglePref(k)}
                    className={`rounded-[6px] border px-3 py-2 text-left transition-all cursor-pointer disabled:opacity-60 ${prefs[k] ? 'border-accent/40 bg-accent/10 text-hi' : 'border-white/5 bg-white/[0.02] text-faint hover:border-white/15'}`}
                  >
                    <p className="font-semibold">{label}</p>
                    <p className="mt-0.5 font-mono text-[10px]">{prefs[k] ? 'Enabled' : 'Muted'}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 rounded-[8px] border border-white/[0.06] bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.06]">
                <div>
                  <h3 className="font-semibold text-hi text-sm flex items-center gap-2">
                    <Shield className="h-4 w-4 text-accent" /> Active Devices &amp; Sessions
                  </h3>
                  <p className="text-[11px] text-faint">Manage authenticated sessions for your account</p>
                </div>
                {confirmRevokeAll ? (
                  <div className="flex items-center gap-2 text-xs">
                    <Button
                      type="button"
                      variant="danger"
                      loading={logoutAllMut.isPending}
                      onClick={handleLogoutAllDevices}
                      className="px-3 py-1.5 text-xs"
                    >
                      Confirm Sign Out All
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={logoutAllMut.isPending}
                      onClick={() => setConfirmRevokeAll(false)}
                      className="px-2.5 py-1.5 text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={devices.length === 0 || logoutAllMut.isPending}
                    onClick={() => setConfirmRevokeAll(true)}
                    className="px-3 py-1.5 text-xs text-red-400 hover:text-red-300"
                  >
                    <LogOut className="h-3.5 w-3.5 mr-1" /> Revoke All
                  </Button>
                )}
              </div>

              {deviceMsg && (
                <p
                  role={deviceMsg.ok ? 'status' : 'alert'}
                  className={`mt-3 text-xs font-mono p-2 rounded-[6px] border ${deviceMsg.ok
                      ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : 'text-red-300 bg-red-500/10 border-red-500/20'
                    }`}
                >
                  {deviceMsg.text}
                </p>
              )}

              <div className="mt-4 space-y-3">
                {devices.length === 0 ? (
                  <p className="font-mono text-xs text-faint">No active device records found.</p>
                ) : (
                  devices.map((dev: any) => (
                      <div key={dev.id} className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3 rounded-[6px] bg-white/[0.02] border border-white/5">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="p-2 rounded-[6px] bg-accent/10 text-accent shrink-0">
                            {String(dev.device || '').toLowerCase().includes('mobile') ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-hi flex flex-wrap items-center gap-2">
                              <span className="truncate max-w-[240px]">{dev.device || 'Authorized Client'}</span>
                              {dev.isCurrent && <Badge tone="success">THIS DEVICE</Badge>}
                            </div>
                            <div className="text-[10px] font-mono text-faint truncate">
                              IP: {dev.ip || 'â€”'} â€¢ Active: {dev.lastActive ? new Date(dev.lastActive).toLocaleString() : 'Recently'}
                            </div>
                          </div>
                        </div>
                        {!dev.isCurrent && (
                          <button
                            type="button"
                            disabled={disconnectingId === dev.id}
                            onClick={() => handleDisconnectDevice(dev.id)}
                            className="text-faint hover:text-red-400 p-1.5 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                            title="Disconnect session"
                            aria-label={`Disconnect ${dev.device || 'device'}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                      ))
              )}
                    </div>
          </div>

              <div className="mt-6 rounded-[8px] border border-white/[0.06] bg-surface p-5">
                <CardHeader title="Privacy & Data Access" subtitle="Download your academic records or submit a data deletion review request" />
                <div className="flex flex-wrap items-center gap-3">
                  <Button type="button" variant="secondary" loading={exportBusy} onClick={handleExportPersonalData} className="text-xs">
                    <Download className="h-3.5 w-3.5" /> Download My Data (JSON)
                  </Button>
                  {confirmDeletionReq ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button type="button" variant="danger" loading={deleteReqBusy} onClick={handleDeletionRequest} className="text-xs">
                        Confirm Deletion Request
                      </Button>
                      <Button type="button" variant="ghost" disabled={deleteReqBusy} onClick={() => setConfirmDeletionReq(false)} className="text-xs">
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button type="button" variant="danger" loading={deleteReqBusy} onClick={() => setConfirmDeletionReq(true)} className="text-xs">
                      Request Account Deletion
                    </Button>
                  )}
                </div>
                {privacyMsg && (
                  <p role={privacyMsg.ok ? 'status' : 'alert'} className={`mt-2.5 font-mono text-[11px] ${privacyMsg.ok ? 'text-accent' : 'text-red-300'}`}>
                    {privacyMsg.text}
                  </p>
                )}
              </div>
            </Card>
          </div>
        </DashboardLayout>
        );
}
