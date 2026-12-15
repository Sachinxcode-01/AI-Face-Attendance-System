'use client';

import React, { useId, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, Info, ScanFace } from 'lucide-react';
import { AuthAnimatedBackground } from '@/components/auth/AuthAnimatedBackground';

const EASE_BYTUNE = [0.22, 1, 0.36, 1] as const;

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
  const reduceMotion = useReducedMotion();

  return (
    <div className="theme-vercel relative flex min-h-[100dvh] flex-col bg-transparent text-[#B6B6C2] overflow-x-hidden">
      <AuthAnimatedBackground />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-[#050507]/75 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8 sm:py-3.5">
          <Link href="/" className="group flex items-center gap-2.5 min-w-0 shrink-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-accent to-accent2 text-[#050507] shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-300 ease-bytune group-hover:scale-105">
              <ScanFace className="h-4 w-4" strokeWidth={2.4} />
            </div>
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span className="font-display text-base font-bold tracking-tight text-white">SmartFace</span>
              <span className="hidden sm:inline text-[9px] font-mono uppercase tracking-[0.2em] text-accent whitespace-nowrap">
                Portal Suite
              </span>
            </div>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-white/[0.08] bg-white/[0.03] px-3 py-1.5 text-xs font-medium text-mid transition-all duration-200 hover:border-white/20 hover:bg-white/[0.07] hover:text-hi active:scale-[0.98] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Gateway</span>
          </Link>
        </div>
      </header>

      {/* Main Auth Container */}
      <main className="relative z-10 flex flex-1 items-center justify-center px-3.5 py-6 sm:px-6 sm:py-10">
        <div className="w-full max-w-[440px]">
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: EASE_BYTUNE }}
            className="mb-5 text-center sm:mb-6"
          >
            <h1 className="font-display text-[26px] leading-tight font-bold tracking-tight text-white sm:text-3xl">
              {title}
            </h1>
            <p className="mt-1.5 text-[13px] leading-relaxed text-mid sm:text-sm">{subtitle}</p>
          </motion.div>

          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.06, ease: EASE_BYTUNE }}
            className="relative overflow-hidden rounded-[8px] card-bytune p-5 shadow-[0_1px_2px_rgba(0,0,0,0.24)] sm:p-6"
          >
            {/* Subtle top accent sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-accent/60 to-accent2/40"
            />
            {children}
            {footer && (
              <div className="mt-5 border-t border-white/[0.06] pt-4 text-center text-xs text-mid">
                {footer}
              </div>
            )}
          </motion.div>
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
  inputMode,
  maxLength,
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
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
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
          inputMode={inputMode}
          maxLength={maxLength}
          className={`w-full min-h-[40px] rounded-[6px] border border-[var(--hairline)] bg-bg1 px-3 py-2 text-sm sm:text-[13px] text-hi placeholder:text-faint shadow-[0_1px_2px_rgba(0,0,0,0.18)] transition-colors hover:border-white/20 focus:border-accent focus:bg-surface focus:outline-none focus:ring-1 focus:ring-accent/40 disabled:opacity-60 ${isPassword ? 'pr-10' : ''}`}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            disabled={disabled}
            aria-label={showPassword ? `Hide ${label}` : `Show ${label}`}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-[4px] text-mid hover:bg-white/[0.06] hover:text-hi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-90 transition-all cursor-pointer disabled:opacity-50"
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  );
}

const ALERT_STYLES = {
  error: {
    wrap: 'border-red-500/30 bg-red-500/10 text-red-300',
    Icon: AlertCircle,
    role: 'alert' as const,
    live: 'assertive' as const,
  },
  notice: {
    wrap: 'border-accent/30 bg-accent/10 text-hi',
    Icon: Info,
    role: 'status' as const,
    live: 'polite' as const,
  },
  success: {
    wrap: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
    Icon: CheckCircle2,
    role: 'status' as const,
    live: 'polite' as const,
  },
};

export function AuthAlert({
  variant,
  message,
  className = '',
}: {
  variant: keyof typeof ALERT_STYLES;
  message?: string;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const { wrap, Icon, role, live } = ALERT_STYLES[variant];

  return (
    <AnimatePresence mode="wait">
      {message ? (
        <motion.div
          key={`${variant}-${message}`}
          role={role}
          aria-live={live}
          initial={reduceMotion ? false : { opacity: 0, y: -6, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
          transition={{ duration: 0.22, ease: EASE_BYTUNE }}
          className={`flex items-start gap-2 rounded-[6px] border px-3 py-2.5 text-xs font-mono leading-relaxed ${wrap} ${className}`}
        >
          <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{message}</span>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export function AuthFormSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-4 py-2 animate-pulse" aria-busy="true" aria-label="Loading authentication form">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="space-y-2">
          <div className="h-3 w-20 rounded-[4px] bg-white/[0.08]" />
          <div className="h-10 w-full rounded-[6px] bg-white/[0.05] border border-white/[0.06]" />
        </div>
      ))}
      <div className="h-10 w-full rounded-[6px] bg-accent/20" />
    </div>
  );
}
