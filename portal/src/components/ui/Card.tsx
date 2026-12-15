'use client';

import React from 'react';
import { cn } from '@/lib/utils';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
  children: React.ReactNode;
}

export function Card({ elevated = false, className = '', children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        'rounded-[8px] border border-[rgba(255,255,255,0.08)] p-4 sm:p-5 transition-colors shadow-[0_1px_2px_rgba(0,0,0,0.18)]',
        elevated ? 'card-bytune' : 'card-surface',
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  icon,
  title,
  subtitle,
  right,
}: {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {icon && <div className="shrink-0 text-indigo-400">{icon}</div>}
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-base font-bold text-white break-words">{title}</h3>
          {subtitle && <p className="mt-0.5 text-[11px] text-gray-500 break-words">{subtitle}</p>}
        </div>
      </div>
      {right && <div className="flex shrink-0 flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}
