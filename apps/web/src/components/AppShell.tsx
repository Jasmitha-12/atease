"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Calendar,
  CheckSquare,
  Inbox,
  LogOut,
  Mic,
  Plug,
  Settings,
  ShieldCheck,
} from "lucide-react";

import { api } from "@/lib/api";
import { useAuth } from "./AuthProvider";
import { LandingPage } from "./LandingPage";
import { LifeOSLogo } from "./LifeOSLogo";

const GENERAL_NAV = [
  { href: "/", label: "Home", icon: Mic },
  { href: "/tasks", label: "My Tasks", icon: CheckSquare },
  { href: "/calendar", label: "Calendar", icon: Calendar },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/review", label: "Review Queue", icon: ShieldCheck },
];

const WORKSPACE_NAV = [
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/settings", label: "Settings", icon: Settings },
];

const ALL_NAV = [...GENERAL_NAV, ...WORKSPACE_NAV];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading, logout } = useAuth();
  const [unreadCount, setUnreadCount] = useState<number>(0);

  useEffect(() => {
    if (!user || pathname === "/login" || pathname === "/register") return;
    let active = true;
    const fetchCount = () => {
      api
        .getUnreadNotificationCount()
        .then((res) => {
          if (active) setUnreadCount(res.unread);
        })
        .catch(() => {
          // Silently ignore transient unread badge errors
        });
    };
    fetchCount();
    const timer = window.setInterval(fetchCount, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [user, pathname]);

  // Public auth screens
  if (pathname === "/login" || pathname === "/register") {
    return <main className="bg-dot-grid min-h-screen text-ink">{children}</main>;
  }

  // Show serene loading spinner only while restoring an existing token
  if (loading) {
    return (
      <div className="bg-dot-grid flex min-h-screen items-center justify-center text-slate-500">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm shadow-soft">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Loading LifeOS...
        </div>
      </div>
    );
  }

  // Public ChronoTask-inspired Landing Page at `/` when unauthenticated
  if (!user && pathname === "/") {
    return <LandingPage />;
  }

  if (!user) {
    return (
      <div className="bg-dot-grid flex min-h-screen items-center justify-center text-slate-500">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3 text-sm shadow-soft">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
          Redirecting to sign in...
        </div>
      </div>
    );
  }

  const todayLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: user.timezone || "Asia/Kolkata",
  }).format(new Date());

  const initials = (user.full_name || user.email || "U")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Crisp White Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200/80 bg-white md:flex md:flex-col">
        <div className="flex h-16 items-center px-5">
          <Link href="/" className="focus-visible:outline-none">
            <LifeOSLogo />
          </Link>
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-3">
          <div>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              General
            </p>
            <div className="space-y-0.5">
              {GENERAL_NAV.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors ${
                      active
                        ? "bg-slate-100 text-ink"
                        : "text-slate-600 hover:bg-slate-50 hover:text-ink"
                    }`}
                  >
                    <Icon
                      className={`h-[17px] w-[17px] shrink-0 ${
                        active ? "text-brand" : "text-slate-400"
                      }`}
                      strokeWidth={1.8}
                    />
                    <span className="flex-1">{item.label}</span>
                    {item.href === "/notifications" && unreadCount > 0 && (
                      <span
                        aria-label={`${unreadCount} unread notifications`}
                        className="rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-white"
                      >
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              Workspace
            </p>
            <div className="space-y-0.5">
              {WORKSPACE_NAV.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors ${
                      active
                        ? "bg-slate-100 text-ink"
                        : "text-slate-600 hover:bg-slate-50 hover:text-ink"
                    }`}
                  >
                    <Icon
                      className={`h-[17px] w-[17px] shrink-0 ${
                        active ? "text-brand" : "text-slate-400"
                      }`}
                      strokeWidth={1.8}
                    />
                    <span className="flex-1">{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </nav>

        <div className="border-t border-slate-100 p-3">
          <div className="mb-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5">
            <div className="truncate text-xs font-semibold text-ink">{user.full_name}</div>
            <div className="truncate text-[11px] text-slate-500">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-ink"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Top Navigation Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <span className="md:hidden">
              <LifeOSLogo size="sm" />
            </span>
            <span className="hidden items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 sm:inline-flex">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              {todayLabel}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/notifications"
              aria-label="Notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-ink"
            >
              <Bell className="h-4 w-4" strokeWidth={1.8} />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand px-1 text-[9px] font-semibold text-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </Link>

            <Link
              href="/settings"
              className="hidden items-center gap-2 rounded-full border border-slate-200 bg-white py-1 pl-1 pr-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:inline-flex"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-50 text-[11px] font-semibold text-brand">
                {initials}
              </span>
              <span className="max-w-[120px] truncate">{user.full_name.split(" ")[0]}</span>
            </Link>

            <button
              type="button"
              onClick={logout}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 md:hidden"
            >
              Sign out
            </button>
          </div>
        </header>

        <main className="lifeos-light-workspace flex-1 overflow-y-auto px-4 py-6 pb-24 sm:px-6 lg:px-8 md:pb-10">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-20 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur md:hidden"
        >
          {ALL_NAV.slice(0, 5).map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center gap-0.5 rounded-lg px-2 py-1 text-[10px] font-medium ${
                  active ? "text-brand" : "text-slate-500"
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={1.8} />
                {item.label.split(" ")[0]}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
