'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { GraduationCap, HeartHandshake, ShieldCheck, Users } from 'lucide-react';
import LoginCardSection, { type LoginRoleOption } from '@/components/ui/login-signup';
import { useAuth } from '@/contexts/AuthContext';
import { getRoleRedirectPath, getSafeRedirectPath, isValidUserRole } from '@/lib/auth';
import { API_BASE_URL } from '@/lib/constants';
import type { UserRole } from '@/lib/types';

const REMEMBER_EMAIL_KEY = 'sf_remember_login_email';

const ROLE_BUTTONS: LoginRoleOption[] = [
  { role: 'student', label: 'Student', icon: GraduationCap, hint: 'alice@smartface.pro' },
  { role: 'teacher', label: 'Teacher', icon: Users, hint: 'marcus.vance@smartface.pro' },
  { role: 'admin', label: 'Admin', icon: ShieldCheck, hint: 'evelyn.cross@smartface.pro' },
  { role: 'parent', label: 'Parent', icon: HeartHandshake, hint: 'sarah.smith@parent.net' },
];

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { role: currentRole, login, loginWithCredentials } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberEmail, setRememberEmail] = useState(true);
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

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
    if (busy) return;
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
    if (busy) return;
    setError('');
    setNotice('');
    setSelectedRole(role);
    setBusy(true);
    try {
      const res = await login(role);
      if (res.success) {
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

const handleSocialLogin = (provider: 'google' | 'github') => {
  if (busy) return;
  setError('');
  setBusy(true);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const target = `${API_BASE_URL}/auth/${provider}?redirect_origin=${encodeURIComponent(origin)}`;
  window.location.assign(target);
};

return (
  <LoginCardSection
    email={email}
    onEmailChange={setEmail}
    password={password}
    onPasswordChange={setPassword}
    rememberEmail={rememberEmail}
    onRememberEmailChange={setRememberEmail}
    onSubmit={submit}
    busy={busy}
    error={error}
    notice={notice}
    roleOptions={ROLE_BUTTONS}
    selectedRole={selectedRole}
    onRoleSelect={demoLogin}
    onSocialLogin={handleSocialLogin}
  />
);
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#070A14]" />}>
      <LoginForm />
    </Suspense>
  );
}
