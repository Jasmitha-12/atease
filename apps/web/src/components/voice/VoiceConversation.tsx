"use client";

import React from "react";

import type { VoiceTurnHistoryMessage } from "@/lib/types";

interface VoiceConversationProps {
  messages: VoiceTurnHistoryMessage[];
}

export function VoiceConversation({ messages }: VoiceConversationProps) {
  if (messages.length === 0) return null;

  return (
    <div className="space-y-2 rounded-xl border border-zinc-800/80 bg-canvas/70 p-3.5">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        Session History ({messages.length})
      </div>
      <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
        {messages.map((msg, idx) => (
          <div
            key={idx}
            className={`rounded-lg px-3 py-2 text-xs ${
              msg.role === "user"
                ? "ml-6 bg-indigo-500/15 text-indigo-100"
                : "mr-6 bg-surface text-zinc-200"
            }`}
          >
            <div className="mb-0.5 text-[10px] font-semibold uppercase text-zinc-400">
              {msg.role === "user" ? "You" : "LifeOS"}
            </div>
            <div>{msg.text}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
