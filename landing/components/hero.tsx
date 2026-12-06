"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import gsap from "gsap";
import { ArrowDown, ArrowRight, Activity, Sparkles, Shield } from "lucide-react";
import { PRODUCT_SPECS } from "@/lib/content";
import { VerificationCard } from "./verification-card";

const METRICS = [
  { value: "512-D", label: "ArcFace embeddings", sub: "InsightFace buffalo_l (ResNet-50)" },
  { value: "0.60", label: "Cosine threshold", sub: "Configurable 0.60–0.85 policy" },
  { value: "20s", label: "QR token window", sub: "HMAC-SHA256 (+5s skew)" },
  { value: "5 Roles", label: "Unified portal", sub: "Web, Flutter mobile & edge" },
];

const container: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.09, delayChildren: 0.08 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 22, filter: "blur(6px)" },
  show: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] },
  },
};

/** Simulated demo activity ticker (illustrative preview, not live campus telemetry). */
function LiveCount() {
  const [count, setCount] = useState(142);

  useEffect(() => {
    const id = window.setInterval(() => {
    setCount((value) => (value >= 198 ? 142 : value + 1));
  }, 3200);
  return () => window.clearInterval(id);
}, []);

return (
  <motion.div
    initial={{ opacity: 0, scale: 0.94 }}
    animate={{ opacity: 1, scale: 1 }}
    transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
    className="inline-flex max-w-full items-center gap-2 sm:gap-2.5 rounded-full border border-[var(--hairline)] bg-[rgba(16,16,22,0.8)] backdrop-blur-md px-3 sm:px-3.5 py-1.5 shadow-[0_1px_0_0_rgba(255,255,255,0.06)_inset,0_8px_20px_rgba(0,0,0,0.4)]"
  >
    <span className="flex h-3.5 shrink-0 items-end gap-[2.5px]" aria-hidden>
      {[0, 1, 2, 3].map((bar) => (
        <span
          key={bar}
          className="w-[2.5px] origin-bottom rounded-full bg-spotify"
          style={{
            height: "100%",
            animation: `LiveCount_eq 1.05s var(--ease-in-out) ${bar * 0.14}s infinite`,
          }}
        />
      ))}
    </span>
    <span className="font-mono text-[10.5px] sm:text-[11px] tabular-nums tracking-wide text-mid truncate">
      <span className="text-hi font-medium">{count.toLocaleString("en-US")}</span> simulated demo scans
    </span>
    <span className="hidden h-3 w-px bg-white/15 sm:block" aria-hidden />
    <span className="hidden items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#9fe0b6] sm:flex">
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-spotify opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-spotify" />
      </span>
      {PRODUCT_SPECS.version} Preview
    </span>
  </motion.div>
);
}

