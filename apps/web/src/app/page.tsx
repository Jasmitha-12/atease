"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  CheckSquare,
  Plus,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import { useAuth } from "@/components/AuthProvider";
import { VoiceAssistant } from "@/components/voice/VoiceAssistant";
import { api } from "@/lib/api";
import type { DailyBriefing, DashboardSummary, TaskItem } from "@/lib/types";

function ProgressRing({ percent, color }: { percent: number; color: string }) {
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
      <circle cx="48" cy="48" r={radius} stroke="#E2E8F0" strokeWidth="8" fill="none" />
      <circle
        cx="48"
        cy="48"
        r={radius}
        stroke={color}
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        fill="none"
      />
    </svg>
  );
}

export default function DashboardHomePage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    try {
      const [sum, taskList, daily] = await Promise.all([
        api.getDashboardSummary().catch(() => null),
        api.listTasks().catch(() => []),
        api.getDailyBriefing().catch(() => null),
      ]);
      if (sum) setSummary(sum);
      setTasks(taskList.filter((t) => t.status !== "cancelled").slice(0, 6));
      if (daily) setBriefing(daily);
    } catch {
      // Non-blocking dashboard widgets
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function toggleTask(task: TaskItem) {
    const nextStatus = task.status === "done" ? "todo" : "done";
    try {
      const updated = await api.updateTask(task.id, { status: nextStatus });
      setTasks((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      const sum = await api.getDashboardSummary().catch(() => null);
      if (sum) setSummary(sum);
    } catch {
      // Leave current state unchanged on error
    }
  }

  const tz = user?.timezone || "Asia/Kolkata";
  const firstName = user?.full_name?.split(" ")[0] || "there";

  const openCount = summary?.open_tasks ?? 0;
  const doneCount = summary?.completed_tasks ?? 0;
  const totalCount = openCount + doneCount;
  const donePercent = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Reference-inspired Two-Tone Greeting */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-medium tracking-[-0.03em] text-slate-400 sm:text-[38px]">
            Good morning, <span className="text-ink">{firstName}</span>
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Here&apos;s your calm overview for today · {tz}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/tasks"
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-soft transition-colors hover:bg-brand-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            New task
          </Link>
          <Link
            href="/calendar"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 shadow-soft transition-colors hover:bg-slate-50"
          >
            <Calendar className="h-3.5 w-3.5 text-brand" />
            Open calendar
          </Link>
        </div>
      </div>

      {/* Modular Bento Cards */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Card 1: To do list (Real DB tasks) */}
        <section className="card-lift rounded-[20px] border border-slate-200/80 bg-white p-6 shadow-soft lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-semibold text-ink">To do list</h2>
            <Link
              href="/tasks"
              className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:text-brand-hover"
            >
              View all <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {tasks.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              No active tasks yet. Speak below or click &ldquo;New task&rdquo;.
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {tasks.map((t) => {
                const done = t.status === "done";
                return (
                  <li key={t.id} className="flex items-start gap-3 rounded-xl p-1.5 transition-colors hover:bg-slate-50">
                    <button
                      type="button"
                      onClick={() => void toggleTask(t)}
                      aria-label={done ? `Mark ${t.title} incomplete` : `Mark ${t.title} complete`}
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        done
                          ? "border-brand bg-brand text-white"
                          : "border-slate-300 bg-white hover:border-brand"
                      }`}
                    >
                      {done && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm ${
                          done ? "text-slate-400 line-through" : "font-medium text-slate-800"
                        }`}
                      >
                        {t.title}
                      </p>
                      <p className="text-[11px] text-slate-400 capitalize">{t.priority} priority</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Card 2: Activity / Progress Ring (Real DB ratios) */}
        <section className="card-lift rounded-[20px] border border-slate-200/80 bg-white p-6 shadow-soft lg:col-span-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">Activity</h2>
            <span className="text-[11px] font-medium text-brand">Live</span>
          </div>

          <div className="mt-5 flex flex-col items-center">
            <div className="relative flex items-center justify-center">
              <ProgressRing percent={donePercent} color="#3B82F6" />
              <span className="absolute text-lg font-semibold text-ink">{donePercent}%</span>
            </div>
            <div className="mt-5 grid w-full grid-cols-2 gap-2 text-center text-xs">
              <div className="rounded-xl bg-slate-50 p-2.5">
                <p className="text-slate-400">Open</p>
                <p className="mt-0.5 text-base font-semibold text-ink">{openCount}</p>
              </div>
              <div className="rounded-xl bg-blue-50/70 p-2.5">
                <p className="text-brand">Completed</p>
                <p className="mt-0.5 text-base font-semibold text-ink">{doneCount}</p>
              </div>
            </div>
          </div>
        </section>

        {/* Card 3: Daily Briefing & Quick Actions */}
        <section className="card-lift flex flex-col justify-between rounded-[20px] border border-slate-200/80 bg-white p-6 shadow-soft lg:col-span-4">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="inline-flex items-center gap-1.5 text-base font-semibold text-ink">
                <Sparkles className="h-4 w-4 text-brand" />
                Daily briefing
              </h2>
              <Link
                href="/notifications"
                className="text-xs font-medium text-brand hover:text-brand-hover"
              >
                Alerts
              </Link>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              {briefing?.summary || "Your live briefing loads from your real tasks and synced events."}
            </p>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 text-xs">
            <Link
              href="/review"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-brand" />
              Review ({summary?.pending_proposals ?? 0})
            </Link>
            <Link
              href="/notifications"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
            >
              <Bell className="h-3.5 w-3.5 text-amber-500" />
              Reminders
            </Link>
            <Link
              href="/tasks"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
            >
              <CheckSquare className="h-3.5 w-3.5 text-emerald-500" />
              All tasks
            </Link>
            <Link
              href="/calendar"
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-medium text-slate-700 hover:bg-slate-100"
            >
              <Calendar className="h-3.5 w-3.5 text-sky-500" />
              Events ({briefing?.today_events_count ?? 0})
            </Link>
          </div>
        </section>
      </div>

      {/* Tap-to-Talk Voice Assistant Studio Card */}
      <section className="rounded-[24px] border border-slate-200/80 bg-white p-4 shadow-soft sm:p-6">
        <VoiceAssistant userTimezone={tz} onTasksChanged={() => void loadAll()} />
      </section>
    </div>
  );
}
