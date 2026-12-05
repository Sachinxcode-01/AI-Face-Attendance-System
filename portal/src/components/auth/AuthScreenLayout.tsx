'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff, ScanFace } from 'lucide-react';
import gsap from 'gsap';

export function AuthScreenLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const ctx = gsap.context(() => {
      gsap.from('.auth-hero-item', { y: 16, opacity: 0, duration: 0.55, stagger: 0.1, ease: 'power3.out' });
      gsap.from('.auth-card', { y: 22, opacity: 0, duration: 0.65, delay: 0.15, ease: 'power3.out' });
    }, ref);
    return () => ctx.revert();
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[#050507] text-[#B6B6C2] overflow-x-hidden">
      {/* Ambient Accent Orb */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-[20%] left-[15%] h-[500px] w-[500px] rounded-full card-glow-bg opacity-60 blur-[140px]" />
      </div>

      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between gap-3 border-b border-white/5 px-4 py-3.5 sm:px-10">
        <Link href="/" className="flex items-center gap-2.5 min-w-0 shrink-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-[#050507] shadow-lg shadow-accent/25">
            <ScanFace className="h-4 w-4" strokeWidth={2.4} />
          </div>
          <div className="flex items-baseline gap-1.5 min-w-0">
            <span className="font-display text-base font-bold text-white">SmartFace</span>
            <span className="hidden xs:inline sm:inline text-[9px] font-mono uppercase tracking-[0.2em] text-accent whitespace-nowrap">
              Portal Suite
            </span>
          </div>
        </Link>
        <Link
          href="/"
          className="text-xs font-medium text-mid hover:text-white transition-colors whitespace-nowrap shrink-0"
        >
          ← Back to Gateway
        </Link>
      </header>

      <main ref={ref} className="relative z-10 flex flex-1 items-center justify-center px-3 py-6 sm:px-4 sm:py-8">
        <div className="w-full max-w-md">
          <div className="auth-hero-item mb-5 text-center">
            <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h1>
            <p className="mt-1.5 text-sm text-mid">{subtitle}</p>
          </div>

          <div className="auth-card rounded-[22px] card-bytune p-5 shadow-2xl sm:p-8">
            {children}
            {footer && <div className="mt-5 border-t border-white/5 pt-4 text-center text-xs text-mid">{footer}</div>}
          </div>
        </div>
      </main>
    </div>
  );
}

export function AuthInput({
  label,
  labelRight,
  type = 'text',
  value,
  onChange,
  placeholder,
  required = true,
  disabled = false,
  autoComplete,
}: {
  label: string;
  labelRight?: React.ReactNode;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  autoComplete?: string;
}) {
  const inputId = useId();
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword ? (showPassword ? 'text' : 'password') : type;

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="block font-mono text-[11px] uppercase tracking-wider text-mid">
          {label}
        </label>
        {labelRight}
      </div>
      <div className="relative">
        <input
          id={inputId}
          type={inputType}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoComplete={autoComplete}
          className={`w-full min-h-[42px] rounded-xl border border-[var(--hairline)] bg-surface px-3.5 py-2.5 text-xs text-hi placeholder:text-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 disabled:opacity-60 ${isPassword ? 'pr-10' : ''}`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            disabled={disabled}
            aria-label={showPassword ? `Hide ${label}` : `Show ${label}`}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-mid hover:text-hi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent transition-colors cursor-pointer disabled:opacity-50"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  );
}
