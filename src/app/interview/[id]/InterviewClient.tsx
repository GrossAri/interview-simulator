"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LIMIT_MS, useAnswerRecorder, WARN_MS, type MicResult, type Recording } from "./useAnswerRecorder";

type Question = { turnId: string; position: number; total: number; questionText: string; answered: boolean };

// loading: waiting for the question · fetchingAudio / speaking: the interviewer's voice · blocked: autoplay blocked
// recording: the user is answering · uploading: saving the answer · saved: answer saved (F3.2 stops here)
// repeat: nothing was transcribed, answer again · uploadError: saving failed, the recording is kept for Try again
// micError: no microphone or recording failed · error: getting the question failed. Never faked.
type Phase =
  | "loading"
  | "fetchingAudio"
  | "speaking"
  | "blocked"
  | "recording"
  | "uploading"
  | "saved"
  | "repeat"
  | "uploadError"
  | "micError"
  | "error";

async function errorFrom(res: Response): Promise<{ error: string; code?: string }> {
  const body = await res.json().catch(() => null);
  return { error: body?.error ?? `Request failed (${res.status}).`, code: body?.code };
}

const MIC_MESSAGES: Record<Exclude<MicResult, "ok">, string> = {
  blocked:
    "The microphone is blocked. Allow the microphone for this site (click the icon at the left of the address bar), then click Try again.",
  missing: "No microphone was found. Plug one in or turn it on, then click Try again.",
  error: "The microphone could not be started. It may be in use by another app. Fix it, then click Try again.",
};

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function InterviewClient({ interviewId }: { interviewId: string }) {
  const [question, setQuestion] = useState<Question | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const audio = useRef<HTMLAudioElement | null>(null);
  const audioUrl = useRef<string | null>(null);
  const started = useRef(false);
  const pending = useRef<Recording | null>(null); // the recorded answer until it is saved
  const finishing = useRef(false); // Done and the 3:00 limit must not both finish the turn

  const finishRef = useRef<() => void>(() => {});
  const recorder = useAnswerRecorder(() => finishRef.current());
  const { prepareMic, start: startRecording, stop: stopRecording, release: releaseMic } = recorder;

  const releaseAudio = useCallback(() => {
    audio.current?.pause();
    audio.current = null;
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = null;
  }, []);

  // The question has finished playing: start recording at once (second 0 = end of the question).
  const startAnswer = useCallback(() => {
    try {
      startRecording();
      finishing.current = false;
      setPhase("recording");
    } catch {
      setError(MIC_MESSAGES.error);
      setPhase("micError");
    }
  }, [startRecording]);

  const play = useCallback(async () => {
    if (!audio.current) return;
    try {
      await audio.current.play();
      setPhase("speaking");
    } catch (e) {
      // Safari and others block sound until the user clicks on this page.
      if (e instanceof DOMException && e.name === "NotAllowedError") setPhase("blocked");
      else {
        setError("The question could not be played aloud.");
        setPhase("error");
      }
    }
  }, []);

  // Get the microphone first, then the spoken question. Fetched once as a blob and played from memory:
  // pointing <audio src> at the route would let the browser make several (logged) TTS calls.
  const ask = useCallback(
    async (q: Question) => {
      setError(null);
      const mic = await prepareMic();
      if (mic !== "ok") {
        setError(MIC_MESSAGES[mic]);
        setPhase("micError");
        return;
      }
      // Already fetched (Answer again, or Try again after a mic problem): replay from memory, no new TTS call.
      if (audio.current) {
        audio.current.currentTime = 0;
        await play();
        return;
      }
      setPhase("fetchingAudio");
      const res = await fetch(`/api/turns/${q.turnId}/speech`).catch(() => null);
      if (!res?.ok) {
        setError(res ? (await errorFrom(res)).error : "Connection lost while getting the interviewer's voice.");
        setPhase("error");
        return;
      }
      audioUrl.current = URL.createObjectURL(await res.blob());
      const el = new Audio(audioUrl.current);
      el.onended = startAnswer;
      audio.current = el;
      await play();
    },
    [play, prepareMic, startAnswer],
  );

  const load = useCallback(async () => {
    setPhase("loading");
    setError(null);
    const res = await fetch(`/api/interviews/${interviewId}/question`, { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      setError(res ? (await errorFrom(res)).error : "Connection lost while getting the question.");
      setPhase("error");
      return;
    }
    const q: Question = await res.json();
    setQuestion(q);
    if (q.answered) {
      setPhase("saved");
      return;
    }
    await ask(q);
  }, [ask, interviewId]);

  // Send the recording. The server stores it, transcribes it and saves the turn; only its "saved" counts.
  const upload = useCallback(async () => {
    const rec = pending.current;
    if (!question || !rec) return;
    setPhase("uploading");
    setError(null);
    const ext = rec.blob.type.includes("mp4") ? "mp4" : "webm";
    const form = new FormData();
    form.append("audio", rec.blob, `answer.${ext}`);
    form.append("recording_ms", String(rec.recordingMs));
    const res = await fetch(`/api/turns/${question.turnId}/answer`, { method: "POST", body: form }).catch(
      () => null,
    );
    if (!res) {
      setError("Connection lost while saving your answer. Check your internet connection.");
      setPhase("uploadError");
      return;
    }
    if (!res.ok) {
      const { error: message, code } = await errorFrom(res);
      if (code === "nothing_transcribed") {
        pending.current = null;
        setPhase("repeat");
        return;
      }
      setError(message);
      setPhase("uploadError");
      return;
    }
    pending.current = null;
    releaseMic();
    releaseAudio();
    setPhase("saved");
  }, [question, releaseMic, releaseAudio]);

  // Done answering, or 3:00 reached (I6). Only these end a turn (I2).
  const finish = useCallback(async () => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      pending.current = await stopRecording();
    } catch (e) {
      setError(`Your answer could not be recorded (${e instanceof Error ? e.message : String(e)}). Please answer again.`);
      setPhase("micError");
      return;
    }
    await upload();
  }, [stopRecording, upload]);

  useEffect(() => {
    finishRef.current = finish;
  }, [finish]);

  useEffect(() => {
    // The ref keeps React's development double-run from asking twice.
    if (!started.current) {
      started.current = true;
      load();
    }
  }, [load]);

  useEffect(() => releaseAudio, [releaseAudio]);

  const speaker =
    phase === "speaking"
      ? "Interviewer is speaking"
      : phase === "recording"
        ? "You are answering"
        : phase === "blocked" || phase === "fetchingAudio" || phase === "loading"
          ? "Interviewer"
          : "";
  const dot =
    phase === "speaking"
      ? "animate-pulse bg-blue-500"
      : phase === "recording"
        ? "animate-pulse bg-red-500"
        : "bg-zinc-300 dark:bg-zinc-600";
  const warn = recorder.elapsedMs >= WARN_MS;

  return (
    <div className="mt-6 flex flex-col gap-6">
      {speaker && (
        <div className="flex items-center gap-3" aria-live="polite">
          <span className={`h-3 w-3 rounded-full ${dot}`} />
          <span className="font-medium">{speaker}</span>
        </div>
      )}

      <section className="rounded-lg border p-6">
        {question ? (
          <>
            <p className="text-sm text-zinc-500 dark:text-zinc-300">
              Question {question.position} of {question.total}
            </p>
            <p className="mt-2 text-xl">{question.questionText}</p>
          </>
        ) : (
          phase === "loading" && (
            <p className="text-zinc-500 dark:text-zinc-300">The interviewer is preparing the first question…</p>
          )
        )}
      </section>

      {phase === "blocked" && (
        <div>
          <p className="text-zinc-700 dark:text-zinc-200">Your browser held back the sound. Click to hear the question.</p>
          <button onClick={play} className="mt-2 rounded-md bg-black px-5 py-2 text-white dark:bg-white dark:text-black">
            Play question
          </button>
        </div>
      )}

      {phase === "recording" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <span
              className={`font-mono text-lg tabular-nums ${warn ? "text-amber-700 dark:text-amber-300" : "text-zinc-800 dark:text-zinc-100"}`}
              aria-label="Time used"
            >
              {clock(recorder.elapsedMs)} / {clock(LIMIT_MS)}
            </span>
            <button
              onClick={finish}
              className="rounded-md bg-black px-6 py-2 font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
            >
              Done answering
            </button>
            <button
              onClick={() => setShowTranscript((s) => !s)}
              className="rounded-md border px-4 py-2 text-zinc-800 dark:text-zinc-100"
            >
              {showTranscript ? "Hide transcript" : "Show transcript"}
            </button>
          </div>
          {warn && (
            <p
              role="alert"
              className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
            >
              30 seconds left. Wrap up your answer. It will be saved automatically at 3:00.
            </p>
          )}
          {showTranscript && (
            <section className="rounded-lg border p-4" aria-label="Live transcript">
              <p className="text-sm text-zinc-500 dark:text-zinc-300">Live transcript (on screen only)</p>
              {recorder.liveUnavailable ? (
                <p className="mt-2 text-zinc-700 dark:text-zinc-200">
                  The live transcript is not available in this browser right now. Your answer is still being recorded.
                </p>
              ) : (
                <p className="mt-2 min-h-12 whitespace-pre-wrap text-zinc-900 dark:text-zinc-50">
                  {recorder.finalText}{" "}
                  <span className="text-zinc-500 dark:text-zinc-400">{recorder.interimText}</span>
                  {!recorder.finalText && !recorder.interimText && (
                    <span className="text-zinc-500 dark:text-zinc-400">Start speaking…</span>
                  )}
                </p>
              )}
            </section>
          )}
        </div>
      )}

      {phase === "uploading" && <p className="text-zinc-700 dark:text-zinc-200">Saving your answer…</p>}

      {phase === "saved" && (
        <p className="font-medium text-green-700 dark:text-green-300" role="status">
          Answer saved ✓
        </p>
      )}

      {phase === "repeat" && (
        <div
          role="alert"
          className="rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
        >
          <p>We couldn&apos;t hear an answer. Please answer again. The question will play once more first.</p>
          <button
            onClick={() => question && ask(question)}
            className="mt-2 rounded-md border border-amber-500 px-4 py-1"
          >
            Answer again
          </button>
        </div>
      )}

      {(phase === "error" || phase === "uploadError" || phase === "micError") && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-700 dark:bg-red-950 dark:text-red-200"
        >
          <p>{error}</p>
          <button
            onClick={() => (phase === "uploadError" ? upload() : question ? ask(question) : load())}
            className="mt-2 rounded-md border border-red-400 px-4 py-1"
          >
            Try again
          </button>
        </div>
      )}
    </div>
  );
}
