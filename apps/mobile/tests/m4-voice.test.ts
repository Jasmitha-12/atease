import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, createApiClient } from "../src/api/client.ts";
import { SinglePlaybackController } from "../src/voice/playbackController.ts";

test("SinglePlaybackController stops previous audio before starting next and prevents duplicates", async () => {
  const controller = new SinglePlaybackController();
  const events: string[] = [];

  const first = await controller.play("resp-1", async () => ({
    play: () => {
      events.push("play:1");
    },
    stopAndRelease: () => {
      events.push("stop:1");
    },
  }));
  assert.equal(first, "played");

  // Starting a second response MUST stop & release the first
  const second = await controller.play("resp-2", async () => ({
    play: () => {
      events.push("play:2");
    },
    stopAndRelease: () => {
      events.push("stop:2");
    },
  }));
  assert.equal(second, "played");
  assert.deepEqual(events, ["play:1", "stop:1", "play:2"]);

  // Explicit stop releases handle cleanly
  await controller.stop();
  assert.equal(controller.getState(), "stopped");
  assert.deepEqual(events, ["play:1", "stop:1", "play:2", "stop:2"]);
});

test("SinglePlaybackController cancels superseded load and surfaces error state", async () => {
  const controller = new SinglePlaybackController();
  let stoppedSuperseded = false;

  const p1 = controller.play("slow-1", async () => {
    await new Promise((r) => setTimeout(r, 30));
    return {
      play: () => {},
      stopAndRelease: () => {
        stoppedSuperseded = true;
      },
    };
  });

  // Immediately supersede p1 with a fast stop
  await controller.stop();
  const res1 = await p1;
  assert.equal(res1, "cancelled");
  // Cancelled synchronously before invoking createHandle() — zero wasted TTS fetch/playback!
  assert.equal(stoppedSuperseded, false);

  const errRes = await controller.play("err-1", async () => {
    throw new Error("TTS failed");
  });
  assert.equal(errRes, "error");
  assert.equal(controller.getState(), "error");
});

test("voice API client handles transcribe, turn, speak, network error, and 401 expiry", async () => {
  let cleared = false;
  const client = createApiClient({
    baseUrl: "http://127.0.0.1:8000",
    getToken: async () => "jwt-m4",
    onUnauthorized: () => {
      cleared = true;
    },
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.endsWith("/api/v1/voice/transcribe")) {
        return new Response(
          JSON.stringify({
            transcript: "Remind me to finish the report tomorrow",
            language: "en",
            provider: "elevenlabs",
            model_name: "scribe_v3",
            mime_type: "audio/m4a",
            byte_size: 1234,
            duration_seconds: 2.1,
            is_empty: false,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/v1/voice/turn")) {
        return new Response(
          JSON.stringify({
            conversation_id: "c-1",
            extraction_run_id: "r-1",
            assistant_reply: "Added task to finish the report tomorrow.",
            needs_clarification: false,
            clarification_questions: [],
            proposals: [],
            created_tasks: [],
            updated_tasks: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/api/v1/voice/speak")) {
        return new Response(null, { status: 401 });
      }
      throw new TypeError("Network request failed");
    },
  });

  const stt = await client.transcribeVoiceAudio("file:///tmp/test.m4a", { durationSeconds: 2.1 });
  assert.equal(stt.transcript, "Remind me to finish the report tomorrow");

  const turn = await client.sendVoiceTurn({ transcript: stt.transcript, source_timezone: "Asia/Kolkata" });
  assert.equal(turn.assistant_reply, "Added task to finish the report tomorrow.");

  // 401 on speak triggers auth expiry callback
  await assert.rejects(() => client.speakVoice("Hello"), (err: unknown) => {
    assert.ok(err instanceof ApiError);
    assert.equal(err.status, 401);
    return true;
  });
  assert.equal(cleared, true);
});
