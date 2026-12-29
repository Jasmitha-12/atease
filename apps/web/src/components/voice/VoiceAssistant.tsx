"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock, Send, Trash2 } from "lucide-react";

import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { Proposal, TaskItem, VoiceState, VoiceTurnHistoryMessage } from "@/lib/types";
import { AssistantResponse } from "./AssistantResponse";
import { TranscriptPreview } from "./TranscriptPreview";
import { defaultTTSProvider, type TextToSpeechProvider } from "./tts";
import { VoiceControls } from "./VoiceControls";
import { VoiceConversation } from "./VoiceConversation";
import { VoiceOrb } from "./VoiceOrb";

interface VoiceAssistantProps {
  userTimezone: string;
  onTasksChanged?: () => void;
  ttsProvider?: TextToSpeechProvider;
}

const MIME_CANDIDATES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/ogg;codecs=opus",
  "audio/mp4",
];

function selectSupportedMimeType(): string | undefined {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") {
    return undefined;
  }
  if (typeof window.MediaRecorder.isTypeSupported !== "function") {
    return undefined;
  }
  return MIME_CANDIDATES.find((mime) => window.MediaRecorder.isTypeSupported(mime));
}

export function VoiceAssistant({
  userTimezone,
  onTasksChanged,
  ttsProvider = defaultTTSProvider,
}: VoiceAssistantProps) {
  const [state, setState] = useState<VoiceState>("IDLE");
  const [volume, setVolume] = useState(0);
  const [frequencyBins, setFrequencyBins] = useState<number[]>([]);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Kept only for retry if a network/Gemini error happens mid-turn
  const [retryTranscript, setRetryTranscript] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [history, setHistory] = useState<VoiceTurnHistoryMessage[]>([]);
  const [latestReply, setLatestReply] = useState<string | null>(null);
  const [clarifications, setClarifications] = useState<string[]>([]);
  const [addedTasks, setAddedTasks] = useState<TaskItem[]>([]);
  const [pendingProposals, setPendingProposals] = useState<Proposal[]>([]);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);

  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [ttsNotice, setTtsNotice] = useState<string | null>(null);

  const [showTextFallback, setShowTextFallback] = useState(false);
  const [textDraft, setTextDraft] = useState("");

  // Mutable media refs for deterministic cleanup
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number | null>(null);
  const timerIntervalRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);
  const cancelledRef = useRef<boolean>(false);

  const cleanupMediaResources = useCallback(() => {
    if (meterRafRef.current !== null) {
      window.cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    setVolume(0);
    setFrequencyBins([]);
  }, []);

  useEffect(() => {
    return () => {
      cancelledRef.current = true;
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore stop errors on unmount
        }
      }
      cleanupMediaResources();
      ttsProvider.stop();
    };
  }, [cleanupMediaResources, ttsProvider]);

  const stopSpeech = useCallback(() => {
    ttsProvider.stop();
    setIsSpeaking(false);
    setIsPaused(false);
    setState((prev) => (prev === "SPEAKING" ? "IDLE" : prev));
  }, [ttsProvider]);

  const speakText = useCallback(
    (text: string, responseId?: string) => {
      setTtsNotice(null);
      if (!ttsProvider.isSupported()) {
        setTtsNotice("Browser speech playback is unavailable; response shown as text.");
        return;
      }
      const started = ttsProvider.speak(
        text,
        {
          onStart: () => {
            setIsSpeaking(true);
            setIsPaused(false);
            setState("SPEAKING");
          },
          onEnd: () => {
            setIsSpeaking(false);
            setIsPaused(false);
            setState((prev) => (prev === "SPEAKING" ? "IDLE" : prev));
          },
          onError: (msg) => {
            setTtsNotice(msg);
            setIsSpeaking(false);
            setIsPaused(false);
          },
        },
        responseId
      );
      if (!started && !responseId) {
        setTtsNotice("Voice playback could not start; response shown as text.");
      }
    },
    [ttsProvider]
  );

  const submitTranscriptToOrchestrator = useCallback(
    async (transcriptText: string) => {
      const cleaned = transcriptText.trim();
      if (!cleaned) return;

      stopSpeech();
      setErrorMessage(null);
      setState("PROCESSING");

      try {
        const res = await api.sendVoiceTurn({
          transcript: cleaned,
          conversation_id: conversationId,
          recorded_at: new Date().toISOString(),
          source_timezone: userTimezone,
          history,
          auto_approve: true,
        });

        setConversationId(res.conversation_id);
        setRetryTranscript(null);
        setTextDraft("");
        setLatestReply(res.assistant_reply);
        setClarifications(res.clarification_questions);

        if (res.created_tasks && res.created_tasks.length > 0) {
          setAddedTasks((prev) => [...res.created_tasks, ...prev]);
          onTasksChanged?.();
        }

        const stillPending = res.proposals.filter((p) => p.approval_status === "pending");
        if (stillPending.length > 0) {
          setPendingProposals((prev) => [...stillPending, ...prev]);
        }

        setHistory((prev) => [
          ...prev,
          { role: "user", text: cleaned },
          { role: "assistant", text: res.assistant_reply },
        ]);

        setState("IDLE");
        if (ttsEnabled) {
          speakText(res.assistant_reply, res.extraction_run_id);
        }
      } catch (err) {
        setRetryTranscript(cleaned);
        setErrorMessage(err instanceof ApiError ? err.message : "LifeOS could not process your request.");
        setState("ERROR");
      }
    },
    [conversationId, history, onTasksChanged, speakText, stopSpeech, ttsEnabled, userTimezone]
  );

  const handleRecordingComplete = useCallback(
    async (mimeType: string, elapsedSeconds: number) => {
      const chunks = chunksRef.current;
      chunksRef.current = [];

      if (cancelledRef.current) {
        setState("IDLE");
        return;
      }

      const blob = new Blob(chunks, { type: mimeType || "audio/webm" });
      if (blob.size === 0) {
        setErrorMessage("Recording was empty. Tap the microphone and speak clearly.");
        setState("ERROR");
        return;
      }

      setState("TRANSCRIBING");
      setErrorMessage(null);

      try {
        const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
        const res = await api.transcribeVoice(blob, {
          language: "en",
          durationSeconds: Math.max(0.5, Number(elapsedSeconds.toFixed(1))),
          filename: `voice-turn.${ext}`,
        });

        if (res.is_empty || !res.transcript.trim()) {
          setErrorMessage("No speech was detected in the recording. Please try again.");
          setState("ERROR");
          return;
        }

        // Hands-free flow: immediately send to orchestrator and auto-save user's tasks
        await submitTranscriptToOrchestrator(res.transcript);
      } catch (err) {
        setErrorMessage(err instanceof ApiError ? err.message : "Audio transcription failed.");
        setState("ERROR");
      }
    },
    [submitTranscriptToOrchestrator]
  );

  const startRecording = useCallback(async () => {
    if (state === "RECORDING" || state === "REQUESTING_PERMISSION") return;

    stopSpeech();
    setErrorMessage(null);
    setRetryTranscript(null);
    cancelledRef.current = false;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function" ||
      typeof window.MediaRecorder === "undefined"
    ) {
      setErrorMessage(
        "Microphone recording is not supported in this browser. Use the text input fallback below."
      );
      setState("ERROR");
      return;
    }

    setState("REQUESTING_PERMISSION");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setErrorMessage("Microphone permission was denied. Allow microphone access in your browser settings or type instead.");
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        setErrorMessage("No microphone device was found. Connect a microphone or use text input.");
      } else {
        setErrorMessage("Unable to access microphone. Please check your device settings.");
      }
      setState("ERROR");
      return;
    }

    streamRef.current = stream;

    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        const audioCtx = new AudioCtx();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.75;
        source.connect(analyser);

        const timeData = new Uint8Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);

        const sampleVolume = () => {
          if (!audioCtxRef.current) return;
          analyser.getByteTimeDomainData(timeData);
          let sumSquares = 0;
          for (let i = 0; i < timeData.length; i++) {
            const normalized = (timeData[i] - 128) / 128;
            sumSquares += normalized * normalized;
          }
          const rms = Math.sqrt(sumSquares / timeData.length);
          setVolume(Math.min(1, rms * 2.8));

          analyser.getByteFrequencyData(freqData);
          const bins: number[] = [];
          for (let i = 0; i < freqData.length; i++) {
            bins.push(freqData[i] / 255);
          }
          setFrequencyBins(bins);

          meterRafRef.current = window.requestAnimationFrame(sampleVolume);
        };
        meterRafRef.current = window.requestAnimationFrame(sampleVolume);
      } catch {
        // Fallback gracefully if AudioContext cannot initialize
      }
    }

    const chosenMime = selectSupportedMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = chosenMime
        ? new window.MediaRecorder(stream, { mimeType: chosenMime })
        : new window.MediaRecorder(stream);
    } catch {
      cleanupMediaResources();
      setErrorMessage("Failed to initialize audio recorder for this browser.");
      setState("ERROR");
      return;
    }

    chunksRef.current = [];
    recorderRef.current = recorder;
    recordingStartRef.current = Date.now();
    setDurationSeconds(0);

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      cleanupMediaResources();
      setErrorMessage("Recording interrupted due to a microphone error.");
      setState("ERROR");
    };

    recorder.onstop = () => {
      const elapsed = (Date.now() - recordingStartRef.current) / 1000;
      const effectiveMime = recorder.mimeType || chosenMime || "audio/webm";
      cleanupMediaResources();
      void handleRecordingComplete(effectiveMime, elapsed);
    };

    recorder.start();
    setState("RECORDING");

    timerIntervalRef.current = window.setInterval(() => {
      setDurationSeconds(Math.floor((Date.now() - recordingStartRef.current) / 1000));
    }, 250);
  }, [cleanupMediaResources, handleRecordingComplete, state, stopSpeech]);

  const stopRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      cancelledRef.current = false;
      recorderRef.current.stop();
    }
  }, []);

  const cancelRecording = useCallback(() => {
    cancelledRef.current = true;
    chunksRef.current = [];
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    } else {
      cleanupMediaResources();
    }
    setDurationSeconds(0);
    setErrorMessage(null);
    setState("IDLE");
  }, [cleanupMediaResources]);

  const handleToggleRecording = useCallback(() => {
    if (state === "RECORDING") {
      stopRecording();
    } else {
      void startRecording();
    }
  }, [startRecording, state, stopRecording]);

  const handleUndoTask = useCallback(
    async (taskId: string) => {
      try {
        await api.deleteTask(taskId);
        setAddedTasks((prev) => prev.filter((t) => t.id !== taskId));
        onTasksChanged?.();
      } catch (err) {
        setErrorMessage(err instanceof ApiError ? err.message : "Failed to remove task.");
      }
    },
    [onTasksChanged]
  );

  const handleApproveProposal = useCallback(
    async (id: string) => {
      setBusyProposalId(id);
      try {
        const res = await api.approveProposal(id);
        setPendingProposals((prev) => prev.map((p) => (p.id === id ? res.proposal : p)));
        if (res.task) setAddedTasks((prev) => [res.task!, ...prev]);
        onTasksChanged?.();
      } catch (err) {
        setErrorMessage(err instanceof ApiError ? err.message : "Failed to approve proposal.");
      } finally {
        setBusyProposalId(null);
      }
    },
    [onTasksChanged]
  );

  const handleRejectProposal = useCallback(
    async (id: string) => {
      setBusyProposalId(id);
      try {
        const res = await api.rejectProposal(id);
        setPendingProposals((prev) => prev.map((p) => (p.id === id ? res.proposal : p)));
        onTasksChanged?.();
      } catch (err) {
        setErrorMessage(err instanceof ApiError ? err.message : "Failed to reject proposal.");
      } finally {
        setBusyProposalId(null);
      }
    },
    [onTasksChanged]
  );

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Main Voice Stage */}
      <section
        aria-label="Tap-to-talk voice assistant"
        className="space-y-5 rounded-2xl border border-zinc-800 bg-surface p-6 lg:col-span-8"
      >
        <div className="text-center">
          <h1 className="text-xl font-semibold tracking-tight text-white">LifeOS Voice</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Tap to speak. LifeOS transcribes, filters duplicates, adds your tasks, and speaks back what was added.
          </p>
        </div>

        <div className="flex flex-col items-center gap-3 py-4">
          <VoiceOrb state={state} volume={volume} frequencyBins={frequencyBins} />
          <VoiceControls
            state={state}
            durationSeconds={durationSeconds}
            ttsEnabled={ttsEnabled}
            showTextFallback={showTextFallback}
            onToggleRecording={handleToggleRecording}
            onCancelRecording={cancelRecording}
            onToggleTts={() => {
              if (ttsEnabled) stopSpeech();
              setTtsEnabled((v) => !v);
            }}
            onToggleTextFallback={() => setShowTextFallback((v) => !v)}
          />
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-sm text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorMessage}</span>
          </div>
        )}

        {showTextFallback && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitTranscriptToOrchestrator(textDraft);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              aria-label="Type a message to LifeOS"
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              placeholder="e.g., I have a meeting tomorrow at 5 PM and need to finish my report by Friday..."
              disabled={state === "PROCESSING"}
              className="flex-1 rounded-lg border border-zinc-700 bg-canvas px-3 py-2 text-sm text-white focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={state === "PROCESSING" || !textDraft.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-400 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>
        )}

        {retryTranscript !== null && (
          <TranscriptPreview
            transcript={retryTranscript}
            onChange={setRetryTranscript}
            onConfirmSend={() => void submitTranscriptToOrchestrator(retryTranscript)}
            onDiscard={() => {
              setRetryTranscript(null);
              setErrorMessage(null);
              setState("IDLE");
            }}
            disabled={state === "PROCESSING"}
          />
        )}

        {latestReply && (
          <AssistantResponse
            reply={latestReply}
            clarificationQuestions={clarifications}
            proposals={pendingProposals}
            userTimezone={userTimezone}
            isSpeaking={isSpeaking}
            isPaused={isPaused}
            ttsSupported={ttsProvider.isSupported()}
            ttsNotice={ttsNotice}
            onPlaySpeech={() => speakText(latestReply)}
            onPauseSpeech={() => {
              ttsProvider.pause();
              setIsPaused(true);
            }}
            onResumeSpeech={() => {
              ttsProvider.resume();
              setIsPaused(false);
            }}
            onStopSpeech={stopSpeech}
            onApproveProposal={handleApproveProposal}
            onRejectProposal={handleRejectProposal}
            busyProposalId={busyProposalId}
          />
        )}

        {/* Instant pop-up of tasks added this session */}
        {addedTasks.length > 0 && (
          <div className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                Added to Your List ({addedTasks.length})
              </div>
              <Link href="/tasks" className="text-xs font-medium text-indigo-400 hover:text-indigo-300">
                View all tasks
              </Link>
            </div>
            <ul className="space-y-2">
              {addedTasks.map((task) => (
                <li
                  key={task.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-canvas px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-white">{task.title}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-zinc-400">
                      <span className="capitalize">{task.task_type.replace("_", " ")}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {formatDateTime(task.due_at, userTimezone)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${task.title}`}
                    onClick={() => void handleUndoTask(task.id)}
                    className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Dedicated History Column */}
      <aside className="space-y-4 lg:col-span-4">
        <div className="rounded-2xl border border-zinc-800 bg-surface p-4">
          <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Voice History
          </div>
          {history.length === 0 ? (
            <p className="text-xs text-zinc-500">
              Your spoken messages and LifeOS replies for this session will appear here.
            </p>
          ) : (
            <VoiceConversation messages={history} />
          )}
        </div>
      </aside>
    </div>
  );
}
