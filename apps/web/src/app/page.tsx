"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Calendar, CheckSquare } from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { VoiceAssistant } from "@/components/voice/VoiceAssistant";
import { api } from "@/lib/api";
import type { DashboardSummary } from "@/lib/types";

export default function VoiceHomePage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      const data = await api.getDashboardSummary();
      setSummary(data);
    } catch {
      // Non-blocking quick count badges
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const tz = user?.timezone || "Asia/Kolkata";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-zinc-400">
            {user ? `Hi, ${user.full_name.split(" ")[0]}` : "LifeOS"} · {tz}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/tasks"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-surface px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700"
          >
            <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
            Tasks{summary ? ` (${summary.open_tasks})` : ""}
          </Link>
          <Link
            href="/calendar"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-surface px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700"
          >
            <Calendar className="h-3.5 w-3.5 text-indigo-400" />
            Calendar
          </Link>
        </div>
      </div>

      <VoiceAssistant userTimezone={tz} onTasksChanged={() => void loadSummary()} />
    </div>
  );
}
