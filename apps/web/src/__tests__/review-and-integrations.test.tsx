import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProposalCard } from "@/components/ProposalCard";
import IntegrationsPage from "@/app/integrations/page";
import { api } from "@/lib/api";
import type { Proposal } from "@/lib/types";

const sampleProposal: Proposal = {
  id: "prop-1",
  conversation_id: "conv-1",
  conversation_title: "Sprint Planning",
  extraction_run_id: "run-1",
  source_segment_id: "seg-1",
  item_type: "task",
  title: "Finish API schema validation",
  description: null,
  owner_type: "user",
  owner_name: "Arjun",
  speaker_name: "Arjun",
  due_at: "2026-12-06T10:30:00Z",
  original_date_phrase: "tomorrow at 4pm",
  timezone: "Asia/Kolkata",
  date_needs_review: false,
  priority: "high",
  priority_rationale: null,
  confidence: 0.94,
  evidence_quote: "I will finish the API schema validation tomorrow at 4pm.",
  ambiguity_notes: null,
  approval_status: "pending",
  created_at: "2026-12-05T10:00:00Z",
  updated_at: "2026-12-05T10:00:00Z",
};

describe("ProposalCard", () => {
  it("renders supporting evidence quote, owner, and triggers approve/reject/edit", async () => {
    const onSaveEdit = vi.fn().mockResolvedValue(undefined);
    const onApprove = vi.fn().mockResolvedValue(undefined);
    const onReject = vi.fn().mockResolvedValue(undefined);

    render(
      <ProposalCard
        proposal={sampleProposal}
        userTimezone="Asia/Kolkata"
        onSaveEdit={onSaveEdit}
        onApprove={onApprove}
        onReject={onReject}
      />
    );

    expect(screen.getByText(/I will finish the API schema validation tomorrow at 4pm\./)).toBeInTheDocument();
    expect(screen.getByText("Owner: You")).toBeInTheDocument();
    expect(screen.getByText(/94% confidence/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Edit/i }));
    const titleInput = screen.getByLabelText("Title") as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "Finalize API schema validation" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(onSaveEdit).toHaveBeenCalledWith(
        "prop-1",
        expect.objectContaining({ title: "Finalize API schema validation" })
      );
    });

    fireEvent.click(screen.getByRole("button", { name: /Approve & Create Task/i }));
    await waitFor(() => expect(onApprove).toHaveBeenCalledWith("prop-1"));

    fireEvent.click(screen.getByRole("button", { name: /Reject/i }));
    await waitFor(() => expect(onReject).toHaveBeenCalledWith("prop-1"));
  });

  it("warns clearly when a proposal belongs to another person", () => {
    render(
      <ProposalCard
        proposal={{ ...sampleProposal, owner_type: "other", owner_name: "Rohan" }}
        userTimezone="Asia/Kolkata"
        onSaveEdit={vi.fn()}
        onApprove={vi.fn()}
        onReject={vi.fn()}
      />
    );

    expect(screen.getByText("Owner: Rohan")).toBeInTheDocument();
    expect(screen.getByText(/appears to belong to Rohan/i)).toBeInTheDocument();
  });
});

describe("IntegrationsPage", () => {
  it("renders truthful Not configured and Unavailable states without faking connectivity", async () => {
    vi.spyOn(api, "listIntegrations").mockResolvedValue([
      {
        provider: "manual_import",
        display_name: "Manual Transcript Import",
        category: "Conversation Capture",
        status: "available",
        description: "Paste transcripts.",
        phase: "Phase 1",
        details: "Active.",
      },
      {
        provider: "wispr_flow",
        display_name: "Wispr Flow",
        category: "Conversation Capture",
        status: "not_configured",
        description: "Automated capture.",
        phase: "Phase 6",
        details: "Not configured.",
      },
      {
        provider: "push_notifications",
        display_name: "Push & Messaging Reminders",
        category: "Notifications",
        status: "unavailable",
        description: "Reminders.",
        phase: "Phase 3",
        details: "Planned for Phase 3.",
      },
    ]);
    vi.spyOn(api, "getGoogleCalendarStatus").mockResolvedValue({
      provider: "google_calendar",
      configured: true,
      status: "ready_to_connect",
      connected_email: null,
      primary_calendar_summary: null,
      scopes: [],
      last_checked_at: null,
      last_error: null,
    });

    render(<IntegrationsPage />);

    expect(await screen.findByText("Wispr Flow")).toBeInTheDocument();
    expect(screen.getByText("Not configured")).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByText("Available")).toBeInTheDocument();
    expect(screen.getByTestId("gcal-status-badge")).toHaveTextContent("Ready to connect");
    expect(screen.getByRole("button", { name: /Connect Google Calendar/i })).toBeInTheDocument();
  });
});
