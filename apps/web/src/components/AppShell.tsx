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
  Sparkles,
} from "lucide-react";

import { api } from "@/lib/api";
import { useAuth } from "./AuthProvider";

const NAV_ITEMS = [
  { href: "/", label: "Voice", icon: Mic },
  { href: "/tasks", label: "Tasks", icon: CheckSquare },
  { href: "/calendar", label: "Calendar", icon: Calendar },
  { href: "/notifications", label: "Notifications", icon: Bell },
  { href: "/inbox", label: "History & Inbox", icon: Inbox },
  { href: "/review", label: "Review Queue", icon: ShieldCheck },
  { href: "/integrations", label: "Integrations", icon: Plug },
  { href: "/settings", label: "Settings", icon: Settings },
];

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

  if (pathname === "/login" || pathname === "/register") {
    return <main className="min-h-screen bg-canvas text-zinc-100">{children}</main>;
  }

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-zinc-400">
        <div className="flex items-center gap-3 text-sm">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
          Loading LifeOS...
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-canvas text-zinc-100">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-zinc-800/80 bg-surface md:flex md:flex-col">
        <div className="flex items-center gap-2.5 border-b border-zinc-800/80 px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-white">LifeOS</div>
            <div className="text-[11px] text-zinc-400">Approval-first OS</div>
          </div>
        </div>

        <nav aria-label="Main navigation" className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
                  active
                    ? "bg-indigo-500/15 text-indigo-300"
                    : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-100"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="flex-1">{item.label}</span>
                {item.href === "/notifications" && unreadCount > 0 && (
                  <span
                    aria-label={`${unreadCount} unread notifications`}
                    className="rounded-full bg-indigo-500 px-1.5 py-0.5 text-[10px] font-semibold text-white"
                  >
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-zinc-800/80 p-3">
          <div className="mb-2 rounded-lg bg-elevated/80 px-3 py-2">
            <div className="truncate text-xs font-medium text-zinc-100">{user.full_name}</div>
            <div className="truncate text-[11px] text-zinc-400">{user.email}</div>
            <div className="mt-1 text-[10px] text-zinc-500">TZ: {user.timezone}</div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-800 px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile header */}
        <header className="flex items-center justify-between border-b border-zinc-800/80 bg-surface px-4 py-3 md:hidden">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-400" />
            <span className="text-sm font-semibold text-white">LifeOS</span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/notifications"
              aria-label="Notifications"
              className="relative rounded-md border border-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-800"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-indigo-500 px-1 text-[9px] font-semibold text-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </Link>
            <button
              type="button"
              onClick={logout}
              className="rounded-md border border-zinc-800 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Sign out
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-4 py-6 pb-24 sm:px-6 lg:px-8 md:pb-8">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>

        {/* Mobile bottom nav */}
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-0 left-0 right-0 z-20 flex items-center justify-around border-t border-zinc-800 bg-surface/95 px-2 py-2 backdrop-blur md:hidden"
        >
          {NAV_ITEMS.slice(0, 5).map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center gap-0.5 rounded-md px-2 py-1 text-[10px] font-medium ${
                  active ? "text-indigo-400" : "text-zinc-400"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label.split(" ")[0]}
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
