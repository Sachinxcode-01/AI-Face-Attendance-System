'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { AuthFormSkeleton, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { OAUTH_PROVIDER_META, OAuthProviderId } from '@/components/auth/OAuthProviderIcons';
import { Button } from '@/components/ui/Button';

const ERROR_MESSAGES: Record<string, string> = {
  oauth_cancelled: 'Sign-in was cancelled at the identity provider.',
  invalid_oauth_state: 'Security check failed: invalid or expired OAuth state. Please try again.',
  oauth_unconfigured: 'This identity provider is not configured on the server yet.',
  unverified_email: 'Your identity provider account does not have a verified email address.',
  missing_id_token: 'The identity provider did not return a valid identity token.',
  invalid_nonce: 'Security check failed: invalid OpenID Connect nonce. Please try again.',
  account_link_required: 'An account with this email already exists. Sign in with your existing method or link this provider when prompted.',
  provider_already_linked: 'This external provider account is already linked to a different SmartFace user.',
  account_inactive: 'Your account is currently suspended or inactive. Contact your institution administrator.',
  institution_inactive: 'Your institution is suspended or your membership has been revoked. Contact your administrator.',
  service_unavailable: 'Authentication service is temporarily unavailable. Please try again.',
  oauth_failed: 'Unable to complete single sign-on. Please try again.',
};

function AuthErrorContent() {
  const searchParams = useSearchParams();
  const code = searchParams.get('error') || 'oauth_failed';
  const rawProvider = (searchParams.get('provider') || '').toLowerCase() as OAuthProviderId;
  const providerLabel = OAUTH_PROVIDER_META[rawProvider]?.label;
  const message = ERROR_MESSAGES[code] || 'An authentication error occurred. Please sign in again.';

  return (
    <AuthScreenLayout
      title={providerLabel ? `${providerLabel} authentication error` : 'Authentication error'}
      subtitle="We could not complete your sign-in request."
    >
      <div className="space-y-4 text-center py-2">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-[8px] bg-red-500/10 text-red-400 border border-red-500/20">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <p className="text-xs text-red-300 font-mono leading-relaxed">{message}</p>
        <div className="pt-2 space-y-2">
          <Link href="/auth/login" className="block">
            <Button className="w-full min-h-[44px] py-3">Return to Sign In</Button>
          </Link>
        </div>
      </div>
    </AuthScreenLayout>
  );
}

export default function AuthErrorPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout title="Authentication error" subtitle="We could not complete your sign-in request.">
          <AuthFormSkeleton rows={1} />
        </AuthScreenLayout>
      }
    >
      <AuthErrorContent />
    </Suspense>
  );
}
