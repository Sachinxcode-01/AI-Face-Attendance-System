'use client';

import React from 'react';
import { cn } from '@/lib/utils';

type Tone = 'success' | 'danger' | 'warning' | 'info' | 'neutral' | 'purple';

const tones: Record<Tone, string> = {
  success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
  danger: 'bg-red-500/10 text-red-400 border-red-500/25',
  warning: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
  info: 'bg-[#6FD8FF]/15 text-[#6FD8FF] border-[#6FD8FF]/25',
  neutral: 'bg-white/[0.04] text-mid border-white/[0.08]',
  purple: 'bg-accent/15 text-accent border-accent/25',
};

export function Badge({ tone = 'neutral', children, pulse = false, className = '' }: { tone?: Tone; children: React.ReactNode; pulse?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap',
        tones[tone],
        className
      )}
    >
      {pulse && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function statusTone(status: string): Tone {
  switch (String(status || '').trim().toLowerCase()) {
    case 'present':
    case 'approved':
    case 'approved leave':
    case 'verified_face':
    case 'verified_qr':
    case 'live':
    case 'operational':
    case 'enrolled':
    case 'active':
    case 'on_campus':
    case 'published':
    case 'excused':
      return 'success';
    case 'absent':
    case 'rejected':
    case 'critical':
    case 'down':
    case 'failed':
    case 'suspended':
    case 'revoked':
      return 'danger';
    case 'late':
    case 'pending':
    case 'pending_verification':
    case 'pending_approval':
    case 'invited':
    case 'warning':
    case 'degraded':
    case 'investigating':
    case 'in_transit':
    case 'clarification':
    case 'under review':
    case 'under_review':
    case 'medical leave':
    case 'high':
      return 'warning';
    case 'scheduled':
    case 'info':
    case 'resolved':
    case 'in_progress':
    case 'normal':
    case 'open':
      return 'info';
    case 'draft':
    case 'closed':
    case 'archived':
    case 'inactive':
      return 'neutral';
    default:
      return 'neutral';
  }
}
