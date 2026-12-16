'use client';

import React, { Suspense, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { LifeBuoy, Ticket, UserRound } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { GitHubBrandIcon, GoogleBrandIcon } from '@/components/auth/OAuthProviderIcons';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { TurnstileWidget, type TurnstileWidgetHandle } from '@/components/auth/TurnstileWidget';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/Button';
import { API_BASE_URL, COMPANY_CONTACT, TURNSTILE_SITEKEY } from '@/lib/constants';
import { getRoleRedirectPath } from '@/lib/auth';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [invitationCode, setInvitationCode] = useState(searchParams.get('invite') || '');
  const [showInviteField, setShowInviteField] = useState(Boolean(searchParams.get('invite')));
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileRef = useRef<TurnstileWidgetHandle | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedInvite = invitationCode.trim();

    if (!trimmedName) {
      setError('Full name is required.');
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password.length < 12) {
      const hasUpper = /[A-Z]/.test(password);
      const hasLower = /[a-z]/.test(password);
      const hasNumber = /[0-9]/.test(password);
      const hasSpecial = /[^A-Za-z0-9]/.test(password);
      if (!hasUpper || !hasLower || !hasNumber || !hasSpecial) {
        setError('Passwords under 12 characters must contain uppercase, lowercase, number, and special character.');
        return;
      }
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please acknowledge the Terms of Service and Privacy Policy.');
      return;
    }
    if (TURNSTILE_SITEKEY && !turnstileToken) {
      setError('Please complete the security verification check.');
      return;
    }

    setBusy(true);
    let regSucceeded = false;
    try {
      const res = await register({
        full_name: trimmedName,
        email: trimmedEmail,
        password,
        confirm_password: confirmPassword,
        ...(trimmedInvite ? { invitation_code: trimmedInvite } : {}),
        terms_accepted: acceptedTerms,
        privacy_acknowledged: acceptedTerms,
        turnstileToken,
      });
      if (res.success) {
        regSucceeded = true;
        if ((res as { hasToken?: boolean }).hasToken) {
          router.push(getRoleRedirectPath('student'));
        } else if (trimmedInvite) {
          router.push('/auth/login?registered=1');
        } else {
          router.push(`/auth/verify?email=${encodeURIComponent(trimmedEmail)}&mode=email`);
        }
        return;
      }
      setBusy(false);
      setError(res.error || 'Registration failed. Please try again.');
    } catch {
      setBusy(false);
      setError('An unexpected error occurred. Please try again.');
    } finally {
      if (!regSucceeded) {
        turnstileRef.current?.reset();
      }
    }
  };

  const handleSocialRegister = (provider: 'google' | 'github') => {
    if (busy) return;
    setBusy(true);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    window.location.assign(`${API_BASE_URL}/auth/${provider}?redirect_origin=${encodeURIComponent(origin)}`);
  };

  return (
    <AuthScreenLayout
      title="Create your SmartFace account"
      subtitle="Establish your unified academic identity. Institutional roles are provisioned by enrolment or invitation."
      footer={
        <div className="space-y-3">
          <p>
            Already have an account?{' '}
            <Link href="/auth/login" className="font-semibold text-accent hover:text-accent2 transition-colors">
              Sign in
            </Link>
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-mono text-faint">
            <a
              href={`mailto:${COMPANY_CONTACT.email}?subject=SmartFace%20Registration%20Help`}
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
      <form onSubmit={submit} noValidate className="space-y-4">
        <AuthInput label="Full name" value={name} onChange={setName} placeholder="e.g. Alice Smith" autoComplete="name" disabled={busy} />
        <AuthInput label="Email address" type="email" value={email} onChange={setEmail} placeholder="you@institution.edu" autoComplete="email" disabled={busy} />

        <div>
          <AuthInput label="Password" type="password" value={password} onChange={setPassword} placeholder="Min. 8 chars or 12+ passphrase" autoComplete="new-password" disabled={busy} />
          <PasswordStrength password={password} />
        </div>

        <AuthInput label="Confirm password" type="password" value={confirmPassword} onChange={setConfirmPassword} placeholder="Repeat password" autoComplete="new-password" disabled={busy} />

        {showInviteField ? (
          <AuthInput
            label="Invitation code (optional)"
            value={invitationCode}
            onChange={setInvitationCode}
            placeholder="Paste institutional invitation code"
            required={false}
            disabled={busy}
            labelRight={
              <Link href="/auth/accept-invitation" className="font-mono text-[10.5px] text-accent hover:underline">
                Full invite page
              </Link>
            }
          />
        ) : (
          <button
            type="button"
            onClick={() => setShowInviteField(true)}
            className="inline-flex items-center gap-1.5 font-mono text-[11px] text-accent hover:text-accent2 transition-colors cursor-pointer"
          >
            <Ticket className="h-3.5 w-3.5" /> Have an institutional invitation code?
          </button>
        )}

        <label className="flex items-start gap-2.5 text-xs text-mid cursor-pointer select-none">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            disabled={busy}
            className="mt-0.5 h-4 w-4 rounded border-white/20 bg-surface accent-accent cursor-pointer"
          />
          <span>
            I agree to the{' '}
            <Link href="/terms" className="text-accent hover:underline">Terms of Service</Link>
            {' '}and acknowledge the{' '}
            <Link href="/privacy" className="text-accent hover:underline">Privacy Policy</Link>.
          </span>
        </label>

        <TurnstileWidget ref={turnstileRef} action="signup" onTokenChange={setTurnstileToken} className="py-0.5" />

        <AuthAlert variant="error" message={error} />

        <Button
          type="submit"
          loading={busy}
          disabled={busy || (Boolean(TURNSTILE_SITEKEY) && !turnstileToken)}
          className="w-full min-h-[44px] py-3"
        >
          <UserRound className="h-4 w-4" /> Create Account
        </Button>

        <div className="flex items-center gap-3 py-0.5">
          <div className="h-px flex-1 bg-white/[0.08]" />
          <span className="font-mono text-[10px] uppercase tracking-widest text-faint whitespace-nowrap">
            or register with
          </span>
          <div className="h-px flex-1 bg-white/[0.08]" />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSocialRegister('google')}
            className="flex min-h-[40px] items-center justify-center gap-2 rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 text-xs font-medium text-hi hover:border-white/25 hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
          >
            <GoogleBrandIcon />
            <span>Google</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSocialRegister('github')}
            className="flex min-h-[40px] items-center justify-center gap-2 rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 text-xs font-medium text-hi hover:border-white/25 hover:bg-white/[0.06] transition-colors cursor-pointer disabled:opacity-50"
          >
            <GitHubBrandIcon />
            <span>GitHub</span>
          </button>
        </div>
      </form>
    </AuthScreenLayout>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout
          title="Create your SmartFace account"
          subtitle="Establish your unified academic identity. Institutional roles are provisioned by enrolment or invitation."
        >
          <AuthFormSkeleton rows={4} />
        </AuthScreenLayout>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
