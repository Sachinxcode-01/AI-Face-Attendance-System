'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Mail, ArrowLeft } from 'lucide-react';
import { AuthAlert, AuthInput, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setError('Please enter your registered email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      await api.auth.forgotPassword(trimmed);
      setEmail(trimmed);
      setSent(true);
    } catch (err: any) {
      const msg = err?.message || '';
      if (err?.status === 429 || /too many|wait/i.test(msg)) {
        setError(msg || 'Too many reset requests. Please wait a moment and try again.');
      } else {
        setError(msg || 'Unable to send reset passcode. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthScreenLayout
      title="Reset your password"
      subtitle="We will send a one-time passcode to your registered campus email."
      footer={
        <Link href="/auth/login" className="inline-flex items-center gap-1 font-semibold text-accent hover:text-accent2 transition-colors">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
        </Link>
      }
    >
      {sent ? (
        <div className="py-4 text-center" role="status" aria-live="polite">
          <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-[0_0_20px_rgba(52,211,153,0.18)]">
            <Mail className="h-6 w-6" />
          </div>
          <p className="font-display text-sm font-semibold text-hi">Passcode sent</p>
          <p className="mt-1.5 font-mono text-xs text-mid">
            Check <span className="text-accent">{email}</span> for your OTP. It expires in 5 minutes.
          </p>
          <Link href={`/auth/reset-password?email=${encodeURIComponent(email)}`} className="mt-5 block">
            <Button className="w-full min-h-[44px] py-3">Continue to reset</Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          <AuthInput label="Registered email" type="email" value={email} onChange={setEmail} placeholder="you@smartface.pro" autoComplete="email" required disabled={busy} />
          <AuthAlert variant="error" message={error} />
          <Button type="submit" loading={busy} disabled={busy} className="w-full min-h-[44px] py-3">
            Send Reset Link
          </Button>
        </form>
      )}
    </AuthScreenLayout>
  );
}
