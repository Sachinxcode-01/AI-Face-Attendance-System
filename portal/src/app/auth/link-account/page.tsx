'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Link2, MailCheck, ShieldCheck } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { OAUTH_PROVIDER_META, OAuthProviderIcon, OAuthProviderId } from '@/components/auth/OAuthProviderIcons';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

interface LinkTokenClaims {
  provider: OAuthProviderId;
  email: string;
  has_password: boolean;
  mfa_enabled: boolean;
  exp?: number;
}

function decodeLinkTokenClaims(token: string): LinkTokenClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const pad = '='.repeat((4 - (parts[1].length % 4)) % 4);
    const b64 = (parts[1] + pad).replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(atob(b64));
    const provider = String(parsed?.provider || '').toLowerCase();
    if (!['google', 'github', 'linkedin'].includes(provider) || !parsed?.email) {
      return null;
    }
    if (typeof parsed.exp === 'number' && Date.now() >= parsed.exp * 1000) {
      return null;
    }
    return {
      provider: provider as OAuthProviderId,
      email: String(parsed.email),
      has_password: Boolean(parsed.has_password),
      mfa_enabled: Boolean(parsed.mfa_enabled),
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function LinkAccountContent() {
  const { loginWithToken } = useAuth();
  const [linkToken, setLinkToken] = useState('');
  const [claims, setClaims] = useState<LinkTokenClaims | null>(null);
  const [tokenChecked, setTokenChecked] = useState(false);

  const [method, setMethod] = useState<'password' | 'otp'>('password');
  const [password, setPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const [sendingOtp, setSendingOtp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawHash = window.location.hash || '';
    const hashParams = new URLSearchParams(rawHash.startsWith('#') ? rawHash.slice(1) : rawHash);
    const tok = hashParams.get('token') || '';
    if (tok) {
      window.history.replaceState(null, '', window.location.pathname);
      const parsed = decodeLinkTokenClaims(tok);
      if (parsed) {
        setLinkToken(tok);
        setClaims(parsed);
        setMethod(parsed.has_password ? 'password' : 'otp');
      }
    }
    setTokenChecked(true);
  }, []);

  if (!tokenChecked) {
    return (
      <AuthScreenLayout title="Link your account" subtitle="Preparing verification...">
        <AuthFormSkeleton rows={2} />
      </AuthScreenLayout>
    );
  }

  if (!claims || !linkToken) {
    return (
      <AuthScreenLayout
        title="Link session expired"
        subtitle="For your security, sign-in link requests expire after 10 minutes."
      >
        <div className="space-y-4 text-center py-2">
          <AuthAlert variant="error" message="Please start your single sign-on attempt again from the sign-in page." />
          <Link href="/auth/login" className="block">
            <Button className="w-full min-h-[44px] py-3">Return to Sign In</Button>
          </Link>
        </div>
      </AuthScreenLayout>
    );
  }

  const providerLabel = OAUTH_PROVIDER_META[claims.provider]?.label || claims.provider;

  const handleSendOtp = async () => {
    if (sendingOtp || busy) return;
    setError('');
    setNotice('');
    setSendingOtp(true);
    try {
      await api.auth.requestOtp(claims.email);
      setOtpSent(true);
      setNotice(`We sent a 6-digit verification code to ${claims.email}.`);
    } catch (err: any) {
      setError(err?.message || 'Unable to send verification code. Please try again.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setNotice('');

    if (method === 'password' && !password) {
      setError('Please enter your account password.');
      return;
    }
    if (method === 'otp' && !otpCode.trim()) {
      setError('Please enter the 6-digit code sent to your email.');
      return;
    }
    if (claims.mfa_enabled && !mfaCode.trim()) {
      setError('Please enter your 2FA authenticator or recovery code.');
      return;
    }

    setBusy(true);
    try {
      const res = await api.auth.completeOAuthLink({
        link_token: linkToken,
        ...(method === 'password' ? { current_password: password } : { otp_code: otpCode.trim() }),
        ...(claims.mfa_enabled ? { mfa_code: mfaCode.trim() } : {}),
      });
      if (!res?.access_token) {
        throw new Error('Unable to complete account linking.');
      }
      localStorage.setItem('sf_token', res.access_token);
      const profile = await api.auth.profile().catch(() => null);
      const isPending = Boolean(profile?.workspace_pending ?? res?.workspace_pending);
      loginWithToken({
        ...res,
        ...(profile || {}),
        access_token: res.access_token,
        role: isPending ? null : (profile?.active_workspace?.role || profile?.role || res.role || null),
        full_name: profile?.full_name || profile?.name || res.full_name,
        email: profile?.email || res.email || claims.email,
        user_id: profile?.id || profile?._id || res.user_id,
        profilePhotoUrl: profile?.profilePhotoUrl || profile?.avatar_url || res.profilePhotoUrl || res.avatar_url,
        workspace_pending: isPending,
        requires_workspace_selection: Boolean(profile?.requires_workspace_selection ?? res?.requires_workspace_selection),
        workspaces: profile?.workspaces || res?.workspaces,
        active_workspace: profile?.active_workspace || res?.active_workspace,
        account_state: profile?.account_state || res?.account_state,
      });
    } catch (err: any) {
      setError(err?.message || `Unable to link ${providerLabel}. Please verify your credentials.`);
      setBusy(false);
    }
  };

  return (
    <AuthScreenLayout
      title={`Link ${providerLabel} sign-in`}
      subtitle={`An account for ${claims.email} already exists. Confirm ownership once to link ${providerLabel} and sign in.`}
      footer={
        <Link href="/auth/login" className="inline-flex items-center gap-1 font-semibold text-accent hover:text-accent2 transition-colors">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
        </Link>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-[6px] border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <OAuthProviderIcon provider={claims.provider} />
            <div className="min-w-0">
              <p className="font-semibold text-hi truncate">{providerLabel} Account Ready</p>
              <p className="font-mono text-[11px] text-mid truncate">{claims.email}</p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-[4px] border border-accent/30 bg-accent/10 px-2 py-0.5 font-mono text-[10px] text-accent shrink-0">
            <Link2 className="h-3 w-3" /> Link &amp; Sign In
          </span>
        </div>

        {method === 'password' && claims.has_password ? (
          <AuthInput
            label="Account password"
            type="password"
            value={password}
            onChange={setPassword}
            placeholder="Enter your existing password"
            autoComplete="current-password"
            disabled={busy}
            labelRight={
              <button
                type="button"
                onClick={() => {
                  setMethod('otp');
                  setError('');
                  setNotice('');
                }}
                className="font-mono text-[11px] font-medium text-accent hover:text-accent2 transition-colors cursor-pointer"
              >
                Use email code instead
              </button>
            }
          />
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={handleSendOtp}
                loading={sendingOtp}
                disabled={busy}
                className="w-full text-xs min-h-[40px]"
              >
                <MailCheck className="h-3.5 w-3.5" />
                {otpSent ? 'Resend 6-digit email code' : `Send 6-digit code to ${claims.email}`}
              </Button>
            </div>
            <AuthInput
              label="Email verification code"
              value={otpCode}
              onChange={setOtpCode}
              placeholder="6-digit code"
              inputMode="numeric"
              maxLength={6}
              autoComplete="one-time-code"
              disabled={busy}
              labelRight={
                claims.has_password ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMethod('password');
                      setError('');
                      setNotice('');
                    }}
                    className="font-mono text-[11px] font-medium text-accent hover:text-accent2 transition-colors cursor-pointer"
                  >
                    Use password instead
                  </button>
                ) : undefined
              }
            />
          </div>
        )}

        {claims.mfa_enabled && (
          <AuthInput
            label="Two-factor authenticator or recovery code"
            value={mfaCode}
            onChange={setMfaCode}
            placeholder="123456 or XXXX-XXXX"
            autoComplete="one-time-code"
            disabled={busy}
          />
        )}

        <AuthAlert variant="error" message={error} />
        <AuthAlert variant="notice" message={!error ? notice : ''} />

        <Button type="submit" loading={busy} className="w-full min-h-[44px] py-3">
          <ShieldCheck className="h-4 w-4" /> Verify, Link {providerLabel} &amp; Sign In
        </Button>
      </form>
    </AuthScreenLayout>
  );
}

export default function LinkAccountPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout title="Link your account" subtitle="Preparing verification...">
          <AuthFormSkeleton rows={2} />
        </AuthScreenLayout>
      }
    >
      <LinkAccountContent />
    </Suspense>
  );
}
