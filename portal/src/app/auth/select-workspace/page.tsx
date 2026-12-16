'use client';

import React, { Suspense, useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  Crown,
  GraduationCap,
  HeartHandshake,
  Loader2,
  LogOut,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { getRoleRedirectPath, getSafeRedirectPath } from '@/lib/auth';
import { useSafeReducedMotion } from '@/lib/motion';
import type { UserRole, WorkspaceSummary } from '@/lib/types';

const REMEMBER_WS_PREF_KEY = 'sf_remember_workspace_pref';

function getRoleIcon(role: UserRole) {
  switch (role) {
    case 'teacher':
      return Users;
    case 'parent':
      return HeartHandshake;
    case 'admin':
    case 'hod':
    case 'principal':
    case 'management':
      return ShieldCheck;
    case 'super_admin':
      return Crown;
    default:
      return GraduationCap;
  }
}

function SelectWorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reduceMotion = useSafeReducedMotion();
  const rememberCheckId = useId();

  const {
    user,
    authed,
    loading: authLoading,
    workspaces: contextWorkspaces,
    refreshWorkspaces,
    selectWorkspace,
    completeStepUpMfa,
    logout,
  } = useAuth();

  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>(contextWorkspaces);
  const [fetching, setFetching] = useState(true);
  const [rememberPref, setRememberPref] = useState(true);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  // Step-up MFA inline challenge state
  const [stepUpState, setStepUpState] = useState<{
    mfaToken: string;
    targetWorkspaceId: string;
    workspaceLabel: string;
  } | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [verifyingStepUp, setVerifyingStepUp] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_WS_PREF_KEY);
      if (saved === '0') setRememberPref(false);
    } catch { }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!authed) {
      router.replace('/auth/login');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const list = await refreshWorkspaces();
        if (cancelled) return;
        setWorkspaces(list);
        if (list.length === 0) {
          router.replace('/auth/pending-access');
          return;
        }
        if (list.length === 1) {
          const single = list[0];
          const res = await selectWorkspace(single.id, rememberPref);
          if (res.success && !cancelled) {
            router.replace(single.portal_path || getRoleRedirectPath(single.role));
            return;
          }
          if (res.stepUpRequired && res.mfaToken && !cancelled) {
            setStepUpState({
              mfaToken: res.mfaToken,
              targetWorkspaceId: single.id,
              workspaceLabel: `${single.label} · ${single.institution.name}`,
            });
          } else if (!res.success && !cancelled) {
            setError(res.error || 'Unable to enter workspace.');
          }
        }
      } catch {
        if (!cancelled && contextWorkspaces.length > 0) {
          setWorkspaces(contextWorkspaces);
        }
      } finally {
        if (!cancelled) setFetching(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, authed, refreshWorkspaces, router, selectWorkspace, rememberPref, contextWorkspaces]);

  const groupedByInstitution = useMemo(() => {
    const groups = new Map<string, { institutionName: string; logoUrl?: string | null; items: WorkspaceSummary[] }>();
    for (const ws of workspaces) {
      const key = ws.institution?.id || ws.institution?.name || 'platform';
      const existing = groups.get(key);
      if (existing) {
        existing.items.push(ws);
      } else {
        groups.set(key, {
          institutionName: ws.institution?.name || 'SmartFace Platform',
          logoUrl: ws.institution?.logo_url,
          items: [ws],
        });
      }
    }
    return Array.from(groups.entries());
  }, [workspaces]);

  const finishNavigation = (ws: WorkspaceSummary) => {
    const fallback = ws.portal_path || getRoleRedirectPath(ws.role);
    const fromParam = searchParams.get('from');
    const safeFrom = getSafeRedirectPath(fromParam, fallback);
    const matchesRole =
      safeFrom.startsWith(`/${ws.role}`) ||
      (['super_admin', 'hod', 'principal', 'management'].includes(ws.role) && safeFrom.startsWith('/admin'));
    router.push(matchesRole ? safeFrom : fallback);
  };

  const handleSelect = async (ws: WorkspaceSummary) => {
    if (selectingId || verifyingStepUp) return;
    setError('');
    setSelectingId(ws.id);
    try {
      try {
        window.localStorage.setItem(REMEMBER_WS_PREF_KEY, rememberPref ? '1' : '0');
      } catch { }

      const res = await selectWorkspace(ws.id, rememberPref);
      if (res.success) {
        finishNavigation(ws);
        return;
      }
      if (res.stepUpRequired && res.mfaToken) {
        setStepUpState({
          mfaToken: res.mfaToken,
          targetWorkspaceId: ws.id,
          workspaceLabel: `${ws.label} · ${ws.institution.name}`,
        });
        setSelectingId(null);
        return;
      }
      setError(res.error || 'Unable to select this workspace.');
    } catch {
      setError('An unexpected error occurred while selecting workspace.');
    } finally {
      setSelectingId(null);
    }
  };

  const handleStepUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stepUpState || !stepUpCode.trim() || verifyingStepUp) return;
    setError('');
    setVerifyingStepUp(true);
    try {
      const res = await completeStepUpMfa({
        mfaToken: stepUpState.mfaToken,
        targetWorkspaceId: stepUpState.targetWorkspaceId,
        code: stepUpCode.trim(),
        rememberWorkspace: rememberPref,
      });
      if (res.success) {
        const ws = workspaces.find((w) => w.id === stepUpState.targetWorkspaceId);
        if (ws) finishNavigation(ws);
        else router.push(getRoleRedirectPath(res.role));
        return;
      }
      setError(res.error || 'Invalid authenticator code.');
    } finally {
      setVerifyingStepUp(false);
    }
  };

  if (authLoading || fetching) {
    return (
      <AuthScreenLayout
        title="Choose your workspace"
        subtitle="Loading your authorised institutional workspaces..."
      >
        <AuthFormSkeleton rows={3} />
      </AuthScreenLayout>
    );
  }

  return (
    <AuthScreenLayout
      title="Choose your workspace"
      subtitle={`Welcome back${user?.name ? `, ${user.name}` : ''}. Select the authorised workspace you want to continue to.`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[11px] text-faint truncate">{user?.email}</span>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 font-semibold text-red-400 hover:text-red-300 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      }
    >
      {stepUpState ? (
        <form onSubmit={handleStepUpSubmit} className="space-y-4">
          <div className="rounded-[6px] border border-accent/25 bg-accent/10 p-3 text-xs text-hi">
            <p className="font-semibold flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-accent" />
              Privileged Verification Required
            </p>
            <p className="mt-1 text-mid font-mono text-[11px]">
              Enter your 6-digit authenticator code to access {stepUpState.workspaceLabel}.
            </p>
          </div>

          <AuthInput
            label="Authenticator code"
            value={stepUpCode}
            onChange={setStepUpCode}
            placeholder="123456"
            inputMode="numeric"
            maxLength={8}
            autoComplete="one-time-code"
            disabled={verifyingStepUp}
          />

          <AuthAlert variant="error" message={error} />

          <div className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={verifyingStepUp}
              onClick={() => {
                setStepUpState(null);
                setStepUpCode('');
                setError('');
              }}
              className="flex-1"
            >
              Back
            </Button>
            <Button type="submit" loading={verifyingStepUp} className="flex-[2] min-h-[42px]">
              Verify &amp; Continue
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <AuthAlert variant="error" message={error} />

          <div className="space-y-4" role="list" aria-label="Authorised workspaces">
            {groupedByInstitution.map(([groupKey, group]) => (
              <div key={groupKey} className="space-y-2">
                <div className="flex items-center gap-2 px-1">
                  {group.logoUrl ? (
                    <img src={group.logoUrl} alt="" className="h-4 w-4 rounded object-cover" />
                  ) : (
                    <Building2 className="h-3.5 w-3.5 text-accent" />
                  )}
                  <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-mid truncate">
                    {group.institutionName}
                  </span>
                </div>

                <div className="space-y-2">
                  {group.items.map((ws, idx) => {
                    const Icon = getRoleIcon(ws.role);
                    const isBusy = selectingId === ws.id;
                    return (
                      <motion.button
                        key={ws.id}
                        type="button"
                        role="listitem"
                        disabled={Boolean(selectingId)}
                        onClick={() => handleSelect(ws)}
                        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.25, delay: Math.min(idx * 0.05, 0.25) }}
                        className="group flex w-full items-start gap-3 rounded-[8px] border border-white/[0.08] bg-bg1 p-3.5 text-left transition-all hover:border-accent/50 hover:bg-white/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                      >
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-accent/25 bg-accent/10 text-accent group-hover:bg-accent/20 transition-colors">
                          {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <p className="text-sm font-semibold text-hi truncate">{ws.label}</p>
                            <div className="flex items-center gap-1.5">
                              {ws.requires_mfa && (
                                <span className="rounded-[4px] border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-300">
                                  MFA
                                </span>
                              )}
                              <span className="rounded-[4px] border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9.5px] text-emerald-300">
                                {ws.status}
                              </span>
                            </div>
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-accent truncate">
                            {ws.institution?.name}
                            {ws.department ? ` · ${ws.department}` : ''}
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-mid line-clamp-2">
                            {ws.description}
                          </p>
                        </div>
                        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-accent" />
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <label
            htmlFor={rememberCheckId}
            className="flex items-center gap-2 pt-1 text-xs text-mid hover:text-hi transition-colors cursor-pointer select-none"
          >
            <input
              id={rememberCheckId}
              type="checkbox"
              checked={rememberPref}
              onChange={(e) => setRememberPref(e.target.checked)}
              className="h-4 w-4 rounded border-white/20 bg-surface accent-accent cursor-pointer"
            />
            <span>Remember my preferred workspace for future sign-ins</span>
          </label>

          {workspaces.length === 0 && (
            <div className="pt-2 text-center">
              <Link href="/auth/pending-access" className="text-xs font-semibold text-accent hover:underline">
                View account access status →
              </Link>
            </div>
          )}
        </div>
      )}
    </AuthScreenLayout>
  );
}

export default function SelectWorkspacePage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout
          title="Choose your workspace"
          subtitle="Select the authorised workspace you want to continue to."
        >
          <AuthFormSkeleton rows={3} />
        </AuthScreenLayout>
      }
    >
      <SelectWorkspaceContent />
    </Suspense>
  );
}
