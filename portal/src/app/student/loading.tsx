import React from 'react';
import { SkeletonCard, SkeletonChart, SkeletonTable } from '@/components/ui/Skeleton';

export default function StudentSectionLoading() {
  return (
    <div className="theme-vercel lg:pl-[260px]">
      <div className="mx-auto max-w-7xl px-3.5 py-5 sm:px-6 sm:py-6 lg:px-8 space-y-6">
        <div className="h-24 rounded-[8px] border border-white/[0.06] bg-white/[0.02] animate-pulse" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-6">
            <SkeletonChart />
            <SkeletonTable rows={4} />
          </div>
          <SkeletonCard />
        </div>
      </div>
    </div>
  );
}