interface HeroProps {
  onOpenDemo?: () => void;
  onOpenPilot?: () => void;
}

  export function Hero({ onOpenDemo, onOpenPilot }: HeroProps) {
    const reduceMotion = useReducedMotion();
    const headlineRef = useRef<HTMLHeadingElement>(null);

      useEffect(() => {
        const lines = headlineRef.current?.querySelectorAll<HTMLElement>("[data-hero-line]");
        if (!lines?.length) return;

        if (reduceMotion) {
          lines.forEach((line) => {
            line.style.transform = "none";
          });
          return;
        }

        const ctx = gsap.context(() => {
          gsap.to(lines, {
            y: 0,
            duration: 1.15,
            ease: "expo.out",
            stagger: 0.12,
            delay: 0.12,
          });
        }, headlineRef);

      return () => ctx.revert();
    }, [reduceMotion]);

        return (
        <section id="top" className="relative overflow-hidden pb-16 pt-24 sm:pt-32 lg:pt-36 lg:pb-28">
          {/* Ambient background glows */}
          <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
            <div className="absolute inset-0 bg-grid opacity-[0.2]" />
            <div
              className="absolute -top-[120px] left-1/2 -translate-x-1/2 h-[540px] w-[900px] rounded-full opacity-35 blur-[130px] pointer-events-none animate-glow-breathe"
              style={{
                background:
                  "radial-gradient(circle, rgba(143,139,255,0.35) 0%, rgba(111,216,255,0.18) 50%, transparent 75%)",
              }}
            />
            <div
              className="absolute top-[20%] right-[10%] h-[320px] w-[320px] rounded-full opacity-20 blur-[100px] pointer-events-none"
              style={{
                background: "radial-gradient(circle, rgba(30,215,96,0.2) 0%, transparent 70%)",
              }}
            />
          </div>

              <div className="relative mx-auto grid w-full max-w-[var(--wide)] items-start gap-10 px-4 sm:px-6 lg:grid-cols-[1.08fr_0.92fr] lg:gap-14 lg:px-8">
                <motion.div variants={container} initial={reduceMotion ? "show" : "hidden"} animate="show" className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                    <LiveCount />
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-3 py-1 font-mono text-[10px] sm:text-[10.5px] uppercase tracking-wider text-emerald-300">
                      <Shield className="h-3 w-3 shrink-0 text-emerald-400" />
                      <span className="truncate">MIT Open Source · Privacy-First Design</span>
                    </span>
                  </div>

                      {/* Hero Heading with kinetic reveal */}
                      <h1
                        ref={headlineRef}
                        className="mt-5 sm:mt-6 font-display text-[2.2rem] font-medium leading-[1.06] tracking-[-0.03em] text-hi sm:text-[3.75rem] sm:leading-[1.02] lg:text-[4.75rem] xl:text-[84px] xl:leading-[86px] xl:tracking-[-3px]"
                      >
                        <span className="block overflow-hidden pb-[0.1em] -mb-[0.1em]">
                          <span
                            data-hero-line
                            style={{ transform: "translateY(112%)" }}
                            className="block will-change-transform text-hi"
                          >
                            Verifiable Attendance.
                          </span>
                          </span>
                          <span className="block overflow-hidden pb-[0.1em] -mb-[0.1em]">
                            <span
                              data-hero-line
                              style={{ transform: "translateY(112%)" }}
                              className="block will-change-transform text-shimmer-accent font-medium"
                            >
                              Built for Campuses.
                            </span>
                        </span>
                      </h1>

                      <motion.p
                        variants={item}
                        className="mt-6 max-w-[580px] text-pretty text-[15px] sm:text-[16px] leading-[25.6px] text-mid"
                      >
                        SmartFace combines InsightFace ArcFace (512-D) face verification, 20-second rotating HMAC-SHA256 QR tokens, optional classroom geofencing, and offline mobile queuing across web, Flutter mobile, and campus kiosk nodes—without persisting raw frames during live verification.
                      </motion.p>

                        {/* Primary & Secondary Action CTAs */}
                        <motion.div variants={item} className="mt-7 sm:mt-8 flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 sm:gap-3.5">
                          {onOpenDemo ? (
                            <motion.button
                              whileHover={{ scale: 1.03 }}
                              whileTap={{ scale: 0.98 }}
                              type="button"
                              onClick={onOpenDemo}
                              className="btn-pill-accent w-full sm:w-auto h-[46px] sm:h-[48px] px-6 text-[14px] font-semibold flex items-center justify-center gap-2 shadow-[0_0_28px_rgba(143,139,255,0.4)]"
                            >
                              <Sparkles className="h-4 w-4" />
                              Book Campus Demo
                            </motion.button>
                          ) : null}

                          {onOpenPilot ? (
                            <motion.button
                              whileHover={{ scale: 1.03 }}
                              whileTap={{ scale: 0.98 }}
                              type="button"
                              onClick={onOpenPilot}
                              className="btn-pill-glass w-full sm:w-auto h-[46px] sm:h-[48px] px-6 text-[14px] font-medium flex items-center justify-center gap-2 border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-hi"
                            >
                              <Activity className="h-4 w-4 text-spotify" />
                              Start Pilot Program
                            </motion.button>
                          ) : null}

                        <motion.a
                          whileHover={{ scale: 1.03 }}
                          whileTap={{ scale: 0.98 }}
                          href="#product-tour"
                          className="btn-pill-outline w-full sm:w-auto h-[46px] sm:h-[48px] px-5 text-[13.5px] font-medium flex items-center justify-center gap-1.5"
                        >
                          Interactive Tour
                          <ArrowRight className="h-3.5 w-3.5" />
                        </motion.a>
                      </motion.div>

                      {/* Reassurance Micro-Copy */}
                      <motion.div variants={item} className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] font-mono text-faint">
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-spotify" />
                          USB webcams &amp; RTSP IP cameras
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                          Non-biometric QR &amp; manual fallback
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="h-1.5 w-1.5 rounded-full bg-accent2" />
                          30-day controlled pilot
                        </span>
                      </motion.div>

                        {/* Metrics with subtle hover lift */}
          <motion.dl
                        variants={item}
                        className="mt-10 sm:mt-12 grid grid-cols-2 gap-x-5 gap-y-5 sm:flex sm:flex-wrap sm:items-center sm:gap-x-10 sm:gap-y-4 border-t border-[var(--hairline)] pt-6"
                      >
                        {METRICS.map((metric) => (
              <motion.div
                whileHover={{ y: -2 }}
                key={metric.label}
                className="transition-colors min-w-0"
              >
                <dt className="font-mono text-[10px] uppercase tracking-[0.14em] sm:tracking-[0.16em] text-faint">
                  {metric.label}
                </dt>
                <dd className="mt-1 font-display text-xl sm:text-2xl font-semibold tracking-tight text-hi flex items-baseline gap-1.5">
                  <span>{metric.value}</span>
                </dd>
                <dd className="text-[10.5px] sm:text-[11px] font-mono text-mid/80 leading-snug">{metric.sub}</dd>
              </motion.div>
            ))}
                    </motion.dl>

                  {/* Scroll cue with smooth dip animation */}
          <div
                  aria-hidden
                  className="mt-10 flex items-center gap-2 text-faint"
                  style={{ animation: "Hero_cueOut 1s var(--ease-in-out) 6s forwards" }}
                >
                  <span
                    className="grid h-8 w-8 place-items-center rounded-full border border-[var(--hairline)] bg-surface shadow-sm"
                    style={{ animation: "Hero_cueDip 2.2s var(--ease-in-out) infinite" }}
                  >
                    <ArrowDown className="h-3.5 w-3.5 text-mid" />
                  </span>
                  <span className="font-mono text-[10px] uppercase tracking-[0.18em]">Scroll to explore</span>
                </div>
            </motion.div>

  {/* Hero Card Column */ }
  <motion.div
    initial={reduceMotion ? undefined : { opacity: 0, y: 20, scale: 0.98 }}
    animate={{ opacity: 1, y: 0, scale: 1 }}
    transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1], delay: 0.15 }}
    className="relative w-full lg:pt-1"
  >
    <div
      aria-hidden
      className="absolute inset-0 sm:-inset-x-6 sm:-inset-y-6 rounded-[36px] pointer-events-none opacity-85 card-glow-bg"
    />

    <div className="relative">
      <VerificationCard />
    </div>
  </motion.div>
      </div >
    </section >
  );
}
