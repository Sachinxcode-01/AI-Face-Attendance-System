'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { GraduationCap, HeartHandshake, UserRound } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/Button';
import { UserRole } from '@/lib/types';
import { getRoleRedirectPath } from '@/lib/auth';

const PUBLIC_ROLES: { value: UserRole; label: string; icon: React.ElementType; desc: string }[] = [
  { value: 'student', label: 'Student', icon: GraduationCap, desc: 'Institutional student access' },
  { value: 'parent', label: 'Parent / Guardian', icon: HeartHandshake, desc: 'Requires ward invitation' },
];

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('student');
  const [invitedNotice, setInvitedNotice] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const requested = searchParams.get('role')?.toLowerCase();
    if (requested === 'parent' || requested === 'student') {
      setRole(requested);
      setInvitedNotice(false);
    } else if (requested === 'teacher' || requested === 'admin' || requested === 'super_admin') {
      setInvitedNotice(true);
    }
  }, [searchParams]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();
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

    setBusy(true);
    try {
      const res = await register({
        full_name: trimmedName,
        email: trimmedEmail,
        role,
        password,
        confirm_password: confirmPassword,
        terms_accepted: acceptedTerms,
        privacy_acknowledged: acceptedTerms,
      });
      if (res.success) {
        if ((res as { hasToken?: boolean }).hasToken) {
          router.push(getRoleRedirectPath(role));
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
    }
  };

  return (
    <AuthScreenLayout
      title="Create your account"
      subtitle="Register with your institutional email. Staff and admin accounts require an invitation."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/auth/login" className="font-semibold text-accent hover:text-accent2 transition-colors">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        {invitedNotice && (
          <div className="rounded-xl border border-accent/30 bg-accent/10 px-3 py-2.5 text-xs text-mid">
            Faculty and administrator accounts are provisioned by invitation.{' '}
            <Link href="/auth/accept-invitation" className="font-semibold text-accent hover:underline">
              Have an invite token?
            </Link>
          </div>
        )}
        <AuthInput label="Full name" value={name} onChange={setName} placeholder="e.g. Alice Smith" autoComplete="name" disabled={busy} />
        <AuthInput label="Email" type="email" value={email} onChange={setEmail} placeholder="you@smartface.pro" autoComplete="email" disabled={busy} />

        <div>
          <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-mid">Account Type</label>
          <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
            {PUBLIC_ROLES.map(({ value, label, icon: Icon, desc }) => (
              <button
                key={value}
                type="button"
                disabled={busy}
                onClick={() => setRole(value)}
                aria-pressed={role === value}
                className={`flex flex-col items-start gap-1 rounded-[14px] border p-3 text-left transition-all duration-200 ease-bytune hover:-translate-y-0.5 active:scale-[0.98] disabled:opacity-50 cursor-pointer ${
                  role === value
                    ? 'border-accent/80 bg-accent/15 text-white shadow-[0_0_16px_rgba(143,139,255,0.22)]'
                    : 'border-white/[0.08] bg-surface text-mid hover:border-white/25 hover:text-hi'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Icon className={`h-4 w-4 shrink-0 transition-colors ${role === value ? 'text-accent' : 'text-faint'}`} />
                  <span>{label}</span>
                </div>
                <span className="text-[10.5px] leading-snug text-faint">{desc}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <AuthInput label="Password" type="password" value={password} onChange={setPassword} placeholder="Min. 8 chars or 12+ passphrase" autoComplete="new-password" disabled={busy} />
          <PasswordStrength password={password} />
        </div>

        <AuthInput label="Confirm password" type="password" value={confirmPassword} onChange={setConfirmPassword} placeholder="Repeat password" autoComplete="new-password" disabled={busy} />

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
            {' '}and{' '}
            <Link href="/privacy" className="text-accent hover:underline">Privacy Policy</Link>.
          </span>
        </label>

        <AuthAlert variant="error" message={error} />

        <Button type="submit" loading={busy} className="w-full min-h-[44px] py-3">
          <UserRound className="h-4 w-4" /> Create Account
        </Button>
      </form>
    </AuthScreenLayout>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout
          title="Create your account"
          subtitle="Register with your institutional email. Staff and admin accounts require an invitation."
        >
          <AuthFormSkeleton rows={4} />
        </AuthScreenLayout>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}
