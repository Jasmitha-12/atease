import { afterEach, describe, expect, it, vi } from "vitest";

import { ElevenLabsTTSProvider, type TextToSpeechProvider } from "@/components/voice/tts";
import { api } from "@/lib/api";

class MockAudioElement {
  static instances: MockAudioElement[] = [];
  src = "";
  onplay: (() => void) | null = null;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.src = url;
    MockAudioElement.instances.push(this);
  }

  async play() {
    this.onplay?.();
  }

  pause() {}

  removeAttribute(attr: string) {
    if (attr === "src") {
      // Simulate browsers firing error if onerror wasn't detached!
      if (this.onerror) {
        this.onerror();
      }
      this.src = "";
    }
  }
}

describe("ElevenLabsTTSProvider (duplicate voice fix)", () => {
  afterEach(() => {
    MockAudioElement.instances = [];
    vi.restoreAllMocks();
  });

  it("plays ElevenLabs ONCE and NEVER triggers fallback on cleanup or onended", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = MockAudioElement;
    URL.createObjectURL = vi.fn(() => "blob:mock-audio");
    URL.revokeObjectURL = vi.fn();

    vi.spyOn(api, "speakVoice").mockResolvedValue(new Blob(["mp3"], { type: "audio/mpeg" }));

    const fallback: TextToSpeechProvider = {
      isSupported: () => true,
      speak: vi.fn(() => true),
      pause: vi.fn(),
      resume: vi.fn(),
      stop: vi.fn(),
    };

    const provider = new ElevenLabsTTSProvider(fallback);
    const onStart = vi.fn();
    const onEnd = vi.fn();

    expect(provider.speak("Hello from LifeOS", { onStart, onEnd }, "resp-1")).toBe(true);
    // Duplicate responseId is ignored
    expect(provider.speak("Hello from LifeOS", { onStart, onEnd }, "resp-1")).toBe(false);

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(MockAudioElement.instances).toHaveLength(1);
    expect(onStart).toHaveBeenCalledTimes(1);

    // Finish playback -> triggers cleanupAudio() -> removeAttribute("src")
    MockAudioElement.instances[0].onended?.();

    expect(onEnd).toHaveBeenCalledTimes(1);
    expect(fallback.speak).not.toHaveBeenCalled();
  });

  it("falls back ONLY when ElevenLabs fails before playback begins", async () => {
    (globalThis as unknown as { Audio: unknown }).Audio = MockAudioElement;
    vi.spyOn(api, "speakVoice").mockRejectedValue(new Error("502 Bad Gateway"));

    const fallback: TextToSpeechProvider = {
      isSupported: () => true,
      speak: vi.fn(() => true),
      pause: vi.fn(),
      resume: vi.fn(),
      stop: vi.fn(),
    };

    const provider = new ElevenLabsTTSProvider(fallback);
    provider.speak("Fallback test", {}, "resp-2");

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(fallback.speak).toHaveBeenCalledTimes(1);
  });
});
