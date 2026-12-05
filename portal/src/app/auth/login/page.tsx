'use client';

import React, { Suspense, useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2, GraduationCap, HeartHandshake, LogIn, ShieldCheck, Users } from 'lucide-react';
import { AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { getRoleRedirectPath, getSafeRedirectPath, isValidUserRole } from '@/lib/auth';
import { API_BASE_URL } from '@/lib/constants';
import type { UserRole } from '@/lib/types';

const REMEMBER_EMAIL_KEY = 'sf_remember_login_email';

const ROLE_OPTIONS: Array<{
  role: UserRole;
  label: string;
  hint: string;
  icon: React.ElementType;
}> = [
  { role: 'student', label: 'Student', hint: 'alice@smartface.pro', icon: GraduationCap },
  { role: 'teacher', label: 'Teacher', hint: 'marcus.vance@smartface.pro', icon: Users },
  { role: 'admin', label: 'Admin', hint: 'evelyn.cross@smartface.pro', icon: ShieldCheck },
  { role: 'parent', label: 'Parent', hint: 'sarah.smith@parent.net', icon: HeartHandshake },
];

function GoogleBrandIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

function MicrosoftBrandIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#F25022" d="M1 1h10.5v10.5H1z" />
      <path fill="#7FBA00" d="M12.5 1H23v10.5H12.5z" />
      <path fill="#00A4EF" d="M1 12.5h10.5V23H1z" />
      <path fill="#FFB900" d="M12.5 12.5H23V23H12.5z" />
    </svg>
  );
}

function GitHubBrandIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.07 11.07 0 0 1 5.79 0c2.21-1.49 3.18-1.18 3.18-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.4-5.26 5.68.41.36.78 1.07.78 2.15 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

function AppleBrandIcon() {
  return (
    <svg className="h-4 w-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43Zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45Z" />
    </svg>
  );
}

const PROVIDERS = [
  { id: 'google', label: 'Google', Icon: GoogleBrandIcon, supported: true },
  { id: 'microsoft', label: 'Microsoft', Icon: MicrosoftBrandIcon, supported: false },
  { id: 'github', label: 'GitHub', Icon: GitHubBrandIcon, supported: true },
  { id: 'apple', label: 'Apple', Icon: AppleBrandIcon, supported: false },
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
    const fallback = getRoleRedirectPath(userRole || currentRole);
    const target = getSafeRedirectPath(searchParams.get('from'), fallback);
    router.push(target);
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
    setError('');
    setNotice('');
    setBusy(true);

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

      const res = await loginWithCredentials(trimmedEmail, password, rememberEmail);
      if (res.mfaRequired && res.mfaToken) {
        try {
          window.sessionStorage.setItem('sf_mfa_token', res.mfaToken);
        } catch { }
        router.push('/auth/mfa');
        return;
      }
      if (res.success) {
        setSucceeded(true);
        setNotice('Signed in. Redirecting to your workspace...');
        redirectAfterAuth(res.role);
        return;
      }
      setBusy(false);
      setError(res.error || 'Unable to sign in. Check your credentials and try again.');
    } catch {
      setBusy(false);
      setError('An unexpected error occurred. Please try again.');
    }
  };

  const demoLogin = async (role: UserRole) => {
    if (busy || succeeded) return;
    setError('');
    setNotice('');
    setSelectedRole(role);
    setBusy(true);
    try {
      const res = await login(role);
      if (res.success) {
        setSucceeded(true);
        redirectAfterAuth(res.role || role);
        return;
      }
      setError(res.error || 'Unable to start demo session right now.');
    } catch {
      setError('Unable to start demo session right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleSocialLogin = (provider: (typeof PROVIDERS)[number]) => {
    if (busy || succeeded) return;
    setError('');
    if (!provider.supported) {
      setNotice(`${provider.label} SSO requires enterprise tenant configuration. Use Google, GitHub, or campus email.`);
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
          <label htmlFor={rememberId} className="inline-flex items-center gap-2 text-mid cursor-pointer select-none">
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

          <Link href="/auth/verify" className="font-mono text-[11px] text-mid hover:text-accent transition-colors">
            Verify email / OTP
          </Link>
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300 font-mono">
            {error}
          </p>
        )}

        {notice && !error && (
          <p role="status" aria-live="polite" className="rounded-xl border border-accent/30 bg-accent/10 px-3 py-2 text-xs text-hi font-mono">
            {notice}
          </p>
        )}

        <Button
          type="submit"
          loading={busy && !succeeded}
          disabled={busy || succeeded}
          className={`w-full py-3 ${succeeded ? '!bg-emerald-400 !bg-none !text-[#050507]' : ''}`}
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
                className="flex h-9 items-center justify-center gap-2 rounded-xl border border-[var(--hairline)] bg-surface px-3 text-xs font-medium text-hi transition-all hover:-translate-y-0.5 hover:border-white/25 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] disabled:opacity-50 cursor-pointer"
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="group" aria-label="Demo role quick sign-in">
            {ROLE_OPTIONS.map(({ role, label, hint, icon: Icon }) => {
              const active = selectedRole === role;
              return (
                <button
                  key={role}
                  type="button"
                  disabled={busy || succeeded}
                  onClick={() => demoLogin(role)}
                  title={`${label} demo (${hint})`}
                  aria-pressed={active}
                  className={`flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-xs font-semibold transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] disabled:opacity-50 cursor-pointer ${
                    active
                      ? 'border-accent bg-accent/15 text-white shadow-[0_0_12px_rgba(143,139,255,0.2)]'
                      : 'border-[var(--hairline)] bg-surface text-mid hover:border-white/25 hover:text-hi'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-accent' : 'text-mid'}`} aria-hidden="true" />
                  <span className="truncate">{label}</span>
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
      <Suspense fallback={<div className="py-12 text-center font-mono text-xs text-mid">Loading sign-in form...</div>}>
        <LoginForm />
      </Suspense>
    </AuthScreenLayout>
  );
}
