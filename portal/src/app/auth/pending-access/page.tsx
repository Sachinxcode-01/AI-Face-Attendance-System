'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Clock, LifeBuoy, LogOut, MailCheck, RefreshCw, ShieldAlert, Ticket } from 'lucide-react';
import { AuthAlert, AuthFormSkeleton, AuthScreenLayout } from '@/components/auth/AuthScreenLayout';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/contexts/AuthContext';
import { COMPANY_CONTACT } from '@/lib/constants';
import { getRoleRedirectPath } from '@/lib/auth';

const STATE_DETAILS: Record<
  string,
  { title: string; message: string; tone: 'pending' | 'restricted'; icon: React.ElementType }
> = {
  email_verification_required: {
    title: 'Verify your email to continue',
    message: 'Your account is created, but you must verify your email address before institutional workspaces can be unlocked.',
    tone: 'pending',
    icon: MailCheck,
  },
  invitation_required: {
    title: 'Institutional invitation required',
    message: 'Your account is ready, but no active institutional role has been provisioned yet. Accept your invite code to continue.',
    tone: 'pending',
    icon: Ticket,
  },
  institutional_approval_pending: {
    title: 'Your account is ready, but institutional access is pending.',
    message: 'An institution administrator must approve your academic enrolment or membership before your workspace activates.',
    tone: 'pending',
    icon: Clock,
  },
  membership_suspended: {
    title: 'Institutional membership suspended',
    message: 'Your membership for this institution is currently suspended. Contact your institution administrator for assistance.',
    tone: 'restricted',
    icon: ShieldAlert,
  },
  institution_suspended: {
    title: 'Institution access temporarily suspended',
    message: 'Your institution is currently inactive or suspended. Contact your institutional coordinator or SmartFace support.',
    tone: 'restricted',
    icon: AlertTriangle,
  },
  membership_revoked: {
    title: 'Institutional access revoked',
    message: 'Your institutional workspace membership has been revoked and is no longer active.',
    tone: 'restricted',
    icon: ShieldAlert,
  },
  account_restricted: {
    title: 'Account access restricted',
    message: 'This account is currently restricted or archived. Contact your administrator for review.',
    tone: 'restricted',
    icon: ShieldAlert,
  },
};

function PendingAccessContent() {
  const router = useRouter();
  const { user, accountState, refreshWorkspaces, logout } = useAuth();
  const [checking, setChecking] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const key = accountState || 'institutional_approval_pending';
  const details = STATE_DETAILS[key] || {
    title: 'Your account is ready, but institutional access is pending.',
    message: 'No active institutional workspace is assigned to your account yet.',
    tone: 'pending' as const,
    icon: Clock,
  };
  const Icon = details.icon;

  const handleRefresh = async () => {
    if (checking) return;
    setChecking(true);
    setStatusMsg('');
    try {
      const list = await refreshWorkspaces();
      if (list.length === 1) {
        router.replace(list[0].portal_path || getRoleRedirectPath(list[0].role));
        return;
      }
      if (list.length > 1) {
        router.replace('/auth/select-workspace');
        return;
      }
      setStatusMsg('Still awaiting an active institutional workspace.');
    } catch {
      setStatusMsg('Unable to check status right now. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <AuthScreenLayout
      title={details.title}
      subtitle="SmartFace separates your identity from institutional authorisation."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[11px] text-faint truncate">{user?.email || 'Signed-in identity'}</span>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 font-semibold text-red-400 hover:text-red-300 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div
          className={`flex items-start gap-3 rounded-[8px] border p-3.5 text-xs leading-relaxed ${
            details.tone === 'restricted'
              ? 'border-red-500/30 bg-red-500/10 text-red-200'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-100'
          }`}
        >
          <Icon className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p>{details.message}</p>
            <p className="mt-1.5 font-mono text-[10.5px] opacity-80">
              Account state: {key.replace(/_/g, ' ')}
            </p>
          </div>
        </div>

        <AuthAlert variant="notice" message={statusMsg} />

        <div className="space-y-2">
          <Button type="button" onClick={handleRefresh} loading={checking} className="w-full min-h-[42px]">
            <RefreshCw className="h-4 w-4" /> Refresh Access Status
          </Button>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {!user?.email_verified && (
              <Link href={`/auth/verify${user?.email ? `?email=${encodeURIComponent(user.email)}&mode=email` : '?mode=email'}`}>
                <Button type="button" variant="secondary" className="w-full text-xs min-h-[38px]">
                  <MailCheck className="h-3.5 w-3.5" /> Verify Email
                </Button>
              </Link>
            )}
            <Link href="/auth/accept-invitation">
              <Button type="button" variant="secondary" className="w-full text-xs min-h-[38px]">
                <Ticket className="h-3.5 w-3.5" /> Accept Invitation
              </Button>
            </Link>
            <a href={`mailto:${COMPANY_CONTACT.email}?subject=SmartFace%20Institutional%20Access`}>
              <Button type="button" variant="ghost" className="w-full text-xs min-h-[38px]">
                <LifeBuoy className="h-3.5 w-3.5" /> Contact Support
              </Button>
            </a>
          </div>
        </div>
      </div>
    </AuthScreenLayout>
  );
}

export default function PendingAccessPage() {
  return (
    <Suspense
      fallback={
        <AuthScreenLayout
          title="Account access status"
          subtitle="Checking your institutional memberships..."
        >
          <AuthFormSkeleton rows={2} />
        </AuthScreenLayout>
      }
    >
      <PendingAccessContent />
    </Suspense>
  );
}
