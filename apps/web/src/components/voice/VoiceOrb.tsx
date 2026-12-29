"use client";

import React, { useEffect, useRef } from "react";

import type { VoiceState } from "@/lib/types";

interface VoiceOrbProps {
  state: VoiceState;
  /** Real microphone RMS volume (0..1) from Web Audio AnalyserNode during RECORDING */
  volume: number;
  /** Optional real frequency bins (0..1) from AnalyserNode during RECORDING */
  frequencyBins?: number[];
}

interface Particle {
  angle: number;
  radiusOffset: number;
  speed: number;
  size: number;
  phase: number;
}

const PARTICLE_COUNT = 44;

function createParticles(): Particle[] {
  const list: Particle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    list.push({
      angle: (i / PARTICLE_COUNT) * Math.PI * 2,
      radiusOffset: ((i * 17) % 100) / 100,
      speed: 0.004 + ((i % 7) * 0.0012),
      size: 1.8 + (i % 3) * 0.9,
      phase: (i * 0.7) % (Math.PI * 2),
    });
  }
  return list;
}

const STATE_PALETTE: Record<VoiceState, { core: string; glow: string; label: string }> = {
  IDLE: { core: "rgba(129, 140, 248, 0.85)", glow: "rgba(99, 102, 241, 0.22)", label: "Ready" },
  REQUESTING_PERMISSION: { core: "rgba(251, 191, 36, 0.9)", glow: "rgba(245, 158, 11, 0.24)", label: "Requesting Mic" },
  RECORDING: { core: "rgba(52, 211, 153, 0.95)", glow: "rgba(16, 185, 129, 0.32)", label: "Listening" },
  TRANSCRIBING: { core: "rgba(56, 189, 248, 0.95)", glow: "rgba(14, 165, 233, 0.28)", label: "Transcribing" },
  PROCESSING: { core: "rgba(167, 139, 250, 0.95)", glow: "rgba(139, 92, 246, 0.30)", label: "Thinking" },
  AWAITING_CONFIRMATION: { core: "rgba(251, 191, 36, 0.9)", glow: "rgba(245, 158, 11, 0.22)", label: "Review" },
  SPEAKING: { core: "rgba(99, 102, 241, 0.95)", glow: "rgba(79, 70, 229, 0.32)", label: "Speaking" },
  ERROR: { core: "rgba(251, 113, 133, 0.95)", glow: "rgba(244, 63, 94, 0.28)", label: "Error" },
};

export function VoiceOrb({ state, volume, frequencyBins = [] }: VoiceOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>(createParticles());
  const stateRef = useRef(state);
  const volumeRef = useRef(volume);
  const binsRef = useRef(frequencyBins);

  stateRef.current = state;
  volumeRef.current = volume;
  binsRef.current = frequencyBins;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let rafId = 0;
    let tick = 0;

    const draw = () => {
      const currentState = stateRef.current;
      const currentVol = Math.max(0, Math.min(1, volumeRef.current));
      const bins = binsRef.current;
      const palette = STATE_PALETTE[currentState];

      const width = canvas.width;
      const height = canvas.height;
      const cx = width / 2;
      const cy = height / 2;

      ctx.clearRect(0, 0, width, height);

      // Ambient radial glow scaled by real audio volume during RECORDING
      const glowRadius =
        currentState === "RECORDING"
          ? 56 + currentVol * 38
          : currentState === "SPEAKING"
          ? 58 + Math.sin(tick * 0.08) * 6
          : 54;

      const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, glowRadius);
      grad.addColorStop(0, palette.glow);
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
      ctx.fill();

      // Circular real frequency visualizer ring when RECORDING and real bins exist
      if (currentState === "RECORDING" && bins.length > 0) {
        const barCount = Math.min(bins.length, 32);
        const baseRing = 36 + currentVol * 10;
        ctx.strokeStyle = palette.core;
        ctx.lineWidth = 2;
        for (let i = 0; i < barCount; i++) {
          const binVal = Math.max(0, Math.min(1, bins[i] || 0));
          const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
          const inner = baseRing;
          const outer = baseRing + binVal * 26;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
          ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
          ctx.stroke();
        }
      }

      // Particle field
      const particles = particlesRef.current;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (!prefersReducedMotion) {
          const speedMultiplier =
            currentState === "PROCESSING"
              ? 2.4
              : currentState === "TRANSCRIBING"
              ? 1.8
              : currentState === "RECORDING"
              ? 1.2 + currentVol * 2.5
              : 0.7;
          p.angle += p.speed * speedMultiplier;
        }

        let radius = 38 + p.radiusOffset * 20;
        if (currentState === "RECORDING") {
          const binFactor = bins.length > 0 ? bins[i % bins.length] || 0 : currentVol;
          radius = 34 + p.radiusOffset * 12 + (currentVol * 24 + binFactor * 14);
        } else if (currentState === "TRANSCRIBING") {
          radius = 24 + p.radiusOffset * 14 - (prefersReducedMotion ? 0 : Math.sin(tick * 0.06 + p.phase) * 4);
        } else if (currentState === "PROCESSING") {
          radius = 30 + (prefersReducedMotion ? 0 : Math.cos(tick * 0.07 + p.phase) * 8);
        } else if (currentState === "SPEAKING") {
          radius = 36 + p.radiusOffset * 14 + (prefersReducedMotion ? 0 : Math.sin(tick * 0.1 + p.phase) * 7);
        } else if (currentState === "ERROR") {
          radius = 40;
        } else if (!prefersReducedMotion) {
          radius += Math.sin(tick * 0.025 + p.phase) * 3;
        }

        const x = cx + Math.cos(p.angle) * radius;
        const y = cy + Math.sin(p.angle) * radius;

        ctx.fillStyle = palette.core;
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      tick += 1;
      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [state]);

  const palette = STATE_PALETTE[state];

  return (
    <div className="relative flex flex-col items-center justify-center">
      <canvas
        ref={canvasRef}
        width={180}
        height={180}
        aria-label={`Voice assistant visualization: ${palette.label}`}
        className="h-[180px] w-[180px]"
      />
      <span
        data-testid="voice-state-badge"
        className="mt-1 rounded-full border border-zinc-800 bg-canvas px-3 py-0.5 text-[11px] font-medium text-zinc-300"
      >
        {palette.label}
        {state === "RECORDING" ? ` · ${Math.round(volume * 100)}% mic` : ""}
      </span>
    </div>
  );
}
