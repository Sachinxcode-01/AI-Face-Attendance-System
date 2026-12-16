'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Loader2, AlertCircle } from 'lucide-react';
import { AuthFormSkeleton, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import type { WorkspaceSummary } from '@/lib/types';

function OAuthCallbackContent() {
  const searchParams = useSearchParams();
  const provider = searchParams.get('provider') || 'SSO';
  const { loginWithToken } = useAuth();
  const [error, setError] = useState('');
  const ranRef = useRef(false);

  useEffect(() => {
    if (ranRef.current) return;
    ranRef.current = true;
    let cancelled = false;

    async function finalize() {
      try {
        let accessToken = '';
        let exchangeData: {
          role?: string | null;
          full_name?: string;
          email?: string;
          user_id?: string;
          profilePhotoUrl?: string;
          avatar_url?: string;
          workspace_pending?: boolean;
          requires_workspace_selection?: boolean;
          workspaces?: WorkspaceSummary[];
          active_workspace?: WorkspaceSummary | null;
          account_state?: string | null;
        } | null = null;

        const rawHash = typeof window !== 'undefined' ? window.location.hash : '';
        const hashParams = new URLSearchParams(rawHash.startsWith('#') ? rawHash.slice(1) : rawHash);
        const handoff = hashParams.get('handoff');

        if (handoff && typeof window !== 'undefined') {
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
          const exchanged = await api.auth.exchangeOAuthHandoff(handoff);
          accessToken = exchanged?.access_token || '';
          exchangeData = exchanged;
        } else {
          const refreshed = await api.auth.refreshSession();
          accessToken = refreshed?.access_token || '';
        }

        if (!accessToken) {
          throw new Error('Unable to establish session.');
        }

        // Temporarily store token so profile() attaches Bearer header
        localStorage.setItem('sf_token', accessToken);
        const profile = await api.auth.profile().catch(() => null);
        if (cancelled) return;

        const isPending = Boolean(profile?.workspace_pending ?? exchangeData?.workspace_pending);
        loginWithToken({
          ...(exchangeData || {}),
          ...(profile || {}),
          access_token: accessToken,
          role: isPending ? null : (profile?.active_workspace?.role || profile?.role || exchangeData?.role || null),
          full_name: profile?.full_name || profile?.name || exchangeData?.full_name,
          email: profile?.email || exchangeData?.email,
          user_id: profile?.id || profile?._id || exchangeData?.user_id,
          profilePhotoUrl: profile?.profilePhotoUrl || profile?.avatar_url || exchangeData?.profilePhotoUrl || exchangeData?.avatar_url,
          workspace_pending: isPending,
          requires_workspace_selection: Boolean(profile?.requires_workspace_selection ?? exchangeData?.requires_workspace_selection),
          workspaces: profile?.workspaces || exchangeData?.workspaces,
          active_workspace: profile?.active_workspace || exchangeData?.active_workspace,
          account_state: profile?.account_state || exchangeData?.account_state,
        });
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || `Failed to complete ${provider} sign in.`);
        }
      }
    }

    finalize();
    return () => {
      cancelled = true;
    };
  }, [loginWithToken, provider]);

  return (
    <AuthScreenLayout
      title={error ? 'Authentication failed' : 'Completing sign in'}
      subtitle={error ? `We could not finish signing in with ${provider}.` : `Verifying your ${provider} session securely...`}
    >
      {error ? (
        <div className="space-y-4 text-center py-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[8px] bg-red-500/10 text-red-400 border border-red-500/20">
            <AlertCircle className="h-6 w-6" />
          </div>
          <p className="text-xs text-red-300 font-mono">{error}</p>
          <Link href="/auth/login" className="block">
            <Button className="w-full min-h-[44px] py-3">Return to Sign In</Button>
          </Link>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-3 py-8">
          <Loader2 className="h-8 w-8 animate-spin text-accent" />
          <p className="text-xs font-mono text-mid">Establishing encrypted session...</p>
        </div>
      )}
    </AuthScreenLayout>
  );
}

export default function OAuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout title="Completing sign in" subtitle="Verifying your SSO session securely...">
          <AuthFormSkeleton rows={1} />
        </AuthScreenLayout>
      }
    >
      <OAuthCallbackContent />
    </Suspense>
  );
}
