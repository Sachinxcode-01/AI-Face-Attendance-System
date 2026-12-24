'use client';

import React, { Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, LifeBuoy, LogIn } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import {
  GitHubBrandIcon,
  GoogleBrandIcon,
  LinkedInBrandIcon,
} from '@/components/auth/OAuthProviderIcons';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { getRoleRedirectPath, getSafeRedirectPath } from '@/lib/auth';
import { API_BASE_URL, COMPANY_CONTACT, TURNSTILE_SITEKEY } from '@/lib/constants';
import type { UserRole } from '@/lib/types';

type TurnstileWidgetId = string;
type TurnstileApi = {
  ready?: (cb: () => void) => void;
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme?: 'light' | 'dark' | 'auto';
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    }
  ) => TurnstileWidgetId;
  reset: (widgetId: TurnstileWidgetId) => void;
  remove?: (widgetId: TurnstileWidgetId) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    __sfTurnstileOnLoad?: () => void;
  }
}

const REMEMBER_EMAIL_KEY = 'sf_remember_login_email';
const REMEMBER_WS_PREF_KEY = 'sf_remember_workspace_pref';

const PROVIDERS = [
  { id: 'google', label: 'Continue with Google', shortLabel: 'Google', Icon: GoogleBrandIcon },
  { id: 'github', label: 'Continue with GitHub', shortLabel: 'GitHub', Icon: GitHubBrandIcon },
  { id: 'linkedin', label: 'Continue with LinkedIn', shortLabel: 'LinkedIn', Icon: LinkedInBrandIcon },
] as const;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rememberId = useId();
  const { role: currentRole, loginWithCredentials } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileError, setTurnstileError] = useState(false);
  const [turnstileRetryCount, setTurnstileRetryCount] = useState(0);
  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<TurnstileWidgetId | null>(null);

  const renderTurnstile = useCallback(() => {
    if (!turnstileContainerRef.current || turnstileWidgetIdRef.current !== null) return false;
    if (typeof window === 'undefined' || typeof window.turnstile?.render !== 'function' || !TURNSTILE_SITEKEY) {
      return false;
    }

    const mountWidget = () => {
      if (!turnstileContainerRef.current || turnstileWidgetIdRef.current !== null || !window.turnstile) return;
      try {
        setTurnstileError(false);
        turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
          sitekey: TURNSTILE_SITEKEY,
          action: 'login',
          theme: 'dark',
          callback: (token: string) => {
            setTurnstileToken(token);
            setTurnstileError(false);
          },
          'expired-callback': () => {
            setTurnstileToken('');
          },
          'error-callback': () => {
            setTurnstileToken('');
            setTurnstileError(true);
          },
        });
      } catch {
        setTurnstileError(true);
      }
    };

    if (typeof window.turnstile.ready === 'function') {
      window.turnstile.ready(mountWidget);
    } else {
      mountWidget();
    }
    return true;
  }, []);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken('');
    if (typeof window !== 'undefined' && window.turnstile && turnstileWidgetIdRef.current !== null) {
      window.turnstile.reset(turnstileWidgetIdRef.current);
    }
  }, []);

  const retryTurnstile = useCallback(() => {
    if (typeof window !== 'undefined') {
      if (window.turnstile?.remove && turnstileWidgetIdRef.current !== null) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // ignore
        }
        turnstileWidgetIdRef.current = null;
      }
      document
        .querySelectorAll('script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]')
        .forEach((el) => el.remove());
    }
    setTurnstileToken('');
    setTurnstileError(false);
    setTurnstileRetryCount((c) => c + 1);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__sfTurnstileOnLoad';
    let cancelled = false;

    const tryRender = () => {
      if (cancelled) return false;
      return renderTurnstile();
    };

    window.__sfTurnstileOnLoad = () => {
      tryRender();
    };

    let pollTimer: number | undefined;
    let timeoutTimer: number | undefined;

    if (!tryRender()) {
      let script = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      const onLoad = () => {
        tryRender();
      };
      const onError = () => {
        if (!cancelled) setTurnstileError(true);
      };

      if (!script) {
        script = document.createElement('script');
        script.src = SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        script.addEventListener('load', onLoad);
        script.addEventListener('error', onError);
        document.head.appendChild(script);
      } else {
        script.addEventListener('load', onLoad);
        script.addEventListener('error', onError);
      }

      pollTimer = window.setInterval(() => {
        if (tryRender() || turnstileWidgetIdRef.current !== null) {
          window.clearInterval(pollTimer);
        }
      }, 150);

      timeoutTimer = window.setTimeout(() => {
        if (!cancelled && turnstileWidgetIdRef.current === null) {
          setTurnstileError(true);
        }
      }, 10000);

      return () => {
        cancelled = true;
        window.clearInterval(pollTimer);
        window.clearTimeout(timeoutTimer);
        script?.removeEventListener('load', onLoad);
        script?.removeEventListener('error', onError);
        if (window.turnstile?.remove && turnstileWidgetIdRef.current !== null) {
          try {
            window.turnstile.remove(turnstileWidgetIdRef.current);
          } catch {
            // ignore
          }
          turnstileWidgetIdRef.current = null;
        }
      };
    }

    return () => {
      cancelled = true;
      if (window.turnstile?.remove && turnstileWidgetIdRef.current !== null) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // ignore
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [renderTurnstile, turnstileRetryCount]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_EMAIL_KEY);
      if (saved) setEmail(saved);
    } catch {
      // Ignore storage access restrictions
    }
    if (searchParams.get('registered') === '1') {
      setNotice('Account created. Verify your email, then sign in with your credentials.');
    } else if (searchParams.get('reset') === 'success') {
      setNotice('Password updated. Sign in with your new password.');
    } else if (searchParams.get('verified') === '1') {
      setNotice('Email verified. Sign in to access your workspace.');
    }
  }, [searchParams]);

  const redirectAfterAuth = (res: {
    role?: UserRole | null;
    requiresWorkspaceSelection?: boolean;
    workspacePending?: boolean;
    accountState?: string;
  }) => {
    const fromParam = searchParams.get('from');
    if (res.requiresWorkspaceSelection) {
      const target = fromParam
        ? `/auth/select-workspace?from=${encodeURIComponent(getSafeRedirectPath(fromParam, '/'))}`
        : '/auth/select-workspace';
      router.push(target);
      return;
    }
    if (res.workspacePending) {
      router.push('/auth/pending-access');
      return;
    }
    const resolvedRole = res.role || currentRole;
    const fallback = getRoleRedirectPath(resolvedRole);
    const safeFrom = getSafeRedirectPath(fromParam, fallback);
    const matchesRole =
      resolvedRole &&
      (safeFrom.startsWith(`/${resolvedRole}`) ||
        (['super_admin', 'hod', 'principal', 'management'].includes(resolvedRole) && safeFrom.startsWith('/admin')));
    router.push(matchesRole ? safeFrom : fallback);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || succeeded) return;
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    if (TURNSTILE_SITEKEY && !turnstileToken) {
      setError('Please complete the security verification check.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);

    let authSucceeded = false;
    try {
      let useLastWs = false;
      try {
        if (rememberMe && trimmedEmail) {
          window.localStorage.setItem(REMEMBER_EMAIL_KEY, trimmedEmail);
        } else {
          window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
        }
        useLastWs = window.localStorage.getItem(REMEMBER_WS_PREF_KEY) === '1';
      } catch {
        // Ignore storage errors
      }

      const res = await loginWithCredentials(trimmedEmail, password, rememberMe, turnstileToken, useLastWs);
      if (res.mfaRequired && res.mfaToken) {
        authSucceeded = true;
        try {
          window.sessionStorage.setItem('sf_mfa_token', res.mfaToken);
        } catch { }
        const fromParam = searchParams.get('from');
        router.push(fromParam ? `/auth/mfa?from=${encodeURIComponent(fromParam)}` : '/auth/mfa');
        return;
      }
      if (res.success) {
        authSucceeded = true;
        setSucceeded(true);
        setNotice(
          res.requiresWorkspaceSelection
            ? 'Identity verified. Choose your workspace...'
            : 'Signed in. Redirecting to your workspace...'
        );
        redirectAfterAuth(res);
        return;
      }
      if (res.accountState === 'email_verification_required') {
        setError(res.error || 'Please verify your email address before signing in.');
      } else {
        setError(res.error || 'Unable to sign in. Check your credentials and try again.');
      }
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      if (!authSucceeded) {
        setBusy(false);
        resetTurnstile();
      }
    }
  };

  const handleSocialLogin = (provider: (typeof PROVIDERS)[number]) => {
    if (busy || succeeded) return;
    setError('');
    setNotice('');
    setBusy(true);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const target = `${API_BASE_URL}/auth/${provider.id}?redirect_origin=${encodeURIComponent(origin)}`;
    window.location.assign(target);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <AuthInput
        label="Email address"
        type="email"
        value={email}
        onChange={setEmail}
        placeholder="you@institution.edu"
        autoComplete="email"
        disabled={busy || succeeded}
      />

      <AuthInput
        label="Password"
        type="password"
        value={password}
        onChange={setPassword}
        placeholder="Enter your password"
        autoComplete="current-password"
        disabled={busy || succeeded}
        labelRight={
          <Link
            href="/auth/forgot-password"
            className="font-mono text-[11px] font-medium text-accent hover:text-accent2 transition-colors"
          >
            Forgot password?
          </Link>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <label
          htmlFor={rememberId}
          className="inline-flex min-h-[32px] items-center gap-2 text-mid hover:text-hi transition-colors cursor-pointer select-none"
        >
          <input
            id={rememberId}
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            disabled={busy || succeeded}
            className="h-4 w-4 rounded border-white/20 bg-surface accent-accent cursor-pointer"
          />
          <span>Remember me</span>
        </label>

        <Link
          href="/auth/verify"
          className="inline-flex min-h-[32px] items-center font-mono text-[11px] text-mid hover:text-accent transition-colors"
        >
          Verify email / OTP
        </Link>
      </div>

      <div className="flex flex-col items-center justify-center py-0.5">
        <div ref={turnstileContainerRef} className="min-h-[65px] min-w-[300px]" />
        {turnstileError && (
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-center">
            <p className="font-mono text-[11px] text-red-400">
              Security verification failed to load. Disable script blockers and retry.
            </p>
            <button
              type="button"
              onClick={retryTurnstile}
              className="rounded-[4px] border border-white/15 bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-hi hover:bg-white/10 transition-colors cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
      </div>

      <AuthAlert variant="error" message={error} />
      <AuthAlert variant="notice" message={!error ? notice : ''} />

      <Button
        type="submit"
        loading={busy && !succeeded}
        disabled={busy || succeeded || (Boolean(TURNSTILE_SITEKEY) && !turnstileToken)}
        className={`w-full min-h-[44px] py-3 ${succeeded ? '!bg-emerald-400 !bg-none !text-[#050507] shadow-[0_0_24px_rgba(52,211,153,0.3)]' : ''}`}
      >
        {succeeded ? (
          <>
            <CheckCircle2 className="h-4 w-4" /> Signed in
          </>
        ) : (
          <>
            <LogIn className="h-4 w-4" /> {busy ? 'Signing in...' : 'Sign In'}
          </>
        )}
      </Button>

      {/* Divider */}
      <div className="flex items-center gap-3 py-0.5">
        <div className="h-px flex-1 bg-white/[0.08]" />
        <span className="font-mono text-[10px] uppercase tracking-widest text-faint whitespace-nowrap">
          or continue with
        </span>
        <div className="h-px flex-1 bg-white/[0.08]" />
      </div>

      {/* Single Sign-On Providers */}
      <div className="space-y-2" role="group" aria-label="Single sign-on providers">
        {PROVIDERS.slice(0, 2).map((provider) => {
          const BrandIcon = provider.Icon;
          return (
            <button
              key={provider.id}
              type="button"
              disabled={busy || succeeded}
              onClick={() => handleSocialLogin(provider)}
              aria-label={provider.label}
              className="flex w-full min-h-[42px] items-center justify-center gap-2.5 rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 text-xs font-medium text-hi shadow-[0_1px_2px_rgba(0,0,0,0.18)] transition-colors hover:border-white/25 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.99] disabled:opacity-50 cursor-pointer"
            >
              <BrandIcon />
              <span>{provider.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          disabled={busy || succeeded}
          onClick={() => handleSocialLogin(PROVIDERS[2])}
          aria-label={PROVIDERS[2].label}
          className="flex w-full min-h-[38px] items-center justify-center gap-2 rounded-[6px] border border-white/[0.06] bg-white/[0.02] px-3 text-xs font-medium text-mid transition-colors hover:border-white/20 hover:bg-white/[0.05] hover:text-hi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.99] disabled:opacity-50 cursor-pointer"
        >
          <LinkedInBrandIcon />
          <span>{PROVIDERS[2].label}</span>
        </button>
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthScreenLayout
      title="Welcome back to SmartFace"
      subtitle="Sign in to securely access your academic workspace."
      footer={
        <div className="space-y-3">
          <p>
            New to SmartFace?{' '}
            <Link href="/auth/register" className="font-semibold text-accent hover:text-accent2 transition-colors">
              Create account
            </Link>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-mono text-faint">
            <a
              href={`mailto:${COMPANY_CONTACT.email}?subject=SmartFace%20Sign-In%20Support`}
              className="inline-flex items-center gap-1 hover:text-mid transition-colors"
            >
              <LifeBuoy className="h-3 w-3" /> Help &amp; Support
            </a>
            <Link href="/privacy" className="hover:text-mid transition-colors">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-mid transition-colors">
              Terms of Service
            </Link>
          </div>
        </div>
      }
    >
      <Suspense fallback={<AuthFormSkeleton rows={3} />}>
        <LoginForm />
      </Suspense>
    </AuthScreenLayout>
  );
}
