'use client';

import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion, type Transition, type Variants } from 'framer-motion';

/**
 * Unified SmartFace Motion System
 * Durations aligned to enterprise SaaS targets (120-350ms UI, 400-700ms charts)
 * and GPU-friendly opacity/transform properties only.
 */
export const MOTION_DURATION = {
  button: 0.15,
  card: 0.18,
  dropdown: 0.18,
  dialog: 0.24,
  sidebar: 0.25,
  page: 0.26,
  chart: 0.55,
} as const;

export const MOTION_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const MOTION_TRANSITION: Record<keyof typeof MOTION_DURATION, Transition> = {
  button: { duration: MOTION_DURATION.button, ease: MOTION_EASE },
  card: { duration: MOTION_DURATION.card, ease: MOTION_EASE },
  dropdown: { duration: MOTION_DURATION.dropdown, ease: MOTION_EASE },
  dialog: { duration: MOTION_DURATION.dialog, ease: MOTION_EASE },
  sidebar: { duration: MOTION_DURATION.sidebar, ease: MOTION_EASE },
  page: { duration: MOTION_DURATION.page, ease: MOTION_EASE },
  chart: { duration: MOTION_DURATION.chart, ease: MOTION_EASE },
};

export const STAGGER_CONTAINER: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.035,
      delayChildren: 0.02,
    },
  },
};

export const STAGGER_ITEM: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: MOTION_TRANSITION.page,
  },
};

export function useSafeReducedMotion(): boolean {
  const sysReduced = useReducedMotion();
  const [userPref, setUserPref] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const readPref = () => {
      try {
        setUserPref(localStorage.getItem('sf_reduced_motion') === 'true');
      } catch {
        setUserPref(false);
      }
    };
    readPref();
    window.addEventListener('sf:preferences-updated', readPref);
    return () => window.removeEventListener('sf:preferences-updated', readPref);
  }, []);

  return Boolean(sysReduced || userPref);
}

export function MotionPage({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useSafeReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={MOTION_TRANSITION.page}
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionStagger({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useSafeReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div
      variants={STAGGER_CONTAINER}
      initial="hidden"
      animate="visible"
      className={className}
    >
      {children}
    </motion.div>
  );
}

export function MotionItem({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const reduced = useSafeReducedMotion();
  if (reduced) {
    return <div className={className}>{children}</div>;
  }
  return (
    <motion.div variants={STAGGER_ITEM} className={className}>
      {children}
    </motion.div>
  );
}

export function AnimatedNumber({
  value,
  suffix = '',
  decimals = 0,
}: {
  value: number;
  suffix?: string;
  decimals?: number;
}) {
  const reduced = useSafeReducedMotion();
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (reduced) {
      setDisplay(value);
      return;
    }
    const start = display;
    const diff = value - start;
    if (Math.abs(diff) < 0.01) {
      setDisplay(value);
      return;
    }
    const duration = 380;
    const startTime = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(start + diff * eased);
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced]);

  return (
    <>
      {decimals > 0 ? display.toFixed(decimals) : Math.round(display)}
      {suffix}
    </>
  );
}
