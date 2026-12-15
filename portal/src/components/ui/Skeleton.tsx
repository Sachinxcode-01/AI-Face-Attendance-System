'use client';

import React from 'react';

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-[6px] bg-white/[0.06] ${className}`} />;
}

export function SkeletonCard() {
  return (
      <div className="rounded-[8px] border border-white/[0.08] bg-[#101016] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.18)]">
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="mt-4 h-8 w-1/2" />
        <Skeleton className="mt-3 h-3 w-2/3" />
      </div>
      );
}

export function SkeletonTable({ rows = 5 }: { rows?: number }) {
  return (
    <div className="rounded-[8px] border border-white/[0.08] bg-[#101016] p-5 space-y-3 shadow-[0_1px_2px_rgba(0,0,0,0.18)]">
      <Skeleton className="h-5 w-48" />
      <Skeleton className="h-9 w-full" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-11 w-full" />
      ))}
    </div>
  );
}

export function SkeletonChart() {
  return (
    <div className="rounded-[8px] border border-white/[0.08] bg-[#101016] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.18)]">
      <Skeleton className="h-4 w-40" />
      <div className="mt-6 flex h-40 items-end gap-3">
        {[45, 75, 60, 88, 70, 92, 65].map((h, i) => (
          <div key={i} className="flex-1 animate-pulse rounded-t-[4px] bg-white/[0.06]" style={{ height: `${h}%` }} />
        ))}
      </div>
    </div>
  );
}
