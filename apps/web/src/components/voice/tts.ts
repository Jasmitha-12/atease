import { api } from "@/lib/api";

export type PlaybackState = "idle" | "loading" | "playing" | "paused" | "stopped" | "error";

export interface TextToSpeechCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
  onStateChange?: (state: PlaybackState) => void;
}

export interface TextToSpeechProvider {
  isSupported(): boolean;
  speak(text: string, callbacks?: TextToSpeechCallbacks, responseId?: string): boolean;
  pause(): void;
  resume(): void;
  stop(): void;
}

/**
 * Browser-native Web Speech API TTS fallback.
 */
export class BrowserSpeechSynthesisProvider implements TextToSpeechProvider {
  private activeToken = 0;

  isSupported(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof window.speechSynthesis !== "undefined" &&
      typeof window.SpeechSynthesisUtterance !== "undefined"
    );
  }

  speak(text: string, callbacks?: TextToSpeechCallbacks): boolean {
    const cleaned = text.trim();
    if (!cleaned || !this.isSupported()) {
      callbacks?.onStateChange?.("error");
      return false;
    }

    const token = ++this.activeToken;
    try {
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(cleaned);
      utterance.lang = "en-IN";
      utterance.rate = 1.02;
      utterance.pitch = 1.0;

      utterance.onstart = () => {
        if (token === this.activeToken) {
          callbacks?.onStateChange?.("playing");
          callbacks?.onStart?.();
        }
      };
      utterance.onend = () => {
        if (token === this.activeToken) {
          this.activeToken += 1;
          callbacks?.onStateChange?.("idle");
          callbacks?.onEnd?.();
        }
      };
      utterance.onerror = (event) => {
        if (token === this.activeToken) {
          const reason = (event as SpeechSynthesisErrorEvent).error || "speech_error";
          this.activeToken += 1;
          if (reason !== "interrupted" && reason !== "canceled") {
            callbacks?.onStateChange?.("error");
            callbacks?.onError?.(`Voice playback unavailable (${reason}).`);
          } else {
            callbacks?.onStateChange?.("stopped");
          }
          callbacks?.onEnd?.();
        }
      };

      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      callbacks?.onStateChange?.("error");
      callbacks?.onError?.("Browser speech synthesis failed.");
      callbacks?.onEnd?.();
      return false;
    }
  }

  pause(): void {
    if (this.isSupported()) {
      window.speechSynthesis.pause();
    }
  }

  resume(): void {
    if (this.isSupported()) {
      window.speechSynthesis.resume();
    }
  }

  stop(): void {
    this.activeToken += 1;
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
  }
}

/**
 * Single authoritative audio playback controller backed by ElevenLabs TTS
 * (ELEVENLABS_API_KEY remains strictly server-side).
 *
 * Guarantees:
 * - At most ONE spoken playback per responseId.
 * - Detaches media event listeners BEFORE clearing audio.src so cleanup never fires onerror.
 * - Marks a response completed/playing BEFORE teardown so browser speechSynthesis fallback
 *   can NEVER replay after a successful ElevenLabs playback.
 * - Aborts any in-flight HTTP fetch when interrupted or replaced by a new response.
 */
export class ElevenLabsTTSProvider implements TextToSpeechProvider {
  private activeToken = 0;
  private audioEl: HTMLAudioElement | null = null;
  private objectUrl: string | null = null;
  private abortController: AbortController | null = null;
  private spokenResponseIds = new Set<string>();
  private fallback: TextToSpeechProvider;

  constructor(fallback: TextToSpeechProvider = new BrowserSpeechSynthesisProvider()) {
    this.fallback = fallback;
  }

  isSupported(): boolean {
    return typeof window !== "undefined" && typeof Audio !== "undefined";
  }

  private cleanupAudio(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.audioEl) {
      // CRITICAL: detach handlers BEFORE pausing/clearing src so setting src=""
      // never fires a spurious MEDIA_ERR_SRC_NOT_SUPPORTED onerror event!
      this.audioEl.onplay = null;
      this.audioEl.onended = null;
      this.audioEl.onerror = null;
      try {
        this.audioEl.pause();
      } catch {
        // Ignore pause errors
      }
      this.audioEl.removeAttribute("src");
      this.audioEl = null;
    }
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  speak(text: string, callbacks?: TextToSpeechCallbacks, responseId?: string): boolean {
    const cleaned = text.trim();
    if (!cleaned || !this.isSupported()) {
      return false;
    }

    // Duplicate responseId guard (protects against React Strict Mode & rerenders)
    if (responseId && this.spokenResponseIds.has(responseId)) {
      return false;
    }
    if (responseId) {
      this.spokenResponseIds.add(responseId);
    }

    const token = ++this.activeToken;
    this.cleanupAudio();
    this.fallback.stop();

    const controller = new AbortController();
    this.abortController = controller;
    callbacks?.onStateChange?.("loading");

    let elevenLabsStarted = false;

    void (async () => {
      try {
        const blob = await api.speakVoice(cleaned, controller.signal);
        if (token !== this.activeToken || controller.signal.aborted) return;

        const url = URL.createObjectURL(blob);
        this.objectUrl = url;
        const audio = new Audio(url);
        this.audioEl = audio;

        audio.onplay = () => {
          if (token === this.activeToken) {
            elevenLabsStarted = true;
            callbacks?.onStateChange?.("playing");
            callbacks?.onStart?.();
          }
        };
        audio.onended = () => {
          if (token === this.activeToken) {
            // Advance token first so no trailing event can trigger fallback
            this.activeToken += 1;
            this.cleanupAudio();
            callbacks?.onStateChange?.("idle");
            callbacks?.onEnd?.();
          }
        };
        audio.onerror = () => {
          if (token !== this.activeToken) return;
          // NEVER run fallback if ElevenLabs already started playing
          this.activeToken += 1;
          this.cleanupAudio();
          if (elevenLabsStarted) {
            callbacks?.onStateChange?.("error");
            callbacks?.onError?.("Audio playback interrupted.");
            callbacks?.onEnd?.();
            return;
          }
          const started = this.fallback.speak(cleaned, callbacks);
          if (!started) {
            callbacks?.onStateChange?.("error");
            callbacks?.onError?.("Voice playback unavailable; response shown as text.");
            callbacks?.onEnd?.();
          }
        };

        await audio.play();
      } catch (err) {
        if (token !== this.activeToken || controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;

        // Only fall back when ElevenLabs genuinely failed BEFORE playback began
        if (!elevenLabsStarted) {
          const started = this.fallback.speak(cleaned, callbacks);
          if (!started) {
            callbacks?.onStateChange?.("error");
            callbacks?.onError?.("Voice playback unavailable; response shown as text.");
            callbacks?.onEnd?.();
          }
        }
      }
    })();

    return true;
  }

  pause(): void {
    if (this.audioEl) {
      this.audioEl.pause();
    } else {
      this.fallback.pause();
    }
  }

  resume(): void {
    if (this.audioEl) {
      void this.audioEl.play().catch(() => {});
    } else {
      this.fallback.resume();
    }
  }

  stop(): void {
    this.activeToken += 1;
    this.cleanupAudio();
    this.fallback.stop();
  }
}

export const defaultTTSProvider: TextToSpeechProvider = new ElevenLabsTTSProvider();
