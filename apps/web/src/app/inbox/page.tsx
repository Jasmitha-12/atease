"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FileText, Loader2, Play, Plus, Search, Trash2 } from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { ConversationDetail, ConversationSummary } from "@/lib/types";

export default function InboxPage() {
  const { user } = useAuth();
  const tz = user?.timezone || "Asia/Kolkata";

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [selected, setSelected] = useState<ConversationDetail | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Import form state
  const [showImport, setShowImport] = useState(false);
  const [title, setTitle] = useState("");
  const [recordedAt, setRecordedAt] = useState("");
  const [sourceTimezone, setSourceTimezone] = useState(tz);
  const [rawTranscript, setRawTranscript] = useState("");
  const [importing, setImporting] = useState(false);
  const [extractingId, setExtractingId] = useState<string | null>(null);

  const loadConversations = useCallback(async (searchTerm?: string) => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listConversations(searchTerm);
      setConversations(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load conversations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  async function selectConversation(id: string) {
    setError(null);
    try {
      const detail = await api.getConversation(id);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load conversation detail.");
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const isoRecorded = recordedAt ? new Date(recordedAt).toISOString() : null;
      const created = await api.importConversation({
        title,
        raw_transcript: rawTranscript,
        recorded_at: isoRecorded,
        source_timezone: sourceTimezone,
      });
      setTitle("");
      setRecordedAt("");
      setRawTranscript("");
      setShowImport(false);
      setSelected(created);
      setNotice(`Imported "${created.title}" with ${created.segments.length} parsed segment(s).`);
      await loadConversations(query);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to import transcript.");
    } finally {
      setImporting(false);
    }
  }

  async function handleExtract(conversationId: string) {
    setExtractingId(conversationId);
    setError(null);
    setNotice(null);
    try {
      let run = await api.triggerExtraction(conversationId);
      setNotice(`Extraction ${run.status}...`);

      // Poll up to 20s if queued/running
      for (let attempt = 0; attempt < 10 && (run.status === "queued" || run.status === "running"); attempt++) {
        await new Promise((r) => setTimeout(r, 2000));
        run = await api.getExtractionRun(conversationId, run.id);
      }

      const refreshed = await api.getConversation(conversationId);
      setSelected(refreshed);
      await loadConversations(query);

      if (run.status === "completed") {
        setNotice("Extraction completed! Inspect proposed actions in the Review Queue.");
      } else if (run.status === "failed") {
        setError(run.error_message || "Extraction run failed.");
      } else {
        setNotice(`Extraction is still ${run.status}. Refresh shortly to see results.`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to trigger extraction.");
    } finally {
      setExtractingId(null);
    }
  }

  async function handleDelete(conversationId: string) {
    setError(null);
    try {
      await api.deleteConversation(conversationId);
      if (selected?.id === conversationId) setSelected(null);
      await loadConversations(query);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete conversation.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Conversation Inbox</h1>
          <p className="mt-1 text-sm text-zinc-400">
            Import transcripts with source timestamps and speaker labels, then run AI extraction.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowImport((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400"
        >
          <Plus className="h-4 w-4" />
          {showImport ? "Close Import" : "Import Transcript"}
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-sm text-rose-300">
          {error}
        </div>
      )}

      {notice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-sm text-emerald-300">
          <span>{notice}</span>
          <Link href="/review" className="font-medium underline hover:text-emerald-200">
            Go to Review Queue
          </Link>
        </div>
      )}

      {showImport && (
        <form onSubmit={handleImport} className="space-y-4 rounded-xl border border-zinc-800 bg-surface p-5">
          <h2 className="text-sm font-semibold text-white">Manual Transcript Import</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-1">
              <label htmlFor="conv-title" className="mb-1 block text-xs font-medium text-zinc-300">
                Title
              </label>
              <input
                id="conv-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Weekly Project Sync"
                className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="conv-recorded" className="mb-1 block text-xs font-medium text-zinc-300">
                Recorded At (source timestamp)
              </label>
              <input
                id="conv-recorded"
                type="datetime-local"
                value={recordedAt}
                onChange={(e) => setRecordedAt(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="conv-tz" className="mb-1 block text-xs font-medium text-zinc-300">
                Source Timezone
              </label>
              <select
                id="conv-tz"
                value={sourceTimezone}
                onChange={(e) => setSourceTimezone(e.target.value)}
                className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
              >
                <option value="Asia/Kolkata">Asia/Kolkata</option>
                <option value="UTC">UTC</option>
                <option value="America/New_York">America/New_York</option>
                <option value="America/Los_Angeles">America/Los_Angeles</option>
                <option value="Europe/London">Europe/London</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="conv-transcript" className="mb-1 block text-xs font-medium text-zinc-300">
              Transcript (optional speaker format: &ldquo;Speaker: message&rdquo;)
            </label>
            <textarea
              id="conv-transcript"
              required
              rows={6}
              value={rawTranscript}
              onChange={(e) => setRawTranscript(e.target.value)}
              placeholder={"Priya: Can you send the architecture doc by tomorrow at 5pm?\nMe: Yes, I will send the architecture doc tomorrow at 5pm."}
              className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={importing}
              className="rounded-lg bg-indigo-500 px-4 py-2 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              {importing ? "Importing..." : "Save Transcript"}
            </button>
          </div>
        </form>
      )}

      {/* Search bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void loadConversations(query);
        }}
        className="flex gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search conversations by title or transcript text..."
            className="w-full rounded-lg border border-zinc-800 bg-surface py-2 pl-9 pr-3 text-sm text-white focus:border-indigo-400 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg border border-zinc-700 bg-surface px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-800"
        >
          Search
        </button>
      </form>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Conversation list */}
        <div className="space-y-2.5 lg:col-span-5">
          {loading ? (
            <div className="h-40 animate-pulse rounded-xl border border-zinc-800 bg-surface" />
          ) : conversations.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 bg-surface p-8 text-center text-sm text-zinc-400">
              No conversations yet. Click &ldquo;Import Transcript&rdquo; to add your first one.
            </div>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                onClick={() => void selectConversation(conv.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") void selectConversation(conv.id);
                }}
                className={`cursor-pointer rounded-xl border p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  selected?.id === conv.id
                    ? "border-indigo-500/70 bg-indigo-500/10"
                    : "border-zinc-800 bg-surface hover:border-zinc-700"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-medium text-zinc-100">{conv.title}</div>
                  {conv.latest_run_status && (
                    <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] capitalize text-zinc-300">
                      {conv.latest_run_status}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
                  <span>{conv.segment_count} segments</span>
                  <span>{conv.pending_proposal_count} pending proposals</span>
                  <span>
                    Recorded: {conv.recorded_at ? formatDateTime(conv.recorded_at, tz) : "Not set"}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Conversation detail */}
        <div className="lg:col-span-7">
          {!selected ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-surface p-8 text-center text-sm text-zinc-400">
              <FileText className="mb-2 h-6 w-6 text-zinc-600" />
              Select a conversation to inspect parsed segments and run AI extraction.
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-zinc-800 bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-800 pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-white">{selected.title}</h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    Recorded: {selected.recorded_at ? formatDateTime(selected.recorded_at, tz) : "Missing timestamp"} · Source: {selected.source}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={extractingId === selected.id}
                    onClick={() => void handleExtract(selected.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
                  >
                    {extractingId === selected.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    {extractingId === selected.id ? "Extracting..." : "Run Extraction"}
                  </button>
                  <button
                    type="button"
                    aria-label="Delete conversation"
                    onClick={() => void handleDelete(selected.id)}
                    className="rounded-lg border border-zinc-700 p-2 text-zinc-400 hover:border-rose-500/50 hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {selected.extraction_runs.length > 0 && (
                <div className="rounded-lg border border-zinc-800 bg-elevated/60 p-3 text-xs">
                  <div className="font-medium text-zinc-200">
                    Latest Extraction Run:{" "}
                    <span className="capitalize text-indigo-300">{selected.extraction_runs[0].status}</span>
                  </div>
                  {selected.extraction_runs[0].error_message && (
                    <div className="mt-1 text-rose-300">{selected.extraction_runs[0].error_message}</div>
                  )}
                </div>
              )}

              <div>
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Parsed Segments ({selected.segments.length})
                </h3>
                <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {selected.segments.map((seg) => (
                    <div key={seg.id} className="rounded-lg border border-zinc-800/80 bg-canvas p-3 text-sm">
                      <div className="mb-1 flex items-center gap-2 text-xs text-zinc-400">
                        <span className="font-mono text-[11px] text-zinc-500">#{seg.sequence_index}</span>
                        {seg.speaker && (
                          <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-medium text-indigo-300">
                            {seg.speaker}
                          </span>
                        )}
                      </div>
                      <p className="text-zinc-200">{seg.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
