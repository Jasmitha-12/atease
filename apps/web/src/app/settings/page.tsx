"use client";

import React, { useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { api, ApiError } from "@/lib/api";

export default function SettingsPage() {
  const { user, refreshUser } = useAuth();
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [timezone, setTimezone] = useState(user?.timezone || "Asia/Kolkata");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await api.updateMe({ full_name: fullName, timezone });
      await refreshUser();
      setMessage("Settings updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">Settings</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Configure your display name and default timezone used for resolving relative dates.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-sm text-rose-300">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-sm text-emerald-300">
          {message}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4 rounded-xl border border-zinc-800 bg-surface p-6">
        <div>
          <label htmlFor="settings-email" className="mb-1 block text-xs font-medium text-zinc-400">
            Email
          </label>
          <input
            id="settings-email"
            disabled
            value={user?.email || ""}
            className="w-full rounded-lg border border-zinc-800 bg-canvas/60 px-3 py-2 text-sm text-zinc-500"
          />
        </div>

        <div>
          <label htmlFor="settings-name" className="mb-1 block text-xs font-medium text-zinc-300">
            Full Name
          </label>
          <input
            id="settings-name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white"
          />
        </div>

        <div>
          <label htmlFor="settings-tz" className="mb-1 block text-xs font-medium text-zinc-300">
            Default Timezone
          </label>
          <select
            id="settings-tz"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white"
          >
            <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
            <option value="UTC">UTC</option>
            <option value="America/New_York">America/New_York</option>
            <option value="America/Los_Angeles">America/Los_Angeles</option>
            <option value="Europe/London">Europe/London</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-indigo-500 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save Settings"}
        </button>
      </form>
    </div>
  );
}
