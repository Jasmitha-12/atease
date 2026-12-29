import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import CalendarPage from "@/app/calendar/page";
import { api } from "@/lib/api";

vi.mock("@/components/AuthProvider", () => ({
  useAuth: () => ({
    user: {
      id: "u1",
      email: "jas@example.com",
      full_name: "Jas",
      timezone: "Asia/Kolkata",
      created_at: "2026-12-01T00:00:00Z",
    },
    loading: false,
  }),
}));

describe("CalendarPage", () => {
  it("renders events and task deadlines distinctly and switches between Month and Agenda views", async () => {
    const todayIso = new Date().toISOString();
    vi.spyOn(api, "listGoogleCalendars").mockResolvedValue([
      { id: "primary", summary: "jas@example.com", primary: true, time_zone: "Asia/Kolkata", access_role: "owner", background_color: "#4f46e5" },
    ]);
    vi.spyOn(api, "getUnifiedCalendar").mockResolvedValue({
      events: [
        {
          id: "ev-1",
          source: "google_calendar",
          calendar_id: "primary",
          calendar_name: "jas@example.com",
          google_event_id: "gev-1",
          title: "Project Review Sync",
          description: "Quarterly check-in",
          location: "Room 302",
          category: "meeting",
          start_at: todayIso,
          end_at: todayIso,
          is_all_day: false,
          timezone: "Asia/Kolkata",
          status: "confirmed",
          recurrence_rule: null,
          recurring_event_id: null,
          html_link: "https://calendar.google.com/event?eid=1",
          last_synced_at: todayIso,
          created_at: todayIso,
          updated_at: todayIso,
        },
      ],
      task_deadlines: [
        {
          id: "task-1",
          title: "Submit assignment",
          description: null,
          task_type: "deadline",
          status: "todo",
          priority: "high",
          due_at: todayIso,
          original_date_phrase: "today",
          timezone: "Asia/Kolkata",
          owner_name: "Jas",
          source_conversation_id: null,
          source_segment_id: null,
          source_extracted_item_id: null,
          evidence_quote: null,
          completed_at: null,
          created_at: todayIso,
          updated_at: todayIso,
        },
      ],
      last_sync: null,
    });

    render(<CalendarPage />);

    expect(await screen.findByText(/Project Review Sync/)).toBeInTheDocument();
    expect(screen.getByText(/Submit assignment/)).toBeInTheDocument();

    // Switch to Agenda view
    fireEvent.click(screen.getByRole("button", { name: /^agenda$/i }));
    await waitFor(() => {
      expect(screen.getByText("Event")).toBeInTheDocument();
      expect(screen.getByText("Task")).toBeInTheDocument();
    });

    // Open event details panel
    fireEvent.click(screen.getByText("Project Review Sync"));
    expect(await screen.findByText("Calendar Event")).toBeInTheDocument();
    expect(screen.getByText("Room 302")).toBeInTheDocument();
  });
});
