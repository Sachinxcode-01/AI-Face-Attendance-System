'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { KeyRound } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { PasswordStrength } from '@/components/auth/PasswordStrength';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const queryEmail = searchParams.get('email');
    if (queryEmail) {
      setEmail(queryEmail.trim().toLowerCase());
    }
  }, [searchParams]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedOtp = otp.trim();
    if (!trimmedEmail) return setError('Enter your registered email address.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return setError('Enter a valid email address.');
    }
    if (!/^\d{6}$/.test(trimmedOtp)) {
      return setError('Enter the 6-digit numeric passcode.');
    }
    if (password.length < 8) return setError('Password must be at least 8 characters.');
    if (password.length > 128) return setError('Password must be at most 128 characters.');
    if (
      password.length < 12 &&
      (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password))
    ) {
      return setError('Passwords under 12 characters must include uppercase, lowercase, numbers, and special characters.');
    }
    if (password !== confirm) return setError('Passwords do not match.');

    setBusy(true);
    try {
      const res = await api.auth.resetPassword({
        email: trimmedEmail,
        otp: trimmedOtp,
        new_password: password,
      });
      if (res && (res as any).success === false) {
        setError((res as any).message || 'Password reset failed. Invalid or expired OTP.');
      } else {
        router.push('/auth/login?reset=success');
      }
    } catch (err: any) {
      setError(err?.message || 'Password reset failed. Invalid or expired OTP.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthScreenLayout
      title="Set new password"
      subtitle="Enter the passcode from your email and choose a new password."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link href="/auth/forgot-password" className="font-semibold text-accent hover:text-accent2 transition-colors">
            Request a new passcode
          </Link>
          <Link href="/auth/login" className="text-mid hover:text-white transition-colors">
            Back to sign in
          </Link>
        </div>
      }
    >
      <form onSubmit={submit} noValidate className="space-y-4">
        <AuthInput label="Registered email" type="email" value={email} onChange={setEmail} placeholder="you@smartface.pro" autoComplete="email" disabled={busy} />
        <AuthInput label="6-digit passcode" value={otp} onChange={setOtp} placeholder="000000" autoComplete="one-time-code" inputMode="numeric" maxLength={6} disabled={busy} />
        <div>
          <AuthInput label="New password" type="password" value={password} onChange={setPassword} placeholder="Min. 8 chars or 12+ passphrase" autoComplete="new-password" disabled={busy} />
          <PasswordStrength password={password} />
        </div>
        <AuthInput label="Confirm password" type="password" value={confirm} onChange={setConfirm} placeholder="Repeat new password" autoComplete="new-password" disabled={busy} />
        <AuthAlert variant="error" message={error} />
        <Button type="submit" loading={busy} disabled={busy} className="w-full min-h-[44px] py-3">
          <KeyRound className="h-4 w-4" /> Reset Password
        </Button>
      </form>
    </AuthScreenLayout>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout
          title="Set new password"
          subtitle="Enter the passcode from your email and choose a new password."
        >
          <AuthFormSkeleton rows={4} />
        </AuthScreenLayout>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
