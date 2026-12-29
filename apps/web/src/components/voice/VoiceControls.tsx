"use client";

import React from "react";
import { Keyboard, Mic, Square, Volume2, VolumeX, X } from "lucide-react";

import type { VoiceState } from "@/lib/types";

interface VoiceControlsProps {
  state: VoiceState;
  durationSeconds: number;
  ttsEnabled: boolean;
  showTextFallback: boolean;
  onToggleRecording: () => void;
  onCancelRecording: () => void;
  onToggleTts: () => void;
  onToggleTextFallback: () => void;
}

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function VoiceControls({
  state,
  durationSeconds,
  ttsEnabled,
  showTextFallback,
  onToggleRecording,
  onCancelRecording,
  onToggleTts,
  onToggleTextFallback,
}: VoiceControlsProps) {
  const isRecording = state === "RECORDING";
  const isBusy =
    state === "REQUESTING_PERMISSION" || state === "TRANSCRIBING" || state === "PROCESSING";

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onToggleRecording}
          disabled={isBusy}
          aria-label={isRecording ? "Stop recording" : "Start recording"}
          className={`flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50 ${
            isRecording
              ? "bg-rose-500 hover:bg-rose-400"
              : "bg-indigo-500 hover:bg-indigo-400"
          }`}
        >
          {isRecording ? <Square className="h-5 w-5 fill-current" /> : <Mic className="h-6 w-6" />}
        </button>

        {isRecording && (
          <button
            type="button"
            onClick={onCancelRecording}
            aria-label="Cancel recording"
            className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-canvas px-3.5 py-2 text-xs font-medium text-zinc-300 hover:border-rose-500/50 hover:text-rose-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <X className="h-3.5 w-3.5" />
            Cancel
          </button>
        )}
      </div>

      <div className="text-xs text-zinc-400">
        {isRecording ? (
          <span className="inline-flex items-center gap-2 font-mono text-emerald-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            Recording {formatDuration(durationSeconds)} — tap stop when finished
          </span>
        ) : state === "REQUESTING_PERMISSION" ? (
          <span>Requesting microphone permission...</span>
        ) : state === "TRANSCRIBING" ? (
          <span>Transcribing audio...</span>
        ) : state === "PROCESSING" ? (
          <span>LifeOS is interpreting your request...</span>
        ) : (
          <span>Tap the microphone to speak (tap-to-talk only)</span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          onClick={onToggleTts}
          aria-pressed={ttsEnabled}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-canvas px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          {ttsEnabled ? <Volume2 className="h-3.5 w-3.5 text-indigo-400" /> : <VolumeX className="h-3.5 w-3.5 text-zinc-500" />}
          Voice output: {ttsEnabled ? "On" : "Off"}
        </button>

        <button
          type="button"
          onClick={onToggleTextFallback}
          aria-pressed={showTextFallback}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-canvas px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Keyboard className="h-3.5 w-3.5 text-zinc-400" />
          {showTextFallback ? "Hide text input" : "Type instead"}
        </button>
      </div>
    </div>
  );
}
