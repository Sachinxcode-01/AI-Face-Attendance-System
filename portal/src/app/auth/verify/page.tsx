'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { OtpInput } from '@/components/auth/OtpInput';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';

function VerifyContent() {
  const searchParams = useSearchParams();
  const initialEmail = searchParams?.get('email') || '';
  const mode = searchParams?.get('mode') === 'email' ? 'email' : 'login';
  const [email, setEmail] = useState(initialEmail);
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''));
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [resendMsg, setResendMsg] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const { loginWithToken } = useAuth();

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const verifyCode = async (otpCode: string) => {
    if (resending || loading) return;
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setError('Please provide the account email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!/^\d{6}$/.test(otpCode)) {
      setError('Please enter the 6-digit numeric code.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      if (mode === 'email') {
        const res = await api.auth.verifyEmail(trimmedEmail, otpCode);
        if (res && res.email_verified) {
          setDone(true);
        } else {
          setError(res?.message || 'Verification failed. Please check the code.');
        }
      } else {
        const res = await api.auth.verifyOtp(trimmedEmail, otpCode);
        if (res && res.mfa_required && res.mfa_token) {
          try {
            window.sessionStorage.setItem('sf_mfa_token', res.mfa_token);
          } catch { }
          window.location.assign('/auth/mfa');
          return;
        }
        if (res && res.access_token) {
          loginWithToken({
            ...res,
            access_token: res.access_token,
            role: res.role,
            full_name: res.full_name,
            email: res.email || trimmedEmail,
            user_id: res.user_id,
            profilePhotoUrl: res.profilePhotoUrl,
          });
        } else {
          setDone(true);
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Verification failed. Please check the passcode.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resending || cooldown > 0) return;
    const normalized = email.trim().toLowerCase();
    if (!normalized) {
      setError('Enter your account email first to resend code.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError('Please enter a valid email address.');
      return;
    }
    setError('');
    setResendMsg('');
    setResending(true);
    try {
      const res = mode === 'email'
        ? await api.auth.sendVerification(normalized)
        : await api.auth.requestOtp(normalized);
      if (res && (res as any).success === false) {
        setError(res.message || 'Failed to resend code. Please try again.');
      } else {
        setResendMsg(res?.message || 'A new verification code has been dispatched to your email.');
        setCooldown(60);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to resend code. Please try again.');
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthScreenLayout
      title={mode === 'email' ? 'Verify your email' : 'Verify your identity'}
      subtitle="Enter the 6-digit confirmation code sent to your email."
      footer={
        <Link href="/auth/login" className="inline-flex items-center gap-1.5 font-semibold text-accent hover:text-accent2 transition-colors">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
        </Link>
      }
    >
      {done ? (
        <div className="py-4 text-center" role="status" aria-live="polite">
          <div className="mx-auto mb-3.5 flex h-11 w-11 items-center justify-center rounded-[8px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <p className="font-display text-sm font-semibold text-hi">Email verified</p>
          <p className="mt-1 font-mono text-xs text-mid">Your account email is now verified. You can sign in securely.</p>
          <Link href="/auth/login" className="mt-5 block">
            <Button className="w-full min-h-[44px] py-3">Go to sign in</Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {!initialEmail && (
            <AuthInput
              label="Account Email"
              type="email"
              value={email}
              onChange={setEmail}
              placeholder="you@smartface.pro"
              autoComplete="email"
              disabled={loading || resending}
            />
          )}

          <OtpInput value={digits} onChange={setDigits} onComplete={verifyCode} disabled={loading || resending} />

          <Button
            type="button"
            loading={loading}
            disabled={digits.some((d) => !d) || loading || resending}
            onClick={() => verifyCode(digits.join(''))}
            className="w-full min-h-[44px] py-3"
          >
            Verify Code
          </Button>

          <AuthAlert variant="error" message={error} />
          <AuthAlert variant="success" message={!error ? resendMsg : ''} />
        </div>
      )}
      {!done && (
        <p className="mt-5 text-center font-mono text-[11px] text-faint">
          Didn&apos;t receive it?{' '}
          <button
            type="button"
            onClick={handleResend}
            disabled={loading || resending || cooldown > 0}
            className="font-semibold text-accent hover:text-accent2 transition-colors cursor-pointer disabled:opacity-50"
          >
            {resending ? 'Sending code...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
          </button>
        </p>
      )}
    </AuthScreenLayout>
  );
}

export default function VerifyPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout
          title="Verify your identity"
          subtitle="Enter the 6-digit confirmation code sent to your email."
        >
          <AuthFormSkeleton rows={2} />
        </AuthScreenLayout>
      }
    >
      <VerifyContent />
    </Suspense>
  );
}
