"use client";

import React, { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { ProposalCard } from "@/components/ProposalCard";
import { api, ApiError } from "@/lib/api";
import type { OwnerType, PriorityType, Proposal } from "@/lib/types";

const STATUS_TABS = ["pending", "approved", "rejected", "all"] as const;

export default function ReviewQueuePage() {
  const { user } = useAuth();
  const tz = user?.timezone || "Asia/Kolkata";

  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_TABS)[number]>("pending");
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadProposals = useCallback(async (status: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listProposals(status);
      setProposals(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load proposals.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProposals(statusFilter);
  }, [statusFilter, loadProposals]);

  async function handleSaveEdit(
    id: string,
    payload: {
      title?: string;
      priority?: PriorityType;
      owner_type?: OwnerType;
      owner_name?: string | null;
      due_at?: string | null;
      clear_due_at?: boolean;
    }
  ) {
    setError(null);
    setFeedback(null);
    try {
      const updated = await api.updateProposal(id, payload);
      setProposals((prev) => prev.map((p) => (p.id === id ? updated : p)));
      setFeedback("Proposal changes saved.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update proposal.");
    }
  }

  async function handleApprove(id: string) {
    setError(null);
    setFeedback(null);
    try {
      const res = await api.approveProposal(id);
      setFeedback(
        res.already_processed
          ? `Already approved — linked task "${res.task?.title}".`
          : `Approved and created task "${res.task?.title}".`
      );
      await loadProposals(statusFilter);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to approve proposal.");
    }
  }

  async function handleReject(id: string) {
    setError(null);
    setFeedback(null);
    try {
      await api.rejectProposal(id);
      setFeedback("Proposal rejected. No task was created.");
      await loadProposals(statusFilter);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reject proposal.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Extraction Review Queue</h1>
          <p className="mt-1 text-sm text-zinc-400">
            AI proposes; you approve. Inspect the supporting quotation, ownership, and due date before creating tasks.
          </p>
        </div>

        <div className="flex rounded-lg border border-zinc-800 bg-surface p-1">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setStatusFilter(tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                statusFilter === tab ? "bg-indigo-500 text-white" : "text-zinc-400 hover:text-white"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-sm text-rose-300">
          {error}
        </div>
      )}
      {feedback && (
        <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-sm text-emerald-300">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-xl border border-zinc-800 bg-surface" />
          ))}
        </div>
      ) : proposals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 bg-surface p-10 text-center text-sm text-zinc-400">
          No {statusFilter === "all" ? "" : statusFilter} proposals right now.
        </div>
      ) : (
        <div className="space-y-4">
          {proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              userTimezone={tz}
              onSaveEdit={handleSaveEdit}
              onApprove={handleApprove}
              onReject={handleReject}
            />
          ))}
        </div>
      )}
    </div>
  );
}
