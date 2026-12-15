'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Camera, ShieldCheck, UserRound } from 'lucide-react';
import { api, resolveMediaUrl } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { Avatar } from '@/components/ui/Avatar';
import { Modal } from '@/components/ui/Modal';
import { AccountSecurityCard } from '@/components/auth/AccountSecurityCard';

interface Props {
  onRelationshipChanged: () => void;
}

export function ParentProfileTab({ onRelationshipChanged }: Props) {
  const { user, refreshProfile } = useAuth();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [photoUrl, setPhotoUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<any | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [relationships, setRelationships] = useState<any[]>([]);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [language, setLanguage] = useState('English');
  const [emailAlerts, setEmailAlerts] = useState(true);
  const [shortageAlerts, setShortageAlerts] = useState(true);
  const [quietEnabled, setQuietEnabled] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState('');
  const [devices, setDevices] = useState<any[]>([]);
  const [sessionMsg, setSessionMsg] = useState('');

  const loadAll = (signal?: AbortSignal) => {
    Promise.all([
      api.parent.profile(signal).catch(() => ({ profile: null })),
      api.parent.relationships(signal).catch(() => ({ relationships: [] })),
      api.devices.list(signal).catch(() => ({ devices: [] })),
    ]).then(([pRes, rRes, dRes]) => {
      if (signal?.aborted) return;
      const p = pRes?.profile;
      if (p) {
        setProfile(p);
        setPhotoUrl(p.profilePhotoUrl || p.avatar_url || '');
        setFullName(p.full_name || '');
        setPhone(p.phone || '');
        setLanguage(p.language_preference || 'English');
        setEmailAlerts(p.notification_preferences?.email ?? true);
        setShortageAlerts(p.notification_preferences?.shortage_alerts ?? true);
        setQuietEnabled(p.notification_preferences?.quiet_hours?.enabled ?? false);
      }
      setRelationships(Array.isArray(rRes?.relationships) ? rRes.relationships : []);
      setDevices(Array.isArray(dRes?.devices) ? dRes.devices : []);
    });
  };

  useEffect(() => {
    const ctrl = new AbortController();
    loadAll(ctrl.signal);
    return () => ctrl.abort();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveMsg('');
    try {
      await api.parent.updateProfile({
        full_name: fullName,
        phone,
        language_preference: language,
        notification_preferences: {
          email: emailAlerts,
          push: true,
          in_app: true,
          shortage_alerts: shortageAlerts,
          quiet_hours: { enabled: quietEnabled, start: '22:00', end: '07:00' },
        },
      });
      setSaveMsg('Preferences saved.');
    } catch (err: any) {
      setSaveMsg(err?.message || 'Failed to save preferences.');
    }
  };

    const handleRevoke = async () => {
      if (!revokeTarget) return;
      setRevoking(true);
      try {
        await api.parent.revokeRelationship(revokeTarget.id, 'Revoked by guardian in Parent Portal');
        setRevokeTarget(null);
        loadAll();
        onRelationshipChanged();
    } catch (err: any) {
      setSaveMsg(err?.message || 'Failed to revoke relationship.');
    } finally {
      setRevoking(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setSaveMsg('');
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const res = await api.student.uploadAvatar(fd);
      setPhotoUrl(res.profilePhotoUrl || res.avatar_url || '');
      await refreshProfile();
      setSaveMsg('Profile photo updated.');
    } catch (err: any) {
      setSaveMsg(err?.message || 'Unable to upload profile photo.');
    } finally {
      setUploadingPhoto(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg('');
    try {
      await api.auth.changePassword({ current_password: currentPassword, new_password: newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setPwdMsg('Password updated successfully.');
    } catch (err: any) {
      setPwdMsg(err?.message || 'Failed to update password.');
    }
  };

  const handleLogoutOthers = async () => {
    setSessionMsg('');
    try {
      const res = await api.devices.logoutAll();
      setSessionMsg(res?.message || 'Other sessions revoked.');
      loadAll();
    } catch (err: any) {
      setSessionMsg(err?.message || 'Unable to revoke other sessions.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
      <div className="lg:col-span-6 rounded-[8px] card-surface p-6">
        <h3 className="font-display text-base font-bold text-hi mb-4 flex items-center gap-2">
          <UserRound className="h-5 w-5 text-accent" />
          <span>Guardian Profile & Notification Preferences</span>
        </h3>
        <div className="mb-4 flex flex-wrap items-center gap-4 rounded-[8px] border border-white/[0.06] bg-white/[0.02] p-3.5">
          <Avatar
            src={resolveMediaUrl(photoUrl) || user?.avatar}
            name={fullName || profile?.full_name || user?.name || 'Parent'}
            size="lg"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-hi truncate">{fullName || profile?.full_name || user?.name || 'Parent Guardian'}</p>
            <p className="text-[11px] text-faint truncate">{profile?.email || user?.email || ''}</p>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhotoUpload} />
            <button
              type="button"
              disabled={uploadingPhoto}
              onClick={() => fileRef.current?.click()}
              className="mt-2 inline-flex items-center gap-1.5 rounded-[6px] border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-semibold text-hi hover:bg-white/10 disabled:opacity-50"
            >
              <Camera className="h-3 w-3 text-accent" />
              {uploadingPhoto ? 'Uploading…' : 'Change Photo'}
            </button>
          </div>
        </div>
        <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
          <div>
            <label className="block text-mid mb-1">Registered Email</label>
            <input type="text" disabled value={profile?.email || ''} className="w-full rounded-[6px] bg-white/[0.02] border border-white/5 px-3 py-2 text-base sm:text-xs text-faint" />
          </div>
          <div>
            <label className="block text-mid mb-1">Full Name</label>
            <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-[6px] bg-bg1 border border-[var(--hairline)] px-3 py-2 text-base sm:text-xs text-hi" />
          </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-mid mb-1">Phone</label>
                <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-[6px] bg-bg1 border border-[var(--hairline)] px-3 py-2 text-base sm:text-xs text-hi" />
              </div>
              <div>
                <label className="block text-mid mb-1">Language</label>
                  <select value={language} onChange={(e) => setLanguage(e.target.value)} className="w-full rounded-[6px] bg-bg1 border border-[var(--hairline)] px-3 py-2 text-base sm:text-xs text-hi">
                    <option value="English">English</option>
                    <option value="Kannada">Kannada</option>
                    <option value="Hindi">Hindi</option>
                  </select>
              </div>
            </div>
            <div className="space-y-2 pt-2">
              <label className="flex items-center gap-2 text-mid">
                <input type="checkbox" checked={emailAlerts} onChange={(e) => setEmailAlerts(e.target.checked)} />
                <span>Email attendance notifications</span>
              </label>
              <label className="flex items-center gap-2 text-mid">
                <input type="checkbox" checked={shortageAlerts} onChange={(e) => setShortageAlerts(e.target.checked)} />
                <span>Attendance shortage & risk alerts</span>
              </label>
              <label className="flex items-center gap-2 text-mid">
                <input type="checkbox" checked={quietEnabled} onChange={(e) => setQuietEnabled(e.target.checked)} />
                <span>Quiet hours (22:00 – 07:00) for non-critical alerts</span>
              </label>
            </div>
            <button type="submit" className="btn-pill-accent px-5 py-2 text-xs font-semibold">Save Settings</button>
            {saveMsg && <p className="text-xs text-emerald-300">{saveMsg}</p>}
        </form>
      </div>

      <div className="lg:col-span-6 rounded-[8px] card-surface p-6">
        <h3 className="font-display text-base font-bold text-hi mb-4 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-spotify" />
          <span>Guardian Relationships & Privacy Governance</span>
        </h3>
        {relationships.length === 0 ? (
          <p className="text-xs text-faint">No guardian relationships recorded.</p>
        ) : (
          <div className="space-y-2.5">
            {relationships.map((r: any) => (
                  <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-white/[0.02] border border-white/5 p-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-hi break-words">{r.student_name} ({r.student_id || r.student_email})</p>
                      <p className="text-[11px] text-mid capitalize">
                        {String(r.relationship_type || '').replace('_', ' ')} • {String(r.status || '').replace('_', ' ')}
                      </p>
                    </div>
                    {r.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(r)}
                        className="shrink-0 rounded-[6px] border border-red-500/30 bg-red-500/10 px-3 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
          ))}
                </div>
      )}

                <div className="mt-6 pt-5 border-t border-white/10 space-y-4">
                  <form onSubmit={handlePasswordChange} className="space-y-2.5 text-xs">
                    <h4 className="font-bold text-hi">Account Security — Change Password</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        placeholder="Current password"
                        className="rounded-[6px] bg-bg1 border border-[var(--hairline)] px-3 py-2 text-base sm:text-xs text-hi"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="New password (min 8 chars)"
                        className="rounded-[6px] bg-bg1 border border-[var(--hairline)] px-3 py-2 text-base sm:text-xs text-hi"
                      />
                    </div>
                    <button type="submit" className="btn-pill-accent px-4 py-1.5 text-xs font-semibold">
                      Update Password
                    </button>
                    {pwdMsg && <p className="text-xs text-mid">{pwdMsg}</p>}
                  </form>

                    <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-mid">Active Sessions ({devices.length})</span>
                      <button
                        type="button"
                        onClick={handleLogoutOthers}
                        className="rounded-[6px] border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-semibold text-hi hover:bg-white/10"
                      >
                        Logout Other Devices
                      </button>
                    </div>
                    {sessionMsg && <p className="text-xs text-emerald-300">{sessionMsg}</p>}
                  </div>
                </div>

                <div className="lg:col-span-12">
                  <AccountSecurityCard />
                </div>

                <Modal open={Boolean(revokeTarget)} onClose={() => setRevokeTarget(null)} title="Confirm Guardian Unlink">
                  {revokeTarget && (
                    <div className="space-y-4 text-xs">
                      <p className="text-mid">
                        Are you sure you want to revoke your guardian link to{' '}
                        <strong className="text-hi">{revokeTarget.student_name || revokeTarget.student_email}</strong>? You will immediately lose access to their attendance and leave records.
                      </p>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={() => setRevokeTarget(null)} className="rounded-[6px] border border-white/10 bg-white/5 px-3 py-1.5 text-mid hover:text-hi">
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={revoking}
                          onClick={handleRevoke}
                          className="rounded-[6px] border border-red-500/30 bg-red-500/15 px-3 py-1.5 font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-50"
                        >
                          {revoking ? 'Revoking…' : 'Confirm Revoke'}
                        </button>
                      </div>
                    </div>
                  )}
                </Modal>
              </div>
            );
}
