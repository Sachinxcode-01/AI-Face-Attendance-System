'use client';

import React, { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { UserStatusBadge } from './user-status-badge';
import { ShieldAlert, KeyRound, LogOut, UserCheck } from 'lucide-react';

interface Props {
  open: boolean;
  loading: boolean;
  detail: any | null;
  onClose: () => void;
  onRevokeSession: (userId: string, sessionId?: string) => Promise<void>;
  onRecoveryRequest: (userId: string) => Promise<void>;
  onOpenLifecycle: (mode: 'suspend' | 'reactivate' | 'role' | 'transfer', user: any) => void;
}

export function UserDetailsModal({
  open, loading, detail, onClose, onRevokeSession, onRecoveryRequest, onOpenLifecycle,
}: Props) {
  const [tab, setTab] = useState<'overview' | 'security' | 'activity'>('overview');
  const u = detail?.user;

  return (
    <Modal open={open} onClose={onClose} title={u ? `${u.full_name} (${u.role})` : 'User Details'} wide>
      {loading && <p className="py-6 text-center text-xs text-faint">Loading authoritative user profile...</p>}
      {!loading && u && (
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center gap-3 min-w-0">
              {u.profilePhotoUrl ? (
                <img src={u.profilePhotoUrl} alt={u.full_name} className="h-10 w-10 rounded-full object-cover border border-white/15" />
              ) : (
                <div className="grid h-10 w-10 place-items-center rounded-full bg-accent/15 font-bold text-accent">
                  {String(u.full_name || 'U').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate font-semibold text-white">{u.full_name}</p>
                <p className="truncate font-mono text-[11px] text-faint">{u.email}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <UserStatusBadge status={u.membership_status} label={`Member: ${u.membership_status}`} />
              <UserStatusBadge status={u.account_status} label={`Global: ${u.account_status}`} />
              {u.mfa_enabled && <UserStatusBadge status="active" label="MFA On" />}
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-white/10 pb-2">
            {(['overview', 'security', 'activity'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-[6px] px-3 py-1.5 font-medium capitalize transition ${
                  tab === t ? 'bg-accent/20 text-accent border border-accent/30' : 'text-faint hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3 space-y-1">
                  <p className="font-semibold text-white">General Identity</p>
                  <p className="text-faint">ID / USN: <span className="text-mid font-mono">{u.student_id || u.employee_id || 'â€”'}</span></p>
                  <p className="text-faint">Phone: <span className="text-mid">{u.phone || 'â€”'}</span></p>
                  <p className="text-faint">Campus: <span className="text-mid">{u.campus || 'Main Campus'}</span></p>
                  <p className="text-faint">Created: <span className="text-mid">{u.created_at ? new Date(u.created_at).toLocaleDateString() : 'â€”'}</span></p>
                  <p className="text-faint">Last Login: <span className="text-mid">{u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}</span></p>
                </div>
                <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3 space-y-1">
                  <p className="font-semibold text-white">Academic &amp; Scope</p>
                  <p className="text-faint">Department: <span className="text-mid">{u.department || 'â€”'}</span></p>
                  <p className="text-faint">Course / Year: <span className="text-mid">{u.course || 'â€”'} ({u.academic_year || 'â€”'})</span></p>
                  <p className="text-faint">Sem / Sec: <span className="text-mid">{u.semester || 'â€”'} / {u.section || 'â€”'}</span></p>
                  <p className="text-faint">Custom Role / Scope: <span className="text-mid">{u.custom_role || 'None'} {u.department_scope ? `(${u.department_scope})` : ''}</span></p>
                  <p className="text-faint">Email Verified: <span className="text-mid">{u.email_verified ? 'Yes' : 'No'} â€¢ Invite: {u.invitation_status}</span></p>
                </div>
              </div>

              {detail.attendance_summary && (
                <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
                  <span className="font-semibold text-white">Attendance Standing: </span>
                  <span className="font-mono text-accent">{detail.attendance_summary.overall_attendance}%</span>
                  <span className="text-faint"> ({detail.attendance_summary.total_present}/{detail.attendance_summary.total_conducted} classes â€¢ {detail.attendance_summary.standing})</span>
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => onOpenLifecycle('role', u)}><UserCheck className="h-3.5 w-3.5" /> Assign/Revoke Role</Button>
                <Button variant="secondary" onClick={() => onOpenLifecycle('transfer', u)}>Transfer Assignment</Button>
                {u.membership_status === 'suspended' ? (
                  <Button variant="secondary" onClick={() => onOpenLifecycle('reactivate', u)}>Reactivate Access</Button>
                ) : (
                  <Button variant="danger" onClick={() => onOpenLifecycle('suspend', u)}><ShieldAlert className="h-3.5 w-3.5" /> Suspend</Button>
                )}
                <Button variant="ghost" onClick={() => onRecoveryRequest(u.id)}><KeyRound className="h-3.5 w-3.5" /> Initiate Recovery</Button>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-3">
              <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3">
                <p className="font-semibold text-white mb-1">Authentication Methods &amp; Effective Permissions</p>
                <p className="text-faint mb-2">Providers: {(u.auth_methods || []).join(', ') || 'password'} â€¢ MFA: {u.mfa_enabled ? 'Enrolled' : 'Not Enrolled'}</p>
                <div className="flex flex-wrap gap-1">
                  {(u.effective_permissions || []).map((p: string) => (
                    <span key={p} className="rounded bg-white/5 px-2 py-0.5 font-mono text-[10px] text-mid">{p}</span>
                  ))}
                </div>
              </div>

              <div className="rounded-[6px] border border-white/10 bg-white/[0.02] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-white">Active Institutional Sessions ({(detail.active_sessions || []).length})</p>
                  {(detail.active_sessions || []).length > 0 && (
                    <Button variant="danger" onClick={() => onRevokeSession(u.id)}>
                      <LogOut className="h-3.5 w-3.5" /> Revoke All Institutional
                    </Button>
                  )}
                </div>
                {(detail.active_sessions || []).length === 0 ? (
                  <p className="text-faint">No active sessions in this institution.</p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {detail.active_sessions.map((s: any) => (
                      <div key={s.id} className="flex items-center justify-between gap-2 rounded-[6px] border border-white/5 bg-[#08080c] px-2.5 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-white">{s.device}</p>
                          <p className="text-[10px] text-faint">{s.auth_method} â€¢ Last active {s.lastActive ? new Date(s.lastActive).toLocaleString() : 'â€”'}</p>
                        </div>
                        <Button variant="ghost" onClick={() => onRevokeSession(u.id, s.id)}>Revoke</Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'activity' && (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              <p className="text-faint">Guardian Links: {(detail.guardian_links || []).length} â€¢ Leaves: {(detail.leaves || []).length} â€¢ Disputes: {(detail.disputes || []).length}</p>
              {(detail.audit_events || []).map((ev: any) => (
                <div key={ev.id} className="flex items-center justify-between rounded-[6px] border border-white/5 bg-[#08080c] px-3 py-2">
                  <div>
                    <span className="font-mono text-accent">{ev.action}</span>
                    <span className="ml-2 text-faint">by {ev.actor_email || 'system'}</span>
                  </div>
                  <span className="text-[10px] text-faint">{ev.created_at ? new Date(ev.created_at).toLocaleString() : 'â€”'}</span>
                </div>
              ))}
              {(detail.audit_events || []).length === 0 && <p className="text-faint">No recorded audit events for this user.</p>}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
