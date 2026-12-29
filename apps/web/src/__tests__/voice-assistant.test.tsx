import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VoiceAssistant } from "@/components/voice/VoiceAssistant";
import type { TextToSpeechProvider } from "@/components/voice/tts";
import { api } from "@/lib/api";
import type { Proposal } from "@/lib/types";

class FakeMediaRecorder {
  static isTypeSupported = vi.fn(() => true);
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm";
  ondataavailable: ((e: BlobEvent) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;

  start() {
    this.state = "recording";
  }

  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["fake-audio-bytes"], { type: this.mimeType }) } as BlobEvent);
    this.onstop?.();
  }
}

function createMockStream() {
  const stopTrack = vi.fn();
  const stream = {
    getTracks: () => [{ stop: stopTrack }],
  } as unknown as MediaStream;
  return { stream, stopTrack };
}

function createMockTTS(): TextToSpeechProvider & {
  speakMock: ReturnType<typeof vi.fn>;
  stopMock: ReturnType<typeof vi.fn>;
} {
  const speakMock = vi.fn((_text: string, cbs?: { onStart?: () => void }) => {
    cbs?.onStart?.();
    return true;
  });
  const stopMock = vi.fn();
  return {
    isSupported: () => true,
    speak: speakMock,
    pause: vi.fn(),
    resume: vi.fn(),
    stop: stopMock,
    speakMock,
    stopMock,
  };
}

const mockProposal: Proposal = {
  id: "prop-voice-1",
  conversation_id: "conv-voice-1",
  conversation_title: "Voice: Finish docs",
  extraction_run_id: "run-voice-1",
  source_segment_id: "seg-1",
  item_type: "task",
  title: "Complete project documentation",
  description: null,
  owner_type: "user",
  owner_name: "Aarav",
  speaker_name: "Aarav",
  due_at: "2026-12-11T10:30:00Z",
  original_date_phrase: "tomorrow at 4 PM",
  timezone: "Asia/Kolkata",
  date_needs_review: false,
  priority: "high",
  priority_rationale: null,
  confidence: 0.96,
  evidence_quote: "I need to complete my project documentation tomorrow at 4 PM.",
  ambiguity_notes: null,
  approval_status: "pending",
  created_at: "2026-12-10T05:00:00Z",
  updated_at: "2026-12-10T05:00:00Z",
};

describe("VoiceAssistant", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    // Minimal canvas 2D mock for jsdom
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    (window as unknown as { MediaRecorder: unknown }).MediaRecorder = FakeMediaRecorder;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders IDLE state and handles microphone permission denial cleanly", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error("Denied"), { name: "NotAllowedError" })),
      },
    });

    const tts = createMockTTS();
    render(<VoiceAssistant userTimezone="Asia/Kolkata" ttsProvider={tts} />);

    expect(screen.getByTestId("voice-state-badge")).toHaveTextContent("Ready");

    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Microphone permission was denied/i);
    expect(screen.getByTestId("voice-state-badge")).toHaveTextContent("Error");
  });

  it("supports recording, cancel with track cleanup, stop, transcription, orchestrator response, proposal approval, and TTS stop", async () => {
    const { stream, stopTrack } = createMockStream();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(stream),
      },
    });

    vi.spyOn(api, "transcribeVoice").mockResolvedValue({
      transcript: "I need to complete my project documentation tomorrow at 4 PM.",
      language: "en",
      provider: "google_gemini",
      model_name: "gemini-3.5-flash-lite",
      mime_type: "audio/webm",
      byte_size: 16,
      duration_seconds: 2.0,
      is_empty: false,
    });

    vi.spyOn(api, "sendVoiceTurn").mockResolvedValue({
      conversation_id: "conv-voice-1",
      extraction_run_id: "run-voice-1",
      assistant_reply: "Added Complete project documentation for tomorrow at 4 PM.",
      needs_clarification: false,
      clarification_questions: [],
      proposals: [{ ...mockProposal, approval_status: "approved" }],
      created_tasks: [
        {
          id: "task-voice-1",
          title: "Complete project documentation",
          description: null,
          task_type: "task",
          status: "todo",
          priority: "high",
          due_at: "2026-12-11T10:30:00Z",
          original_date_phrase: "tomorrow at 4 PM",
          timezone: "Asia/Kolkata",
          owner_name: "Aarav",
          source_conversation_id: "conv-voice-1",
          source_segment_id: "seg-1",
          source_extracted_item_id: "prop-voice-1",
          evidence_quote: "I need to complete my project documentation tomorrow at 4 PM.",
          completed_at: null,
          created_at: "2026-12-10T05:00:00Z",
          updated_at: "2026-12-10T05:00:00Z",
        },
      ],
    });

    const tts = createMockTTS();
    render(<VoiceAssistant userTimezone="Asia/Kolkata" ttsProvider={tts} />);

    // Start recording then Cancel -> stops media track and returns to IDLE
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    await waitFor(() => expect(screen.getByTestId("voice-state-badge")).toHaveTextContent("Listening"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel recording" }));
    await waitFor(() => expect(screen.getByTestId("voice-state-badge")).toHaveTextContent("Ready"));
    expect(stopTrack).toHaveBeenCalled();

    // Start recording -> Stop -> Auto-transcribes & auto-saves task immediately
    fireEvent.click(screen.getByRole("button", { name: "Start recording" }));
    await waitFor(() => expect(screen.getByTestId("voice-state-badge")).toHaveTextContent("Listening"));

    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));

    const matches = await screen.findAllByText(/Added Complete project documentation for tomorrow at 4 PM/i);
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText("Complete project documentation")).toBeInTheDocument();
    expect(tts.speakMock).toHaveBeenCalledTimes(1);

    // Stop speech playback
    fireEvent.click(screen.getByRole("button", { name: "Stop speech" }));
    expect(tts.stopMock).toHaveBeenCalled();
  });
});
