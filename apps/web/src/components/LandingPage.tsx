"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Calendar,
  Check,
  Clock,
  FileText,
  Hourglass,
  Lightbulb,
  MessageCircle,
  Mic,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Volume2,
} from "lucide-react";

import { LifeOSLogo, LifeOSMark } from "./LifeOSLogo";

export function LandingPage() {
  return (
    <div className="min-h-screen bg-white text-ink">
      {/* Sticky Minimal Top Nav */}
      <header className="sticky top-0 z-30 border-b border-slate-100 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
          <Link href="/" className="focus-visible:outline-none">
            <LifeOSLogo />
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-8 text-sm text-slate-600 md:flex">
            <a href="#features" className="transition-colors hover:text-ink">
              Features
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-ink">
              How it works
            </a>
            <a href="#integrations" className="transition-colors hover:text-ink">
              Integrations
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-ink"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-ink shadow-soft transition-all hover:border-slate-300 hover:bg-slate-50"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section with Dot-Grid Texture & Tactile Floating Cards */}
      <section className="mx-auto max-w-[1380px] px-3 pt-3 sm:px-6">
        <div className="bg-dot-grid relative overflow-hidden rounded-[28px] border border-slate-200/70 px-6 py-24 sm:px-12 sm:py-32 lg:py-36">
          {/* Top-left floating sticky note + blue checkmark tile */}
          <div
            className="animate-float-slow pointer-events-none absolute left-8 top-10 hidden w-48 rounded-sm border border-amber-200/80 bg-[#FEF08A] p-4 shadow-float lg:block"
            style={{ "--float-rotate": "-6deg" } as React.CSSProperties}
          >
            <span className="absolute -top-2.5 left-1/2 h-4 w-4 -translate-x-1/2 rounded-full bg-rose-500 shadow-sm" />
            <p className="text-[12px] font-medium leading-relaxed text-slate-800 italic">
              Speak naturally to capture commitments, deadlines, and meetings effortlessly.
            </p>
          </div>
          <div
            className="animate-float-alt pointer-events-none absolute left-28 top-44 hidden h-16 w-16 items-center justify-center rounded-2xl border border-slate-200/80 bg-white shadow-tile lg:flex"
            style={{ "--float-rotate": "6deg" } as React.CSSProperties}
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand text-white">
              <Check className="h-5 w-5" strokeWidth={2.6} />
            </span>
          </div>

          {/* Top-right floating clock + Reminders card */}
          <div
            className="animate-float-slow pointer-events-none absolute right-10 top-12 hidden w-56 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-float lg:block"
            style={{ "--float-rotate": "5deg" } as React.CSSProperties}
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700">
              <span>Reminders</span>
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] text-brand">IST</span>
            </div>
            <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3">
              <p className="text-xs font-semibold text-ink">Project Review</p>
              <p className="mt-0.5 text-[11px] text-slate-500">Sync with team tomorrow</p>
              <div className="mt-2 inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-brand">
                <Clock className="h-3 w-3" />
                16:00 – 16:45
              </div>
            </div>
          </div>
          <div
            className="animate-float-alt pointer-events-none absolute right-64 top-20 hidden h-14 w-14 items-center justify-center rounded-2xl border border-slate-200/80 bg-white shadow-tile xl:flex"
            style={{ "--float-rotate": "-8deg" } as React.CSSProperties}
          >
            <Clock className="h-7 w-7 text-slate-700" strokeWidth={1.6} />
          </div>

          {/* Bottom-left floating Today's tasks card */}
          <div
            className="animate-float-alt pointer-events-none absolute bottom-10 left-12 hidden w-64 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-float xl:block"
            style={{ "--float-rotate": "-4deg" } as React.CSSProperties}
          >
            <p className="text-xs font-semibold text-ink">Today&apos;s tasks</p>
            <div className="mt-3 space-y-2.5">
              <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-800">Finish documentation</span>
                  <span className="text-slate-400">60%</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                  <div className="h-full w-3/5 rounded-full bg-brand-sky" />
                </div>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-slate-800">Weekly DSA practice</span>
                  <span className="text-slate-400">85%</span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                  <div className="h-full w-5/6 rounded-full bg-emerald-400" />
                </div>
              </div>
            </div>
          </div>

          {/* Bottom-right floating Integrations card */}
          <div
            className="animate-float-slow pointer-events-none absolute bottom-12 right-14 hidden w-60 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-float xl:block"
            style={{ "--float-rotate": "4deg" } as React.CSSProperties}
          >
            <p className="text-xs font-semibold text-ink">Connected ecosystem</p>
            <div className="mt-3 flex items-center justify-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-100 bg-blue-50 text-brand shadow-soft">
                <Calendar className="h-6 w-6" />
              </span>
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-100 bg-amber-50 text-amber-600 shadow-soft">
                <Sparkles className="h-6 w-6" />
              </span>
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-100 bg-emerald-50 text-emerald-600 shadow-soft">
                <Mic className="h-6 w-6" />
              </span>
            </div>
          </div>

          {/* Central Hero Stack */}
          <div className="relative z-10 mx-auto max-w-3xl text-center">
            <div className="mx-auto mb-8 flex h-[74px] w-[74px] items-center justify-center rounded-[22px] border border-slate-200/80 bg-white shadow-float">
              <LifeOSMark size="lg" />
            </div>

            <h1 className="text-4xl font-medium leading-[1.08] tracking-[-0.035em] text-ink sm:text-6xl lg:text-[68px]">
              Think, plan, and execute
              <span className="mt-1 block text-slate-400">all in one place</span>
            </h1>

            <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-slate-500 sm:text-lg">
              Your personal AI-powered workspace to capture voice notes, organize tasks, sync your
              calendar, and never miss a reminder.
            </p>

            <div className="mt-9 flex flex-wrap items-center justify-center gap-3.5">
              <Link
                href="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-7 py-3.5 text-sm font-semibold text-white shadow-tile transition-all hover:bg-brand-hover"
              >
                Get started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="#features"
                className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-7 py-3.5 text-sm font-medium text-ink shadow-soft transition-all hover:border-slate-300 hover:bg-slate-50"
              >
                Explore LifeOS
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Elevated Workspace Preview Frame */}
      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
        <div className="rounded-[28px] bg-gradient-to-b from-[#60A5FA]/70 via-[#93C5FD]/40 to-transparent p-3 sm:p-5">
          <div className="overflow-hidden rounded-[22px] border border-slate-200/80 bg-white shadow-float">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-3.5">
              <LifeOSLogo size="sm" />
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Calendar className="h-3.5 w-3.5" />
                <span>Unified Workspace Preview</span>
              </div>
            </div>
            <div className="grid gap-5 bg-[#F8F9FB] p-5 sm:p-8 lg:grid-cols-12">
              <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-soft lg:col-span-5">
                <p className="text-xs font-semibold text-ink">Today&apos;s focus</p>
                <div className="mt-4 space-y-3">
                  {[
                    { title: "Review project documentation", done: true },
                    { title: "Prepare sprint review deck", done: false },
                    { title: "Send follow-up notes after call", done: false },
                  ].map((item) => (
                    <div key={item.title} className="flex items-center gap-3 text-sm">
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                          item.done
                            ? "border-brand bg-brand text-white"
                            : "border-slate-300 bg-white"
                        }`}
                      >
                        {item.done && <Check className="h-3.5 w-3.5" />}
                      </span>
                      <span className={item.done ? "text-slate-400 line-through" : "text-slate-700"}>
                        {item.title}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-soft lg:col-span-4">
                <p className="text-xs font-semibold text-ink">Tap-to-talk Assistant</p>
                <div className="mt-4 flex flex-col items-center justify-center rounded-xl bg-blue-50/70 py-6">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand text-white shadow-tile">
                    <Mic className="h-5 w-5" />
                  </span>
                  <p className="mt-3 text-xs font-medium text-slate-600">
                    &ldquo;Remind me to submit report tomorrow at 4 PM&rdquo;
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-soft lg:col-span-3">
                <p className="text-xs font-semibold text-ink">Daily Briefing</p>
                <div className="mt-4 space-y-2.5 text-xs text-slate-600">
                  <div className="flex justify-between">
                    <span>Tasks today</span>
                    <span className="font-semibold text-ink">Real DB</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Events synced</span>
                    <span className="font-semibold text-brand">Google Cal</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Reminders</span>
                    <span className="font-semibold text-emerald-600">Celery Beat</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Features Bento Section */}
      <section id="features" className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-block rounded-full border border-slate-200 bg-white px-4 py-1 text-xs font-medium text-slate-600 shadow-soft">
            Features
          </span>
          <h2 className="mt-5 text-3xl font-medium tracking-[-0.03em] text-ink sm:text-5xl">
            Keep everything in one place
          </h2>
          <p className="mt-4 text-base text-slate-500">
            Calm tools designed to turn everyday conversations into reliable action.
          </p>
        </div>

        <div className="mt-14 grid gap-6 md:grid-cols-2">
          <div className="card-lift rounded-[24px] border border-slate-200/80 bg-white p-8 shadow-soft">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-brand">
              <Mic className="h-5 w-5" />
            </span>
            <h3 className="mt-6 text-xl font-medium text-ink">Voice-first capture</h3>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-500">
              Tap once to speak. ElevenLabs transcribes accurately, Gemini resolves relative dates
              in your timezone, and LifeOS replies back in a clear natural voice.
            </p>
          </div>

          <div className="card-lift rounded-[24px] border border-slate-200/80 bg-white p-8 shadow-soft">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Calendar className="h-5 w-5" />
            </span>
            <h3 className="mt-6 text-xl font-medium text-ink">Smart calendar &amp; deadlines</h3>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-500">
              View real Google Calendar events alongside dated LifeOS task deadlines across Month,
              Week, Day, and Agenda views — always visually distinct.
            </p>
          </div>

          <div className="card-lift rounded-[24px] border border-slate-200/80 bg-white p-8 shadow-soft">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Bell className="h-5 w-5" />
            </span>
            <h3 className="mt-6 text-xl font-medium text-ink">Persistent reminders &amp; briefing</h3>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-500">
              PostgreSQL + Celery Beat deliver reminders reliably with quiet hours, snooze presets,
              recurring RRULE schedules, and a real-data daily briefing.
            </p>
          </div>

          <div className="card-lift rounded-[24px] border border-slate-200/80 bg-white p-8 shadow-soft">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <h3 className="mt-6 text-xl font-medium text-ink">Evidence-backed AI</h3>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-500">
              Every extracted proposal keeps its exact source quotation and speaker ownership. You
              stay in control before anything becomes a confirmed commitment.
            </p>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="mx-auto max-w-6xl px-5 py-14 sm:px-8">
        <div className="grid gap-5 rounded-[28px] border border-slate-200/80 bg-[#F8F9FB] p-8 sm:grid-cols-3 sm:p-10">
          {[
            {
              step: "01",
              title: "Speak or import",
              desc: "Tap the mic or paste a meeting transcript with its original recording timestamp.",
            },
            {
              step: "02",
              title: "Review & organize",
              desc: "LifeOS extracts tasks, deadlines, recurring rules, and events with exact source quotes.",
            },
            {
              step: "03",
              title: "Stay on track",
              desc: "Track progress in Tasks & Calendar and receive quiet-hours-aware reminders on time.",
            },
          ].map((s) => (
            <div key={s.step} className="rounded-2xl border border-slate-200/70 bg-white p-6 shadow-soft">
              <span className="text-xs font-semibold text-brand">{s.step}</span>
              <h3 className="mt-2 text-lg font-medium text-ink">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-500">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Real Integrations Grid */}
      <section id="integrations" className="mx-auto max-w-6xl px-5 py-16 text-center sm:px-8 sm:py-24">
        <span className="inline-block rounded-full border border-slate-200 bg-white px-4 py-1 text-xs font-medium text-slate-600 shadow-soft">
          Integrations
        </span>
        <h2 className="mt-5 text-3xl font-medium tracking-[-0.03em] text-ink sm:text-5xl">
          Connect tools you use every day
        </h2>
        <div className="mx-auto mt-10 flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-tile">
          <LifeOSMark size="md" />
        </div>
        <div className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { name: "Google Calendar", icon: Calendar, color: "text-brand" },
            { name: "Google Gemini", icon: Sparkles, color: "text-amber-500" },
            { name: "ElevenLabs Voice", icon: Volume2, color: "text-indigo-500" },
            { name: "Transcript Import", icon: FileText, color: "text-slate-600" },
            { name: "Web / PWA Push", icon: Bell, color: "text-sky-500" },
            { name: "Android FCM", icon: Smartphone, color: "text-emerald-500" },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <div
                key={tool.name}
                className="card-lift flex flex-col items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-soft"
              >
                <Icon className={`h-7 w-7 ${tool.color}`} strokeWidth={1.7} />
                <span className="text-xs font-medium text-slate-700">{tool.name}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Footer matching final reference */}
      <footer className="mx-auto max-w-[1380px] px-3 pb-6 sm:px-6">
        <div className="bg-dot-grid overflow-hidden rounded-[28px] border border-slate-200/70 px-8 pb-8 pt-14 sm:px-14">
          <div className="flex flex-col justify-between gap-10 md:flex-row md:items-start">
            <div>
              <LifeOSLogo />
              <h2 className="mt-6 max-w-md text-3xl font-medium tracking-[-0.03em] text-ink sm:text-4xl">
                Stay organized and boost your productivity
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-x-14 gap-y-3 text-sm text-slate-600">
              <a href="#features" className="transition-colors hover:text-ink">
                → Features
              </a>
              <a href="#integrations" className="transition-colors hover:text-ink">
                → Integrations
              </a>
              <a href="#how-it-works" className="transition-colors hover:text-ink">
                → How it works
              </a>
              <Link href="/login" className="transition-colors hover:text-ink">
                → Sign in
              </Link>
              <Link href="/register" className="transition-colors hover:text-ink">
                → Get started
              </Link>
            </div>
          </div>

          {/* Scattered tactile mini icon tiles */}
          <div className="my-12 flex flex-wrap items-center justify-center gap-6 sm:gap-10">
            {[
              { icon: MessageCircle, color: "text-slate-600", rot: "-6deg" },
              { icon: Check, color: "text-brand", rot: "5deg" },
              { icon: Clock, color: "text-ink", rot: "-4deg" },
              { icon: Hourglass, color: "text-sky-500", rot: "7deg" },
              { icon: Lightbulb, color: "text-amber-500", rot: "-5deg" },
            ].map((tile, idx) => {
              const Icon = tile.icon;
              return (
                <span
                  key={idx}
                  className="flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200/80 bg-white shadow-tile"
                  style={{ transform: `rotate(${tile.rot})` }}
                >
                  <Icon className={`h-7 w-7 ${tile.color}`} strokeWidth={1.7} />
                </span>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200/80 pt-6 text-xs text-slate-500">
            <span>© {new Date().getFullYear()} LifeOS. Built for calm productivity.</span>
            <span>Privacy-first · User-owned data</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
