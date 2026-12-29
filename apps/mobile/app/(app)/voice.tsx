import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  AudioModule,
  createAudioPlayer,
  RecordingPresets,
  useAudioRecorder,
  type AudioPlayer,
} from "expo-audio";
import { File, Paths } from "expo-file-system";

import { ApiError } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";
import type { VoiceTurnHistoryMessage, VoiceTurnResponse } from "../../src/types/lifeos";
import { SinglePlaybackController, type PlaybackState } from "../../src/voice/playbackController";

type VoicePhase =
  | "IDLE"
  | "REQUESTING_PERMISSION"
  | "RECORDING"
  | "TRANSCRIBING"
  | "PROCESSING"
  | "SPEAKING"
  | "ERROR";

export default function VoiceScreen() {
  const { api, user } = useAuth();
  const timeZone = user?.timezone || "Asia/Kolkata";

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const controllerRef = useRef<SinglePlaybackController>(new SinglePlaybackController());
  const busyRef = useRef(false);
  const startedAtRef = useRef<number | null>(null);

  const [phase, setPhase] = useState<VoicePhase>("IDLE");
  const [playbackState, setPlaybackState] = useState<PlaybackState>("idle");
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [transcript, setTranscript] = useState("");
  const [typedInput, setTypedInput] = useState("");
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [history, setHistory] = useState<VoiceTurnHistoryMessage[]>([]);
  const [lastTurn, setLastTurn] = useState<VoiceTurnResponse | null>(null);

  useEffect(() => {
    const controller = controllerRef.current;
    const unsub = controller.subscribe((next) => {
      setPlaybackState(next);
      if (next === "playing") setPhase("SPEAKING");
      if (next === "idle" || next === "stopped") {
        setPhase((prev) => (prev === "SPEAKING" ? "IDLE" : prev));
      }
    });
    return () => {
      unsub();
      void controller.stop();
    };
  }, []);

  async function playAssistantSpeech(text: string, responseId: string) {
    if (!voiceOutputEnabled || !text.trim()) return;
    await controllerRef.current.play(responseId, async () => {
      const buffer = await api.speakVoice(text);
      const bytes = new Uint8Array(buffer);
      const tempFile = new File(Paths.cache, `lifeos-reply-${Date.now()}.mp3`);
      tempFile.create({ overwrite: true });
      tempFile.write(bytes);

      const player: AudioPlayer = createAudioPlayer({ uri: tempFile.uri });
      return {
        play: () => {
          player.play();
        },
        stopAndRelease: () => {
          try {
            player.pause();
            player.remove();
          } catch {
            // Best effort cleanup
          }
          try {
            if (tempFile.exists) tempFile.delete();
          } catch {
            // Ignore temp cleanup failure
          }
        },
      };
    });
  }

  async function submitTranscript(text: string) {
    const cleaned = text.trim();
    if (!cleaned || busyRef.current) return;

    busyRef.current = true;
    setError(null);
    setTranscript(cleaned);
    setPhase("PROCESSING");

    try {
      const res = await api.sendVoiceTurn({
        transcript: cleaned,
        conversation_id: conversationId,
        recorded_at: new Date().toISOString(),
        source_timezone: timeZone,
        history: history.slice(-10),
        auto_approve: true,
      });

      setConversationId(res.conversation_id);
      setLastTurn(res);
      setHistory((prev) => [
        ...prev,
        { role: "user", text: cleaned },
        { role: "assistant", text: res.assistant_reply },
      ]);
      setPhase("IDLE");

      if (voiceOutputEnabled && res.assistant_reply) {
        await playAssistantSpeech(res.assistant_reply, res.extraction_run_id);
      }
    } catch (err) {
      setPhase("ERROR");
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to process voice command right now."
      );
    } finally {
      busyRef.current = false;
    }
  }

  async function handleMicPress() {
    setError(null);

    // Second tap stops recording and uploads audio
    if (phase === "RECORDING") {
      setPhase("TRANSCRIBING");
      try {
        await recorder.stop();
        const uri = recorder.uri;
        const durationSeconds = startedAtRef.current
          ? Math.max(0.1, (Date.now() - startedAtRef.current) / 1000)
          : undefined;
        startedAtRef.current = null;

        if (!uri) {
          throw new Error("No audio was captured. Please try speaking again.");
        }

        const stt = await api.transcribeVoiceAudio(uri, {
          mimeType: "audio/m4a",
          filename: "voice.m4a",
          language: "en",
          durationSeconds,
        });

        if (stt.is_empty || !stt.transcript.trim()) {
          setPhase("IDLE");
          setError("Didn't catch anything. Tap the mic and speak clearly.");
          return;
        }

        await submitTranscript(stt.transcript);
      } catch (err) {
        setPhase("ERROR");
        setError(
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Recording or transcription failed."
        );
      }
      return;
    }

    // Stop active speech if user taps mic while assistant is speaking
    if (phase === "SPEAKING") {
      await controllerRef.current.stop();
    }

    if (busyRef.current || phase === "TRANSCRIBING" || phase === "PROCESSING") {
      return;
    }

    // First tap requests permission and starts recording
    setPhase("REQUESTING_PERMISSION");
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setPhase("ERROR");
        setError("Microphone permission denied. You can enable it in Settings or type below.");
        return;
      }

      await recorder.prepareToRecordAsync();
      recorder.record();
      startedAtRef.current = Date.now();
      setPhase("RECORDING");
    } catch (err) {
      setPhase("ERROR");
      setError(
        err instanceof Error ? err.message : "Could not start microphone recording."
      );
    }
  }

  async function handleCancelRecording() {
    if (phase !== "RECORDING") return;
    try {
      await recorder.stop();
    } catch {
      // Ignore stop error on cancel
    }
    startedAtRef.current = null;
    setPhase("IDLE");
    setError(null);
  }

  const pendingProposals = lastTurn?.proposals.filter((p) => p.approval_status === "pending") ?? [];

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.statusRow}>
          <Text style={styles.phaseBadge}>{phase.replace("_", " ")}</Text>
          <Pressable
            onPress={() => {
              const next = !voiceOutputEnabled;
              setVoiceOutputEnabled(next);
              if (!next) void controllerRef.current.stop();
            }}
            style={styles.toggleBtn}
          >
            <Text style={styles.toggleText}>
              Voice output: {voiceOutputEnabled ? "ON" : "OFF"}
            </Text>
          </Pressable>
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {transcript ? (
          <View style={styles.card}>
            <Text style={styles.cardLabel}>YOUR TRANSCRIPT</Text>
            <Text style={styles.cardText}>{transcript}</Text>
          </View>
        ) : null}

        {lastTurn && (
          <View style={styles.replyCard}>
            <View style={styles.replyHeader}>
              <Text style={styles.replyLabel}>LIFEOS ASSISTANT</Text>
              {playbackState === "playing" && (
                <Pressable onPress={() => void controllerRef.current.stop()} style={styles.stopBtn}>
                  <Text style={styles.stopText}>Stop audio</Text>
                </Pressable>
              )}
            </View>
            <Text style={styles.replyText}>{lastTurn.assistant_reply}</Text>

            {lastTurn.clarification_questions.length > 0 && (
              <View style={styles.subBox}>
                <Text style={styles.subLabel}>Follow-up needed</Text>
                {lastTurn.clarification_questions.map((q, i) => (
                  <Text key={i} style={styles.subItem}>
                    • {q}
                  </Text>
                ))}
              </View>
            )}

            {lastTurn.created_tasks.length > 0 && (
              <View style={styles.subBox}>
                <Text style={styles.savedLabel}>
                  Confirmed &amp; Saved ({lastTurn.created_tasks.length})
                </Text>
                {lastTurn.created_tasks.map((t) => (
                  <Text key={t.id} style={styles.subItem}>
                    ✓ {t.title}
                  </Text>
                ))}
              </View>
            )}

            {lastTurn.updated_tasks.length > 0 && (
              <View style={styles.subBox}>
                <Text style={styles.savedLabel}>
                  Updated ({lastTurn.updated_tasks.length})
                </Text>
                {lastTurn.updated_tasks.map((t) => (
                  <Text key={t.id} style={styles.subItem}>
                    ↻ {t.title} ({t.status})
                  </Text>
                ))}
              </View>
            )}

            {pendingProposals.length > 0 && (
              <View style={styles.subBox}>
                <Text style={styles.pendingLabel}>
                  Pending Confirmation — Not Saved Yet ({pendingProposals.length})
                </Text>
                {pendingProposals.map((p) => (
                  <Text key={p.id} style={styles.subItem}>
                    ⏳ [{p.item_type}] {p.title}
                  </Text>
                ))}
              </View>
            )}
          </View>
        )}

        {/* Text fallback for quiet places or denied mic permission */}
        <View style={styles.textRow}>
          <TextInput
            style={styles.textInput}
            value={typedInput}
            onChangeText={setTypedInput}
            placeholder="Or type a command..."
            placeholderTextColor="#71717a"
          />
          <Pressable
            disabled={!typedInput.trim() || phase === "PROCESSING" || phase === "TRANSCRIBING"}
            onPress={() => {
              const val = typedInput;
              setTypedInput("");
              void submitTranscript(val);
            }}
            style={[
              styles.sendBtn,
              (!typedInput.trim() || phase === "PROCESSING" || phase === "TRANSCRIBING") && {
                opacity: 0.5,
              },
            ]}
          >
            <Text style={styles.sendText}>Send</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Bottom one-handed tap-to-talk control dock */}
      <View style={styles.dock}>
        {phase === "RECORDING" && (
          <Pressable onPress={() => void handleCancelRecording()} style={styles.cancelBtn}>
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        )}

        <Pressable
          onPress={() => void handleMicPress()}
          disabled={phase === "TRANSCRIBING" || phase === "PROCESSING" || phase === "REQUESTING_PERMISSION"}
          style={[
            styles.micButton,
            phase === "RECORDING" && styles.micRecording,
            (phase === "TRANSCRIBING" || phase === "PROCESSING") && styles.micBusy,
          ]}
        >
          {phase === "TRANSCRIBING" || phase === "PROCESSING" || phase === "REQUESTING_PERMISSION" ? (
            <ActivityIndicator size="large" color="#ffffff" />
          ) : (
            <Text style={styles.micLabel}>
              {phase === "RECORDING" ? "Stop" : "Tap"}
            </Text>
          )}
        </Pressable>

        <Text style={styles.hintText}>
          {phase === "RECORDING"
            ? "Listening... tap again to send"
            : phase === "TRANSCRIBING"
              ? "Transcribing audio..."
              : phase === "PROCESSING"
                ? "Thinking..."
                : "Tap-to-talk only (never always-listening)"}
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#09090b" },
  scroll: { padding: 14, gap: 12, flexGrow: 1 },
  statusRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  phaseBadge: {
    color: "#a5b4fc",
    backgroundColor: "#1e1b4b",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 11,
    fontWeight: "700",
  },
  toggleBtn: {
    borderWidth: 1,
    borderColor: "#3f3f46",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  toggleText: { color: "#d4d4d8", fontSize: 12 },
  errorBox: {
    backgroundColor: "#450a0a",
    borderColor: "#dc2626",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  errorText: { color: "#fca5a5", fontSize: 13 },
  card: {
    backgroundColor: "#18181b",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#27272a",
    padding: 14,
  },
  cardLabel: { color: "#71717a", fontSize: 11, fontWeight: "700", marginBottom: 4 },
  cardText: { color: "#f4f4f5", fontSize: 14, lineHeight: 20 },
  replyCard: {
    backgroundColor: "#1e1b4b",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#4338ca",
    padding: 14,
    gap: 8,
  },
  replyHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  replyLabel: { color: "#a5b4fc", fontSize: 11, fontWeight: "700" },
  stopBtn: { backgroundColor: "#7f1d1d", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  stopText: { color: "#fca5a5", fontSize: 11, fontWeight: "600" },
  replyText: { color: "#ffffff", fontSize: 14, lineHeight: 21 },
  subBox: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#312e81",
    gap: 4,
  },
  subLabel: { color: "#c7d2fe", fontSize: 12, fontWeight: "700" },
  savedLabel: { color: "#6ee7b7", fontSize: 12, fontWeight: "700" },
  pendingLabel: { color: "#fcd34d", fontSize: 12, fontWeight: "700" },
  subItem: { color: "#f4f4f5", fontSize: 13 },
  textRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  textInput: {
    flex: 1,
    backgroundColor: "#18181b",
    borderWidth: 1,
    borderColor: "#3f3f46",
    borderRadius: 10,
    color: "#ffffff",
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  sendBtn: {
    backgroundColor: "#4f46e5",
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  sendText: { color: "#ffffff", fontSize: 14, fontWeight: "600" },
  dock: {
    alignItems: "center",
    paddingVertical: 18,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: "#27272a",
    backgroundColor: "#18181b",
    gap: 10,
  },
  micButton: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: "#6366f1",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 4,
    borderColor: "#312e81",
  },
  micRecording: { backgroundColor: "#dc2626", borderColor: "#7f1d1d" },
  micBusy: { opacity: 0.7 },
  micLabel: { color: "#ffffff", fontSize: 18, fontWeight: "700" },
  cancelBtn: {
    borderWidth: 1,
    borderColor: "#7f1d1d",
    backgroundColor: "#450a0a",
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  cancelText: { color: "#fca5a5", fontSize: 13, fontWeight: "600" },
  hintText: { color: "#a1a1aa", fontSize: 12 },
});
