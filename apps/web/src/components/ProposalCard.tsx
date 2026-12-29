"use client";

import React, { useState } from "react";
import { AlertTriangle, Check, Edit3, Quote, UserCheck, X } from "lucide-react";

import { formatDateTime, toDatetimeLocalValue } from "@/lib/format";
import type { OwnerType, PriorityType, Proposal } from "@/lib/types";

interface ProposalCardProps {
  proposal: Proposal;
  userTimezone: string;
  onSaveEdit: (
    id: string,
    payload: {
      title?: string;
      priority?: PriorityType;
      owner_type?: OwnerType;
      owner_name?: string | null;
      due_at?: string | null;
      clear_due_at?: boolean;
    }
  ) => Promise<void>;
  onApprove: (id: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
}

export function ProposalCard({
  proposal,
  userTimezone,
  onSaveEdit,
  onApprove,
  onReject,
}: ProposalCardProps) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(proposal.title);
  const [priority, setPriority] = useState<PriorityType>(proposal.priority);
  const [ownerType, setOwnerType] = useState<OwnerType>(proposal.owner_type);
  const [ownerName, setOwnerName] = useState(proposal.owner_name || "");
  const [dueLocal, setDueLocal] = useState(toDatetimeLocalValue(proposal.due_at));
  const [busy, setBusy] = useState(false);

  const isPending = proposal.approval_status === "pending";

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSaveEdit(proposal.id, {
        title,
        priority,
        owner_type: ownerType,
        owner_name: ownerName.trim() || null,
        due_at: dueLocal ? new Date(dueLocal).toISOString() : null,
        clear_due_at: !dueLocal && Boolean(proposal.due_at),
      });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleAction(fn: (id: string) => Promise<void>) {
    setBusy(true);
    try {
      await fn(proposal.id);
    } finally {
      setBusy(false);
    }
  }

  const ownerBadgeClass =
    proposal.owner_type === "user"
      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
      : proposal.owner_type === "other"
      ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
      : "bg-amber-500/15 text-amber-300 border-amber-500/30";

  return (
    <article className="rounded-xl border border-zinc-800 bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-zinc-300">
              {proposal.item_type.replace("_", " ")}
            </span>
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${ownerBadgeClass}`}>
              <UserCheck className="h-3 w-3" />
              {proposal.owner_type === "user"
                ? "Owner: You"
                : proposal.owner_type === "other"
                ? `Owner: ${proposal.owner_name || "Another person"}`
                : "Owner: Unresolved"}
            </span>
            <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-[11px] capitalize text-zinc-300">
              {proposal.priority}
            </span>
            <span className="text-xs text-zinc-500">
              {Math.round(proposal.confidence * 100)}% confidence
            </span>
          </div>
          <h3 className="text-base font-semibold text-white">{proposal.title}</h3>
          {proposal.conversation_title && (
            <p className="text-xs text-zinc-400">Source: {proposal.conversation_title}</p>
          )}
        </div>

        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
            proposal.approval_status === "approved"
              ? "bg-emerald-500/15 text-emerald-300"
              : proposal.approval_status === "rejected"
              ? "bg-rose-500/15 text-rose-300"
              : "bg-amber-500/15 text-amber-300"
          }`}
        >
          {proposal.approval_status}
        </span>
      </div>

      {/* Supporting Evidence Quotation */}
      <div className="mt-4 rounded-lg border border-indigo-500/20 bg-indigo-500/5 p-3">
        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
          <Quote className="h-3.5 w-3.5" />
          Supporting Evidence {proposal.speaker_name ? `· Spoken by ${proposal.speaker_name}` : ""}
        </div>
        <blockquote className="text-sm italic text-zinc-200">&ldquo;{proposal.evidence_quote}&rdquo;</blockquote>
      </div>

      {/* Date & Ambiguity Metadata */}
      <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-zinc-400">
        <div>
          <span className="text-zinc-500">Due:</span>{" "}
          <span className="text-zinc-200">{formatDateTime(proposal.due_at, userTimezone)}</span>
          {proposal.original_date_phrase && (
            <span className="ml-1.5 text-zinc-500">(phrase: &ldquo;{proposal.original_date_phrase}&rdquo;)</span>
          )}
        </div>
      </div>

      {(proposal.date_needs_review || proposal.ambiguity_notes || proposal.owner_type !== "user") && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div className="space-y-1">
            {proposal.date_needs_review && (
              <div>Date requires review — please confirm or set an explicit due date before approving.</div>
            )}
            {proposal.owner_type === "other" && (
              <div>
                This action appears to belong to {proposal.owner_name || "another person"}, not you. Reject it or reassign before approving.
              </div>
            )}
            {proposal.ambiguity_notes && <div>{proposal.ambiguity_notes}</div>}
          </div>
        </div>
      )}

      {/* Inline edit form */}
      {editing && isPending && (
        <form onSubmit={handleSave} className="mt-4 space-y-3 rounded-lg border border-zinc-700 bg-canvas p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor={`title-${proposal.id}`} className="mb-1 block text-xs text-zinc-400">
                Title
              </label>
              <input
                id={`title-${proposal.id}`}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-md border border-zinc-700 bg-surface px-3 py-1.5 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor={`due-${proposal.id}`} className="mb-1 block text-xs text-zinc-400">
                Due Date & Time
              </label>
              <input
                id={`due-${proposal.id}`}
                type="datetime-local"
                value={dueLocal}
                onChange={(e) => setDueLocal(e.target.value)}
                className="w-full rounded-md border border-zinc-700 bg-surface px-3 py-1.5 text-sm text-white"
              />
            </div>
            <div>
              <label htmlFor={`priority-${proposal.id}`} className="mb-1 block text-xs text-zinc-400">
                Priority
              </label>
              <select
                id={`priority-${proposal.id}`}
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityType)}
                className="w-full rounded-md border border-zinc-700 bg-surface px-3 py-1.5 text-sm text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </div>
            <div>
              <label htmlFor={`owner-${proposal.id}`} className="mb-1 block text-xs text-zinc-400">
                Owner
              </label>
              <div className="flex gap-2">
                <select
                  id={`owner-${proposal.id}`}
                  value={ownerType}
                  onChange={(e) => setOwnerType(e.target.value as OwnerType)}
                  className="rounded-md border border-zinc-700 bg-surface px-2 py-1.5 text-sm text-white"
                >
                  <option value="user">You</option>
                  <option value="other">Other</option>
                  <option value="unresolved">Unresolved</option>
                </select>
                <input
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Owner name"
                  className="flex-1 rounded-md border border-zinc-700 bg-surface px-3 py-1.5 text-sm text-white"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              Save Changes
            </button>
          </div>
        </form>
      )}

      {/* Action buttons */}
      {isPending && (
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800/80 pt-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditing((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <Edit3 className="h-3.5 w-3.5" />
            {editing ? "Close Edit" : "Edit"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAction(onReject)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5" />
            Reject
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAction(onApprove)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            Approve &amp; Create Task
          </button>
        </div>
      )}
    </article>
  );
}
