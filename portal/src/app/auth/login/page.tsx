'use client';

import React, { Suspense, useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, Crown, GraduationCap, HeartHandshake, LogIn, ShieldCheck, Users } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import {
  GitHubBrandIcon,
  GoogleBrandIcon,
  LinkedInBrandIcon,
  MicrosoftBrandIcon,
} from '@/components/auth/OAuthProviderIcons';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { getRoleRedirectPath, getSafeRedirectPath, isValidUserRole } from '@/lib/auth';
import { API_BASE_URL, TURNSTILE_SITEKEY } from '@/lib/constants';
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

const ROLE_OPTIONS: Array<{
  role: UserRole;
  label: string;
  hint: string;
  icon: React.ElementType;
}> = [
  { role: 'student', label: 'Student', hint: 'bob@smartface.pro', icon: GraduationCap },
  { role: 'teacher', label: 'Teacher', hint: 'teacher@smartface.pro', icon: Users },
  { role: 'admin', label: 'Admin', hint: 'admin@smartface.pro', icon: ShieldCheck },
  { role: 'parent', label: 'Parent', hint: 'parent@smartface.pro', icon: HeartHandshake },
  { role: 'super_admin', label: 'Super Admin', hint: 'superadmin@smartface.pro', icon: Crown },
];

