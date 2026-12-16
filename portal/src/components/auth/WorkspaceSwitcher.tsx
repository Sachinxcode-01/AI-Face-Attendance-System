'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Building2,
  Check,
  ChevronDown,
  GraduationCap,
  KeyRound,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  Users,
  Briefcase,
  Crown,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { UserRole, WorkspaceSummary } from '@/lib/types';

function roleIcon(role?: UserRole | string | null) {
  switch ((role || '').toLowerCase()) {
    case 'student':
    case 'staff':
      return GraduationCap;
    case 'teacher':
      return Briefcase;
    case 'parent':
      return Users;
    case 'super_admin':
      return Crown;
    default:
      return ShieldCheck;
  }
}

function securitySettingsHref(role?: UserRole | string | null): string {
  switch ((role || '').toLowerCase()) {
    case 'student':
    case 'staff':
      return '/student/security';
    case 'teacher':
      return '/teacher/profile';
    case 'parent':
      return '/parent';
    default:
      return '/admin/security';
  }
}

interface WorkspaceSwitcherProps {
  variant?: 'compact' | 'sidebar';
  collapsed?: boolean;
}

export function WorkspaceSwitcher({ variant = 'compact', collapsed = false }: WorkspaceSwitcherProps) {
  const {
    user,
    role,
    activeWorkspace,
    workspaces,
    switchWorkspace,
    completeStepUpMfa,
    refreshWorkspaces,
    logout,
  } = useAuth();

  const [open, setOpen] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [rememberChoice, setRememberChoice] = useState(true);
  const [error, setError] = useState('');
  const [mfaNotice, setMfaNotice] = useState<string | null>(null);
  const [stepUp, setStepUp] = useState<{
    mfaToken: string;
    targetWorkspace: WorkspaceSummary;
  } | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpBusy, setStepUpBusy] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    refreshWorkspaces().catch(() => {});
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open, refreshWorkspaces]);

  const ActiveIcon = roleIcon(activeWorkspace?.role || role);
  const activeRoleLabel =
    activeWorkspace?.short_label ||
    (role ? role.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Workspace');
  const activeInstitution =
    activeWorkspace?.institution?.name || user?.college || 'SmartFace Institutional';

  // Group authorized workspaces by institution while preserving backend ordering.
  const grouped = workspaces.reduce<Array<{ institutionName: string; items: WorkspaceSummary[] }>>((acc, ws) => {
    const instName = ws.institution?.name || 'Platform';
    const existing = acc.find((g) => g.institutionName === instName);
    if (existing) {
      existing.items.push(ws);
    } else {
      acc.push({ institutionName: instName, items: [ws] });
    }
    return acc;
  }, []);

  const handleSelectTarget = async (target: WorkspaceSummary) => {
    if (target.id === activeWorkspace?.id) {
      setOpen(false);
      return;
    }
    setError('');
    setMfaNotice(null);
    setSwitchingId(target.id);
    const res = await switchWorkspace(target.id, rememberChoice);
    setSwitchingId(null);

    if (res.success) {
      setOpen(false);
      return;
    }
    if (res.stepUpRequired && res.mfaToken) {
      setStepUp({ mfaToken: res.mfaToken, targetWorkspace: target });
      setStepUpCode('');
      return;
    }
    if (res.mfaEnrollmentRequired) {
      setMfaNotice(
        res.error ||
          'MFA enrollment is required before entering this privileged workspace. Enable Two-Factor Authentication first.'
      );
      return;
    }
    setError(res.error || 'Unable to switch workspace.');
  };

  const handleStepUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stepUp || !stepUpCode.trim()) return;
    setStepUpBusy(true);
    setError('');
    const res = await completeStepUpMfa({
      mfaToken: stepUp.mfaToken,
      targetWorkspaceId: stepUp.targetWorkspace.id,
      code: stepUpCode.trim(),
      rememberWorkspace: rememberChoice,
    });
    setStepUpBusy(false);
    if (res.success) {
      setStepUp(null);
      setStepUpCode('');
      setOpen(false);
    } else {
      setError(res.error || 'Invalid verification code.');
    }
  };

  const secHref = securitySettingsHref(role);

  return (
    <div ref={containerRef} className="relative">
      {variant === 'sidebar' ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          title={collapsed ? `${activeRoleLabel} · ${activeInstitution}` : 'Switch Workspace'}
          className={`flex w-full items-center rounded-[8px] border border-white/[0.08] bg-white/[0.03] text-left transition-colors hover:border-accent/40 hover:bg-white/[0.06] ${
            collapsed ? 'justify-center p-2' : 'justify-between gap-2 px-2.5 py-2'
          }`}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-[6px] bg-accent/15 text-accent">
              <ActiveIcon className="h-3.5 w-3.5" />
            </span>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate text-[11px] font-semibold text-hi">
                  {activeRoleLabel}
                  {user?.mfa_enrollment_required && (
                    <ShieldAlert className="h-3 w-3 shrink-0 text-amber-400" aria-label="MFA enrollment recommended" />
                  )}
                </span>
                <span className="block truncate text-[10px] text-faint">{activeInstitution}</span>
              </span>
            )}
          </span>
          {!collapsed && (
            <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex h-8 max-w-[220px] items-center gap-2 rounded-[6px] border border-white/[0.09] bg-white/[0.03] px-2.5 text-left text-xs text-hi transition-colors hover:border-accent/40 hover:bg-white/[0.06]"
        >
          <ActiveIcon className="h-3.5 w-3.5 shrink-0 text-accent" />
          <span className="hidden sm:inline truncate font-medium">{activeRoleLabel}</span>
          <span className="hidden lg:inline truncate text-[10px] text-faint">· {activeInstitution}</span>
          <ChevronDown className={`h-3 w-3 shrink-0 text-faint transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      )}

      {open && (
        <div
          className={`z-50 w-72 rounded-[10px] border border-white/[0.1] bg-[#101016] p-2 shadow-2xl shadow-black/80 backdrop-blur-xl ${
            variant === 'sidebar'
              ? collapsed
                ? 'absolute bottom-0 left-full ml-2'
                : 'absolute bottom-full left-0 mb-2 w-full min-w-[260px]'
              : 'absolute right-0 top-full mt-2'
          }`}
        >
          <div className="border-b border-white/[0.06] px-2.5 pb-2 pt-1">
            <p className="font-mono text-[9.5px] uppercase tracking-[0.16em] text-faint">Current Workspace</p>
            <p className="mt-0.5 truncate text-xs font-semibold text-hi">
              {activeRoleLabel} · {activeInstitution}
            </p>
          </div>

          {user?.mfa_enrollment_required && (
            <Link
              href={secHref}
              onClick={() => setOpen(false)}
              className="mt-2 flex items-start gap-2 rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200 hover:bg-amber-500/15"
            >
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>Enroll Two-Factor Authentication for privileged workspace security.</span>
            </Link>
          )}

          {error && (
            <div className="mt-2 rounded-[6px] border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
              {error}
            </div>
          )}

          {mfaNotice && (
            <div className="mt-2 rounded-[6px] border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
              <p>{mfaNotice}</p>
              <Link
                href={secHref}
                onClick={() => setOpen(false)}
                className="mt-1 inline-block font-semibold text-amber-300 underline"
              >
                Configure Two-Factor Authentication →
              </Link>
            </div>
          )}

          <div className="mt-2 max-h-60 space-y-2 overflow-y-auto pr-0.5">
            {grouped.length === 0 ? (
              <p className="px-2.5 py-2 text-[11px] text-faint">No additional workspaces available.</p>
            ) : (
              grouped.map((group) => (
                <div key={group.institutionName}>
                  <div className="flex items-center gap-1.5 px-2.5 py-1 font-mono text-[9.5px] uppercase tracking-[0.14em] text-faint">
                    <Building2 className="h-3 w-3" />
                    <span className="truncate">{group.institutionName}</span>
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((ws) => {
                      const Icon = roleIcon(ws.role);
                      const isCurrent = ws.id === activeWorkspace?.id;
                      const isBusy = switchingId === ws.id;
                      return (
                        <button
                          key={ws.id}
                          type="button"
                          disabled={Boolean(switchingId)}
                          onClick={() => handleSelectTarget(ws)}
                          className={`flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-2 text-left text-xs transition-colors ${
                            isCurrent
                              ? 'bg-accent/15 text-white'
                              : 'text-mid hover:bg-white/[0.05] hover:text-hi'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Icon className={`h-3.5 w-3.5 shrink-0 ${isCurrent ? 'text-accent' : 'text-faint'}`} />
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{ws.short_label}</span>
                              {ws.department && (
                                <span className="block truncate text-[10px] text-faint">{ws.department}</span>
                              )}
                            </span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1">
                            {ws.requires_mfa && !isCurrent && (
                              <KeyRound className="h-3 w-3 text-amber-400" aria-label="MFA protected" />
                            )}
                            {isBusy ? (
                              <span className="h-3 w-3 animate-spin rounded-full border border-accent border-t-transparent" />
                            ) : isCurrent ? (
                              <Check className="h-3.5 w-3.5 text-accent" />
                            ) : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>

          {workspaces.length > 1 && (
            <label className="mt-2 flex cursor-pointer items-center gap-2 border-t border-white/[0.06] px-2.5 pt-2 text-[11px] text-faint">
              <input
                type="checkbox"
                checked={rememberChoice}
                onChange={(e) => setRememberChoice(e.target.checked)}
                className="h-3 w-3 rounded border-white/20 bg-white/5 accent-accent"
              />
              <span>Remember switched workspace</span>
            </label>
          )}

          <div className="mt-2 space-y-0.5 border-t border-white/[0.06] pt-1.5 text-xs">
            <Link
              href={secHref}
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-mid hover:bg-white/[0.05] hover:text-hi"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-accent" /> Account &amp; MFA Security
            </Link>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                logout();
              }}
              className="flex w-full items-center gap-2 rounded-[6px] px-2.5 py-1.5 text-red-400 hover:bg-red-500/10"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign Out
            </button>
          </div>
        </div>
      )}

      {stepUp && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-[12px] border border-white/10 bg-[#0d0d14] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-[8px] bg-accent/15 text-accent">
                  <KeyRound className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-white">Step-Up Verification Required</h3>
                  <p className="text-[11px] text-faint">
                    {stepUp.targetWorkspace.short_label} · {stepUp.targetWorkspace.institution?.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStepUp(null)}
                className="rounded p-1 text-faint hover:bg-white/5 hover:text-hi"
                aria-label="Cancel verification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs text-mid">
              Enter a 6-digit authenticator code or recovery code to switch into this privileged workspace.
            </p>
            {error && (
              <div className="mt-2 rounded-[6px] border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-300">
                {error}
              </div>
            )}
            <form onSubmit={handleStepUpSubmit} className="mt-3 space-y-3">
              <input
                type="text"
                autoFocus
                required
                value={stepUpCode}
                onChange={(e) => setStepUpCode(e.target.value)}
                placeholder="123456 or recovery code"
                className="w-full rounded-[8px] border border-white/10 bg-white/[0.04] px-3 py-2 text-center font-mono text-sm tracking-[0.2em] text-white outline-none focus:border-accent"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStepUp(null)}
                  className="rounded-[8px] border border-white/10 px-3 py-1.5 text-xs text-mid hover:bg-white/5"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={stepUpBusy}
                  className="btn-pill-accent h-8 px-4 text-xs font-semibold"
                >
                  {stepUpBusy ? 'Verifying...' : 'Verify & Switch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
