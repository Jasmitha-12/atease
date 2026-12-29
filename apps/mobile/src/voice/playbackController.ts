export type PlaybackState = "idle" | "loading" | "playing" | "stopped" | "error";

export interface AudioHandle {
  play(): Promise<void> | void;
  stopAndRelease(): Promise<void> | void;
}

/**
 * Single-playback controller that guarantees at most one spoken assistant
 * response plays at any time. Starting a new response always stops and
 * releases the previous AudioHandle first, and duplicate responseIds are ignored.
 */
export class SinglePlaybackController {
  private activeToken = 0;
  private activeHandle: AudioHandle | null = null;
  private lastPlayedId: string | null = null;
  private state: PlaybackState = "idle";
  private listeners = new Set<(state: PlaybackState) => void>();

  getState(): PlaybackState {
    return this.state;
  }

  subscribe(listener: (state: PlaybackState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private setState(next: PlaybackState) {
    this.state = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  private async releaseActiveHandle(): Promise<void> {
    const prev = this.activeHandle;
    this.activeHandle = null;
    if (prev) {
      try {
        await prev.stopAndRelease();
      } catch {
        // Best-effort cleanup
      }
    }
  }

  async stop(): Promise<void> {
    this.activeToken += 1;
    await this.releaseActiveHandle();
    this.setState("stopped");
  }

  async play(
    responseId: string,
    createHandle: () => Promise<AudioHandle>
  ): Promise<"played" | "skipped_duplicate" | "cancelled" | "error"> {
    if (responseId && responseId === this.lastPlayedId && this.state === "playing") {
      return "skipped_duplicate";
    }

    // Reserve token synchronously BEFORE any await so concurrent stop()/play() always cancels us
    const myToken = ++this.activeToken;
    this.lastPlayedId = responseId;
    await this.releaseActiveHandle();
    if (myToken !== this.activeToken) {
      return "cancelled";
    }
    this.setState("loading");

    try {
      const handle = await createHandle();
      if (myToken !== this.activeToken) {
        // Superseded while loading -> release immediately without playing
        await handle.stopAndRelease();
        return "cancelled";
      }
      this.activeHandle = handle;
      this.setState("playing");
      await handle.play();
      if (myToken === this.activeToken) {
        this.setState("idle");
      }
      return "played";
    } catch {
      if (myToken === this.activeToken) {
        this.activeHandle = null;
        this.setState("error");
      }
      return "error";
    }
  }
}
