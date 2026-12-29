"use client";

import React from "react";
import { Send, Trash2 } from "lucide-react";

interface TranscriptPreviewProps {
  transcript: string;
  onChange: (value: string) => void;
  onConfirmSend: () => void;
  onDiscard: () => void;
  disabled?: boolean;
}

export function TranscriptPreview({
  transcript,
  onChange,
  onConfirmSend,
  onDiscard,
  disabled = false,
}: TranscriptPreviewProps) {
  return (
    <div className="space-y-3 rounded-xl border border-amber-500/30 bg-canvas p-4">
      <div className="flex items-center justify-between">
        <label htmlFor="voice-transcript-preview" className="text-xs font-semibold uppercase tracking-wider text-amber-300">
          Transcript Preview — Review before sending
        </label>
        <button
          type="button"
          onClick={onDiscard}
          disabled={disabled}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-rose-300"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Discard
        </button>
      </div>
      <textarea
        id="voice-transcript-preview"
        rows={3}
        value={transcript}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full rounded-lg border border-zinc-700 bg-surface px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/30"
      />
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDiscard}
          disabled={disabled}
          className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
        >
          Discard
        </button>
        <button
          type="button"
          onClick={onConfirmSend}
          disabled={disabled || !transcript.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          Send to LifeOS
        </button>
      </div>
    </div>
  );
}
