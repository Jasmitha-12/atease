"use client";

import React from "react";
import { Check, HelpCircle, Pause, Play, Square, X } from "lucide-react";

import { formatDateTime } from "@/lib/format";
import type { Proposal } from "@/lib/types";

interface AssistantResponseProps {
  reply: string;
  clarificationQuestions: string[];
  proposals: Proposal[];
  userTimezone: string;
  isSpeaking: boolean;
  isPaused: boolean;
  ttsSupported: boolean;
  ttsNotice: string | null;
  onPlaySpeech: () => void;
  onPauseSpeech: () => void;
  onResumeSpeech: () => void;
  onStopSpeech: () => void;
  onApproveProposal: (id: string) => Promise<void>;
  onRejectProposal: (id: string) => Promise<void>;
  busyProposalId: string | null;
}

export function AssistantResponse({
  reply,
  clarificationQuestions,
  proposals,
  userTimezone,
  isSpeaking,
  isPaused,
  ttsSupported,
  ttsNotice,
  onPlaySpeech,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onApproveProposal,
  onRejectProposal,
  busyProposalId,
}: AssistantResponseProps) {
  return (
    <div className="space-y-4 rounded-xl border border-indigo-500/30 bg-elevated/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
          LifeOS Assistant
        </div>
        {ttsSupported && (
          <div className="flex items-center gap-1.5">
            {!isSpeaking ? (
              <button
                type="button"
                onClick={onPlaySpeech}
                aria-label="Play assistant response"
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-canvas px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <Play className="h-3 w-3" />
                Speak
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={isPaused ? onResumeSpeech : onPauseSpeech}
                  aria-label={isPaused ? "Resume speech" : "Pause speech"}
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-canvas px-2.5 py-1 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  {isPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  {isPaused ? "Resume" : "Pause"}
                </button>
                <button
                  type="button"
                  onClick={onStopSpeech}
                  aria-label="Stop speech"
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <p className="text-sm leading-relaxed text-zinc-100">{reply}</p>

      {ttsNotice && (
        <p className="text-xs text-amber-300">{ttsNotice}</p>
      )}

      {clarificationQuestions.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-amber-300">
            <HelpCircle className="h-3.5 w-3.5" />
            Follow-up clarification needed
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs text-amber-100">
            {clarificationQuestions.map((q, idx) => (
              <li key={idx}>{q}</li>
            ))}
          </ul>
        </div>
      )}

      {proposals.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Proposed Actions (Require Your Confirmation)
          </div>
          {proposals.map((p) => {
            const isPending = p.approval_status === "pending";
            const isBusy = busyProposalId === p.id;
            return (
              <div
                key={p.id}
                className="rounded-lg border border-zinc-800 bg-canvas p-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="mr-2 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-300">
                      {p.item_type.replace("_", " ")}
                    </span>
                    <span className="font-medium text-zinc-100">{p.title}</span>
                    <div className="mt-1 text-zinc-400">
                      Owner: {p.owner_type === "user" ? "You" : p.owner_name || p.owner_type} · Due:{" "}
                      {formatDateTime(p.due_at, userTimezone)}
                    </div>
                    <div className="mt-1 italic text-zinc-500">&ldquo;{p.evidence_quote}&rdquo;</div>
                  </div>

                  {isPending ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onRejectProposal(p.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <X className="h-3 w-3" />
                        Reject
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onApproveProposal(p.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" />
                        Approve
                      </button>
                    </div>
                  ) : (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                        p.approval_status === "approved"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {p.approval_status}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
