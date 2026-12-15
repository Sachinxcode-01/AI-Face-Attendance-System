'use client';

import React, { useEffect, useRef } from 'react';

interface CrestNode {
  ribbonIdx: number;
  u: number;
  speed: number;
  radius: number;
  phase: number;
  isCyan: boolean;
}

/**
 * Kinetic Aurora & Harmonic Biometric Wave-Mesh background for auth screens.
 * Layers drifting gradient ribbons and a DPR-scaled harmonic wave canvas
 * with subtle pointer parallax while respecting prefers-reduced-motion.
 */
export function AuthAnimatedBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reducedMotion = motionQuery.matches;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let time = 0;
    let lastTs = 0;

    // Normalized pointer offset [-1, 1] with smooth damping
    let pointerX = 0;
    let pointerY = 0;
    let targetX = 0;
    let targetY = 0;

    const nodes: CrestNode[] = Array.from({ length: 14 }, (_, i) => ({
      ribbonIdx: i % 5,
      u: (i * 0.173) % 1,
      speed: 0.012 + (i % 4) * 0.004,
      radius: 1.4 + (i % 3) * 0.55,
      phase: i * 1.1,
      isCyan: i % 2 === 0,
    }));

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const evalWaveY = (
      xNorm: number,
      ribbonIdx: number,
      ribbonCount: number,
      t: number,
      parallaxX: number,
      parallaxY: number
    ) => {
      const depth = ribbonIdx / Math.max(ribbonCount - 1, 1);
      const baseLine = height * (0.44 + (depth - 0.5) * 0.24) + parallaxY * (14 + depth * 18);
      const ampPrimary = Math.min(height * 0.085, 68) * (0.65 + depth * 0.55);
      const freqPrimary = 2.1 + ribbonIdx * 0.22;
      const phase = t * (0.42 + ribbonIdx * 0.06) + ribbonIdx * 0.72 + parallaxX * 0.45;

      const primary = Math.sin(xNorm * Math.PI * freqPrimary + phase) * ampPrimary;
      const harmonic =
        Math.cos(xNorm * Math.PI * (freqPrimary * 1.65) - t * 0.31 + ribbonIdx) *
        (ampPrimary * 0.36);
      // Subtle envelope so waves breathe near center and taper toward edges
      const envelope = 0.55 + 0.45 * Math.sin(xNorm * Math.PI);

      return baseLine + (primary + harmonic) * envelope;
    };

    const drawFrame = (ts: number) => {
      if (!lastTs) lastTs = ts;
      const dt = Math.min((ts - lastTs) / 1000, 0.05);
      lastTs = ts;

      if (!reducedMotion) {
        time += dt;
        pointerX += (targetX - pointerX) * 0.05;
        pointerY += (targetY - pointerY) * 0.05;
      }

      ctx.clearRect(0, 0, width, height);

      const isCompact = width < 640;
      const ribbonCount = isCompact ? 5 : 8;
      const step = isCompact ? 18 : 14;
      const cols = Math.ceil(width / step) + 1;

      for (let r = 0; r < ribbonCount; r++) {
        const depth = r / Math.max(ribbonCount - 1, 1);
        const strokeAlpha = 0.075 + (1 - Math.abs(depth - 0.45)) * 0.13;

        const grad = ctx.createLinearGradient(0, 0, width, 0);
        if (r % 2 === 0) {
          grad.addColorStop(0, 'rgba(143, 139, 255, 0)');
          grad.addColorStop(0.28, `rgba(143, 139, 255, ${strokeAlpha})`);
          grad.addColorStop(0.62, `rgba(111, 216, 255, ${strokeAlpha * 1.1})`);
          grad.addColorStop(1, 'rgba(111, 216, 255, 0)');
        } else {
          grad.addColorStop(0, 'rgba(111, 216, 255, 0)');
          grad.addColorStop(0.35, `rgba(111, 216, 255, ${strokeAlpha * 0.85})`);
          grad.addColorStop(0.7, `rgba(143, 139, 255, ${strokeAlpha})`);
          grad.addColorStop(1, 'rgba(143, 139, 255, 0)');
        }

        ctx.beginPath();
        for (let c = 0; c <= cols; c++) {
          const x = Math.min(c * step, width);
          const xNorm = width > 0 ? x / width : 0;
          const y = evalWaveY(xNorm, r, ribbonCount, time, pointerX, pointerY);
          if (c === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }

        ctx.strokeStyle = grad;
        ctx.lineWidth = r === 2 || r === 4 ? 1.35 : 0.9;
        ctx.stroke();

        // Soft translucent fill under one anchor ribbon for layered depth
        if (r === 2) {
          ctx.lineTo(width, height);
          ctx.lineTo(0, height);
          ctx.closePath();
          const fillGrad = ctx.createLinearGradient(0, height * 0.35, 0, height);
          fillGrad.addColorStop(0, 'rgba(143, 139, 255, 0.045)');
          fillGrad.addColorStop(0.55, 'rgba(111, 216, 255, 0.015)');
          fillGrad.addColorStop(1, 'rgba(5, 5, 7, 0)');
          ctx.fillStyle = fillGrad;
          ctx.fill();
        }
      }

      // Luminous biometric nodes travelling along the harmonic crests
      for (const node of nodes) {
        if (node.ribbonIdx >= ribbonCount) continue;
        const u = reducedMotion ? node.u : (node.u + time * node.speed) % 1;
        const x = u * width;
        const y = evalWaveY(u, node.ribbonIdx, ribbonCount, time, pointerX, pointerY);
        const edgeFade = Math.sin(u * Math.PI);
        const pulse = 0.55 + 0.45 * Math.sin(time * 2.2 + node.phase);
        const alpha = Math.max(0, edgeFade * pulse * 0.72);
        if (alpha <= 0.02) continue;

        const rgb = node.isCyan ? '111, 216, 255' : '143, 139, 255';

        ctx.beginPath();
        ctx.arc(x, y, node.radius * 3.6, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${alpha * 0.18})`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(245, 245, 248, ${alpha})`;
        ctx.fill();
      }

      if (!reducedMotion && !document.hidden) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const startLoop = () => {
      cancelAnimationFrame(rafId);
      lastTs = 0;
      if (reducedMotion) {
        drawFrame(0);
      } else if (!document.hidden) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    const handlePointerMove = (e: MouseEvent) => {
      if (width <= 0 || height <= 0) return;
      targetX = (e.clientX / width - 0.5) * 2;
      targetY = (e.clientY / height - 0.5) * 2;
    };

    const handlePointerLeave = () => {
      targetX = 0;
      targetY = 0;
    };

    const handleVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(rafId);
      } else {
        startLoop();
      }
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      startLoop();
    };

    const handleResize = () => {
      resize();
      if (reducedMotion) drawFrame(0);
    };

    resize();
    startLoop();

    window.addEventListener('resize', handleResize);
    window.addEventListener('mousemove', handlePointerMove, { passive: true });
    window.addEventListener('mouseleave', handlePointerLeave, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery.addEventListener('change', handleMotionChange);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handlePointerMove);
      window.removeEventListener('mouseleave', handlePointerLeave);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery.removeEventListener('change', handleMotionChange);
    };
  }, []);

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      {/* Subtle veil so global SpaceBackground softens behind auth screens */}
      <div className="absolute inset-0 bg-[#050507]/55" />

      {/* Counter-drifting kinetic aurora ribbons */}
      <div
        className="absolute -top-[22%] -left-[12%] h-[min(85vw,560px)] w-[min(110vw,860px)] rounded-full opacity-55 blur-[130px] animate-auth-aurora-a"
        style={{
          background:
            'radial-gradient(ellipse at 45% 50%, rgba(143,139,255,0.28) 0%, rgba(111,216,255,0.14) 44%, transparent 72%)',
        }}
      />
      <div
        className="absolute -bottom-[24%] -right-[14%] h-[min(85vw,540px)] w-[min(105vw,820px)] rounded-full opacity-50 blur-[135px] animate-auth-aurora-b"
        style={{
          background:
            'radial-gradient(ellipse at 55% 50%, rgba(111,216,255,0.24) 0%, rgba(143,139,255,0.12) 48%, transparent 74%)',
        }}
      />

      {/* Soft center spotlight framing the frosted auth card */}
      <div
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-[min(90vw,520px)] w-[min(90vw,520px)] rounded-full opacity-35 blur-[110px] animate-glow-breathe"
        style={{
          background:
            'radial-gradient(circle, rgba(143,139,255,0.22) 0%, rgba(111,216,255,0.08) 45%, transparent 70%)',
        }}
      />

      {/* Harmonic wave-mesh canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 block h-full w-full" />

      {/* Edge vignette for crisp foreground contrast */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, transparent 34%, rgba(5,5,7,0.74) 100%)',
        }}
      />
    </div>
  );
}