const PROVIDERS = [
  { id: 'google', label: 'Google', Icon: GoogleBrandIcon, supported: true },
  { id: 'microsoft', label: 'Microsoft', Icon: MicrosoftBrandIcon, supported: false },
  { id: 'github', label: 'GitHub', Icon: GitHubBrandIcon, supported: true },
  { id: 'linkedin', label: 'LinkedIn', Icon: LinkedInBrandIcon, supported: true },
] as const;

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rememberId = useId();
  const { role: currentRole, login, loginWithCredentials } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberEmail, setRememberEmail] = useState(true);
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileRendered, setTurnstileRendered] = useState(false);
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
        setTurnstileRendered(true);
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
    setTurnstileRendered(false);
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
        setTurnstileRendered(false);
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
      setTurnstileRendered(false);
    };
  }, [renderTurnstile, turnstileRetryCount]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_EMAIL_KEY);
      if (saved) setEmail(saved);
    } catch {
      // Ignore storage access restrictions
    }
    const roleParam = searchParams.get('role')?.toLowerCase();
    if (isValidUserRole(roleParam)) {
      setSelectedRole(roleParam);
    }
    if (searchParams.get('registered') === '1') {
      setNotice('Account created. Sign in with your campus credentials.');
    } else if (searchParams.get('reset') === 'success') {
      setNotice('Password updated. Sign in with your new password.');
    }
  }, [searchParams]);

  const redirectAfterAuth = (userRole?: UserRole) => {
    const resolvedRole = userRole || currentRole;
    const fallback = getRoleRedirectPath(resolvedRole);
    const fromParam = searchParams.get('from');
    const safeFrom = getSafeRedirectPath(fromParam, fallback);
    const matchesRole =
      resolvedRole &&
      (safeFrom.startsWith(`/${resolvedRole}`) || (resolvedRole === 'super_admin' && safeFrom.startsWith('/admin')));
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
    if (!turnstileToken) {
      setError('Please complete the security verification check.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);

    let authSucceeded = false;
    try {
      try {
        if (rememberEmail && trimmedEmail) {
          window.localStorage.setItem(REMEMBER_EMAIL_KEY, trimmedEmail);
        } else {
          window.localStorage.removeItem(REMEMBER_EMAIL_KEY);
        }
      } catch {
        // Ignore storage errors
      }

      const res = await loginWithCredentials(trimmedEmail, password, rememberEmail, turnstileToken);
      if (res.mfaRequired && res.mfaToken) {
        authSucceeded = true;
        try {
          window.sessionStorage.setItem('sf_mfa_token', res.mfaToken);
        } catch { }
        router.push('/auth/mfa');
        return;
      }
      if (res.success) {
        authSucceeded = true;
        setSucceeded(true);
        setNotice('Signed in. Redirecting to your workspace...');
        redirectAfterAuth(res.role);
        return;
      }
      setError(res.error || 'Unable to sign in. Check your credentials and try again.');
    } catch {
      setError('An unexpected error occurred. Please try again.');
    } finally {
      if (!authSucceeded) {
        setBusy(false);
        resetTurnstile();
      }
    }
  };

  const demoLogin = async (role: UserRole) => {
    if (busy || succeeded) return;
    if (!turnstileToken) {
      setError('Please complete the security verification check before launching a demo.');
      return;
    }
    setError('');
    setNotice('');
    setSelectedRole(role);
    setBusy(true);
    let demoSucceeded = false;
    try {
      const res = await login(role, turnstileToken);
      if (res.success) {
        demoSucceeded = true;
        setSucceeded(true);
        redirectAfterAuth(res.role || role);
        return;
      }
      setError(res.error || 'Unable to start demo session right now.');
    } catch {
      setError('Unable to start demo session right now.');
    } finally {
      setBusy(false);
      if (!demoSucceeded) {
        resetTurnstile();
      }
    }
  };

  const handleSocialLogin = (provider: (typeof PROVIDERS)[number]) => {
    if (busy || succeeded) return;
    setError('');
    if (!provider.supported) {
      setNotice(`${provider.label} SSO requires enterprise tenant configuration. Use Google, GitHub, LinkedIn, or campus email.`);
      return;
    }
    setNotice('');
    setBusy(true);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const target = `${API_BASE_URL}/auth/${provider.id}?redirect_origin=${encodeURIComponent(origin)}`;
    window.location.assign(target);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-3.5">
        <AuthInput
          label="Email"
          type="email"
          value={email}
          onChange={setEmail}
          placeholder="you@smartface.pro"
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
          <label htmlFor={rememberId} className="inline-flex min-h-[32px] items-center gap-2 text-mid hover:text-hi transition-colors cursor-pointer select-none">
            <input
              id={rememberId}
              type="checkbox"
              checked={rememberEmail}
              onChange={(e) => setRememberEmail(e.target.checked)}
              disabled={busy || succeeded}
              className="h-4 w-4 rounded border-white/20 bg-surface accent-accent cursor-pointer"
            />
            <span>Remember email</span>
          </label>

          <Link href="/auth/verify" className="inline-flex min-h-[32px] items-center font-mono text-[11px] text-mid hover:text-accent transition-colors">
            Verify email / OTP
          </Link>
        </div>

        <div className="flex flex-col items-center justify-center py-1">
          <div ref={turnstileContainerRef} className="min-h-[65px] min-w-[300px]" />
          {turnstileError && (
            <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-center">
              <p className="font-mono text-[11px] text-red-400">
                Security widget failed to load. Disable ad/script blockers and retry.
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
          disabled={busy || succeeded || !turnstileToken}
          className={`w-full min-h-[44px] py-3 ${succeeded ? '!bg-emerald-400 !bg-none !text-[#050507] shadow-[0_0_24px_rgba(52,211,153,0.3)]' : ''}`}
        >
          {succeeded ? (
            <>
              <CheckCircle2 className="h-4 w-4" /> Signed in
            </>
          ) : (
            <>
              <LogIn className="h-4 w-4" /> {busy ? 'Signing in...' : 'Sign in'}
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

        {/* Social Providers with Official Colored Brand Icons */}
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Single sign-on providers">
          {PROVIDERS.map((provider) => {
            const BrandIcon = provider.Icon;
            return (
              <button
                key={provider.id}
                type="button"
                disabled={busy || succeeded}
                onClick={() => handleSocialLogin(provider)}
                aria-label={`Continue with ${provider.label}`}
                className="flex min-h-[40px] items-center justify-center gap-2 rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 text-xs font-medium text-hi shadow-[0_1px_2px_rgba(0,0,0,0.18)] transition-colors hover:border-white/25 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] disabled:opacity-50 cursor-pointer"
              >
                <BrandIcon />
                <span>{provider.label}</span>
              </button>
            );
          })}
        </div>

        {/* Compact Instant Demo Role Cards */}
        <div className="pt-1">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-mid">
              Instant Demo Access
            </span>
            <span className="font-mono text-[10px] text-faint">
              pw: <span className="text-accent">demo1234</span>
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="group" aria-label="Demo role quick sign-in">
            {ROLE_OPTIONS.map(({ role, label, hint, icon: Icon }) => {
              const active = selectedRole === role;
              return (
                <button
                  key={role}
                  type="button"
                  disabled={busy || succeeded || !turnstileToken}
                  onClick={() => demoLogin(role)}
                  title={`${label} demo (${hint} / demo1234)`}
                  aria-pressed={active}
                  className={`flex flex-col items-start justify-center gap-0.5 rounded-[6px] border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] disabled:opacity-50 cursor-pointer ${
                    active
                      ? 'border-accent/80 bg-accent/15 text-white'
                      : 'border-[var(--hairline)] bg-bg1 text-mid hover:border-white/25 hover:bg-white/[0.04] hover:text-hi'
                  } ${role === 'super_admin' ? 'col-span-2 sm:col-span-1' : ''}`}
                >
                  <span className="flex w-full items-center gap-1.5 text-xs font-semibold">
                    <Icon className={`h-3.5 w-3.5 shrink-0 transition-colors ${active ? 'text-accent' : 'text-mid'}`} aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </span>
                  <span className="w-full truncate font-mono text-[9.5px] text-faint">
                    {hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </form>
  );
}

export default function LoginPage() {
  return (
    <AuthScreenLayout
      title="Welcome back"
      subtitle="Sign in with your institutional credentials or launch a verified campus demo."
      footer={
        <>
          New to SmartFace?{' '}
          <Link href="/auth/register" className="font-semibold text-accent hover:text-accent2 transition-colors">
            Create an account
          </Link>
        </>
      }
    >
      <Suspense fallback={<AuthFormSkeleton rows={2} />}>
        <LoginForm />
      </Suspense>
    </AuthScreenLayout>
  );
}
