"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { InterviewerTile, SelfTile } from "./CallTiles";
import {
  LIMIT_MS,
  useAnswerRecorder,
  WARN_MS,
  type MicResult,
  type Recording,
} from "./useAnswerRecorder";

type Question = {
  turnId: string;
  position: number;
  kind: "question" | "follow_up";
  questionNumber: number; // which main question this turn belongs to
  followUp: number; // 0 for a main question, else 1 or 2
  total: number;
  questionText: string;
};
type QuestionReply = ({ done: false } & Question) | { done: true; status: string };

// The spoken question starts with no silence, and the first ~0.5 s was lost while the sound output woke up.
// Playing through Web Audio keeps the output running from LEAD_IN_S before the first word.
const LEAD_IN_S = 0.3;

// loading: getting the current question (page load) · thinking: the interviewer makes the next turn after an answer
// fetchingAudio / speaking: the interviewer's voice · blocked: autoplay blocked · recording: the user is answering
// uploading: saving the answer · repeat: nothing was transcribed, answer again · micError: no microphone
// failed: a step failed, with its own Try again · ending: End interview in progress · ended: the interview is over.
// Never faked: "ended" only after the server says so.
type Phase =
  | "loading"
  | "thinking"
  | "fetchingAudio"
  | "speaking"
  | "blocked"
  | "recording"
  | "uploading"
  | "repeat"
  | "micError"
  | "failed"
  | "ending"
  | "ended"
  | "interviewFailed"; // the AI failed twice: the server saved the interview as failed (no Try again)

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

// I4 timing of one turn change, in performance.now() ms. Logged to the console with response_ms.
type Timing = { done: number; saved?: number; question?: number; speech?: number };

// debug: staff debug interview (localhost): no microphone and no voice; answers are typed (src/lib/debug.ts).
export default function InterviewClient({ interviewId, debug = false }: { interviewId: string; debug?: boolean }) {
  const [debugText, setDebugText] = useState("");
  const debugTextRef = useRef("");
  useEffect(() => {
    debugTextRef.current = debugText;
  }, [debugText]);
  const [question, setQuestion] = useState<Question | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(true);
  const [savedTranscript, setSavedTranscript] = useState<string | null>(null); // the answer just saved
  const [endedStatus, setEndedStatus] = useState<string | null>(null);
  const retry = useRef<() => void>(() => {}); // what Try again does for the current failure
  const audioCtx = useRef<AudioContext | null>(null); // one for the whole interview
  const questionAudio = useRef<AudioBuffer | null>(null); // this turn's voice, decoded once, replayed from memory
  const source = useRef<AudioBufferSourceNode | null>(null); // the playback in progress
  const current = useRef<Question | null>(null);
  const started = useRef(false);
  const pending = useRef<Recording | null>(null); // the recorded answer until it is saved
  const finishing = useRef(false); // Done and the 3:00 limit must not both finish the turn
  const ended = useRef(false); // End interview clicked (or the interview finished): ignore late replies
  const uploadInFlight = useRef<Promise<void> | null>(null);
  const timing = useRef<Timing | null>(null); // set on Done answering, cleared once measured or on a failure
  // ask and upload are declared after the callbacks that retry them.
  const askRef = useRef<(q: Question) => void>(() => {});
  const uploadRef = useRef<() => void>(() => {});
  const endRef = useRef<() => void>(() => {});
  const getQuestionRef = useRef<(after: "load" | "answer") => void>(() => {});

  const speakAnalyser = useRef<AnalyserNode | null>(null); // the interviewer's voice, for the avatar ring
  const transcriptBox = useRef<HTMLDivElement>(null);

  const finishRef = useRef<() => void>(() => {});
  const recorder = useAnswerRecorder(() => finishRef.current());
  const { prepareMic, start: startRecording, stop: stopRecording, release: releaseMic } = recorder;

  const fail = useCallback((message: string, again: () => void, p: Phase = "failed") => {
    timing.current = null; // a turn with a failure gets no response_ms (it would measure the failure, not I4)
    retry.current = again;
    setError(message);
    setPhase(p);
  }, []);

  // A failed reply from the server: final when the server saved the interview as failed, otherwise Try again.
  const failFrom = useCallback(
    async (res: Response, again: () => void) => {
      const { error: message, code } = await errorFrom(res);
      if (code === "interview_failed") {
        ended.current = true; // ignore anything still in flight
        fail(message, () => {}, "interviewFailed");
      } else fail(message, again);
    },
    [fail],
  );

  const stopPlayback = useCallback(() => {
    const src = source.current;
    source.current = null; // set first, so its onended does not start a recording
    try {
      src?.stop();
    } catch {}
  }, []);

  const releaseAudio = useCallback(() => {
    stopPlayback();
    audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
    questionAudio.current = null;
  }, [stopPlayback]);

  const getAudioCtx = useCallback(() => {
    if (!audioCtx.current) {
      const w = window as unknown as { webkitAudioContext?: typeof AudioContext };
      audioCtx.current = new (window.AudioContext ?? w.webkitAudioContext!)();
    }
    return audioCtx.current;
  }, []);

  // I4: the interviewer starts speaking now. Save how long it took after Done answering, once per turn.
  const measure = useCallback((q: Question, speakingAt: number) => {
    const t = timing.current;
    timing.current = null;
    if (!t || q.position === 1) return;
    const responseMs = Math.round(speakingAt - t.done);
    const part = (a?: number, b?: number) => (a !== undefined && b !== undefined ? `${Math.round(b - a)} ms` : "?");
    console.info(
      `[I4] response_ms=${responseMs} (limit 5000) · upload + transcription ${part(t.done, t.saved)}` +
        ` · next-question call ${part(t.saved, t.question)} · TTS fetch + decode ${part(t.question, t.speech)}` +
        ` · playback start incl. ${LEAD_IN_S * 1000} ms lead-in ${part(t.speech, speakingAt)}`,
    );
    fetch(`/api/turns/${q.turnId}/response-time`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ response_ms: responseMs }),
    })
      .then(async (res) => {
        if (!res.ok) console.warn("[I4] response_ms not saved:", (await errorFrom(res)).error);
      })
      .catch(() => console.warn("[I4] response_ms not saved: connection lost"));
  }, []);

  // The question has finished playing: start recording at once (second 0 = end of the question).
  const startAnswer = useCallback(() => {
    if (ended.current) return;
    try {
      startRecording();
      finishing.current = false;
      setPhase("recording");
    } catch {
      const q = current.current;
      fail(MIC_MESSAGES.error, () => q && askRef.current(q), "micError");
    }
  }, [startRecording, fail]);

  // Play this turn's question from the start. Recording starts when it ends (onended).
  const play = useCallback(async () => {
    const buffer = questionAudio.current;
    const q = current.current;
    if (!buffer || !q || ended.current) return;
    const ctx = getAudioCtx();
    if (ctx.state !== "running") {
      // Without a click on this page, some browsers keep sound off; resume() then never settles.
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 500))]);
    }
    if (ctx.state !== "running") {
      setPhase("blocked");
      return;
    }
    stopPlayback();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (!speakAnalyser.current || speakAnalyser.current.context !== ctx) {
      speakAnalyser.current = ctx.createAnalyser();
      speakAnalyser.current.fftSize = 1024;
      speakAnalyser.current.connect(ctx.destination);
    }
    src.connect(speakAnalyser.current);
    src.onended = () => {
      if (source.current !== src) return; // stopped on purpose, not finished
      source.current = null;
      startAnswer();
    };
    source.current = src;
    src.start(ctx.currentTime + LEAD_IN_S);
    setPhase("speaking");
    measure(q, performance.now() + LEAD_IN_S * 1000);
  }, [getAudioCtx, measure, startAnswer, stopPlayback]);

  // Get the microphone first, then the spoken question. Fetched once per turn and played from memory: every
  // request to the speech route is a separate (logged) TTS call.
  const ask = useCallback(
    async (q: Question) => {
      setError(null);
      if (debug) {
        // Debug: no voice, no microphone. The question is on screen; type the answer.
        finishing.current = false;
        setDebugText("");
        setPhase("recording");
        return;
      }
      const mic = await prepareMic();
      if (ended.current) return;
      if (mic !== "ok") {
        fail(MIC_MESSAGES[mic], () => askRef.current(q), "micError");
        return;
      }
      // Already fetched (Answer again, or Try again after a mic problem): replay from memory, no new TTS call.
      if (questionAudio.current) {
        await play();
        return;
      }
      setPhase("fetchingAudio");
      const res = await fetch(`/api/turns/${q.turnId}/speech`).catch(() => null);
      if (ended.current) return;
      if (!res?.ok) {
        if (res) await failFrom(res, () => askRef.current(q));
        else fail("Connection lost while getting the interviewer's voice.", () => askRef.current(q));
        return;
      }
      try {
        questionAudio.current = await getAudioCtx().decodeAudioData(await res.arrayBuffer());
      } catch {
        fail("The question could not be played aloud.", () => askRef.current(q));
        return;
      }
      if (timing.current) timing.current.speech = performance.now();
      await play();
    },
    [debug, fail, failFrom, getAudioCtx, play, prepareMic],
  );

  // A new turn from the question route: show it and speak it, or show that the interview is over.
  const show = useCallback(
    async (reply: QuestionReply) => {
      if (reply.done) {
        ended.current = true;
        releaseMic();
        releaseAudio();
        setEndedStatus(reply.status);
        setPhase("ended");
        return;
      }
      stopPlayback();
      questionAudio.current = null; // a new turn: its own voice
      current.current = reply;
      setQuestion(reply);
      await ask(reply);
    },
    [ask, releaseAudio, releaseMic, stopPlayback],
  );

  // Get the current turn (page load) or the next one (after an answer is saved).
  const getQuestion = useCallback(
    async (after: "load" | "answer") => {
      setPhase(after === "load" ? "loading" : "thinking");
      setError(null);
      const res = await fetch(`/api/interviews/${interviewId}/question`, { method: "POST" }).catch(() => null);
      if (ended.current) return;
      if (!res?.ok) {
        if (res) await failFrom(res, () => getQuestionRef.current(after));
        else fail("Connection lost while getting the next question.", () => getQuestionRef.current(after));
        return;
      }
      if (timing.current) timing.current.question = performance.now();
      await show(await res.json());
    },
    [fail, failFrom, interviewId, show],
  );

  // Send the recording. The server stores it, transcribes it and saves the turn; only its "saved" counts.
  const sendAnswer = useCallback(async () => {
    const rec = pending.current;
    const q = current.current;
    if (!q || !rec) return;
    setPhase("uploading");
    setError(null);
    const ext = rec.blob.type.includes("mp4") ? "mp4" : "webm";
    const form = new FormData();
    if (debug) form.append("debug_text", debugTextRef.current);
    form.append("audio", rec.blob, `answer.${ext}`);
    form.append("recording_ms", String(rec.recordingMs));
    if (rec.speechStartMs !== null) form.append("speech_start_ms", String(rec.speechStartMs));
    if (rec.voice) form.append("voice", JSON.stringify(rec.voice));
    const res = await fetch(`/api/turns/${q.turnId}/answer`, { method: "POST", body: form }).catch(() => null);
    if (!res) {
      fail("Connection lost while saving your answer. Check your internet connection.", () => uploadRef.current());
      return;
    }
    if (!res.ok) {
      const { error: message, code } = await errorFrom(res);
      if (code === "nothing_transcribed") {
        pending.current = null;
        timing.current = null; // the same question is asked again: not an I4 turn change
        setPhase("repeat");
        return;
      }
      if (code === "interview_failed") {
        ended.current = true;
        fail(message, () => {}, "interviewFailed");
        return;
      }
      fail(message, () => uploadRef.current());
      return;
    }
    const body: { transcript?: string } | null = await res.json().catch(() => null);
    pending.current = null;
    if (timing.current) timing.current.saved = performance.now();
    setSavedTranscript(body?.transcript ?? null);
    // ask on as soon as the answer is saved (I4), unless End interview was clicked meanwhile.
    if (!ended.current) await getQuestion("answer");
  }, [debug, fail, getQuestion]);

  // Tracks the upload, so End interview can wait for an answer the user already finished.
  const upload = useCallback(async () => {
    const p = sendAnswer();
    uploadInFlight.current = p;
    try {
      await p;
    } finally {
      if (uploadInFlight.current === p) uploadInFlight.current = null;
    }
  }, [sendAnswer]);

  // Done answering, or 3:00 reached (I6). Only these end a turn (I2).
  const finish = useCallback(async () => {
    if (finishing.current || ended.current) return;
    finishing.current = true;
    timing.current = { done: performance.now() };
    audioCtx.current?.resume().catch(() => {}); // inside the click, so the next question may play (Safari)
    if (debug) {
      if (!debugTextRef.current.trim()) {
        finishing.current = false;
        return;
      }
      pending.current = { blob: new Blob([], { type: "audio/webm" }), recordingMs: 1, speechStartMs: null, voice: null };
      await upload();
      return;
    }
    try {
      pending.current = await stopRecording();
    } catch (e) {
      const q = current.current;
      fail(
        `Your answer could not be recorded (${e instanceof Error ? e.message : String(e)}). Please answer again.`,
        () => q && ask(q),
        "micError",
      );
      return;
    }
    await upload();
  }, [ask, debug, fail, stopRecording, upload]);

  useEffect(() => {
    finishRef.current = finish;
    askRef.current = ask;
    uploadRef.current = upload;
    getQuestionRef.current = getQuestion;
  }, [finish, ask, upload, getQuestion]);

  // End interview (I7). Answers already saved are kept; an answer still being recorded is dropped.
  // An answer being uploaded is waited for, since the user already clicked Done on it.
  const endNow = useCallback(async () => {
    ended.current = true;
    stopPlayback();
    setError(null);
    setPhase("ending");
    if (uploadInFlight.current) {
      await uploadInFlight.current.catch(() => {});
      setError(null);
      setPhase("ending");
    }
    releaseMic(); // stops a recording in progress without saving it
    const res = await fetch(`/api/interviews/${interviewId}/end`, { method: "POST" }).catch(() => null);
    if (!res?.ok) {
      fail(res ? (await errorFrom(res)).error : "Connection lost while ending the interview.", () => endRef.current());
      return;
    }
    const body: { status?: string } = await res.json().catch(() => ({}));
    releaseAudio();
    setEndedStatus(body.status ?? "ended_early");
    setPhase("ended");
  }, [fail, interviewId, releaseAudio, releaseMic, stopPlayback]);

  useEffect(() => {
    endRef.current = endNow;
  }, [endNow]);

  const endInterview = () => {
    const ok = window.confirm(
      "End the interview now? Answers already saved are kept. An answer you are giving right now is not saved.",
    );
    if (ok) endNow();
  };

  useEffect(() => {
    // The ref keeps React's development double-run from asking twice.
    if (!started.current) {
      started.current = true;
      getQuestion("load");
    }
  }, [getQuestion]);

  useEffect(() => releaseAudio, [releaseAudio]);

  // Keep the live transcript scrolled to its newest words.
  useEffect(() => {
    const box = transcriptBox.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [recorder.finalText, recorder.interimText]);

  const speaker =
    phase === "speaking"
      ? "Interviewer is speaking"
      : phase === "recording"
        ? "You are answering"
        : phase === "thinking"
          ? "Interviewer is thinking…"
          : phase === "blocked" || phase === "fetchingAudio" || phase === "loading"
            ? "Interviewer"
            : "";
  const dot =
    phase === "speaking"
      ? "animate-pulse bg-blue-500"
      : phase === "recording"
        ? "animate-pulse bg-red-500"
        : "bg-zinc-300 dark:bg-zinc-500";
  const warn = recorder.elapsedMs >= WARN_MS;

  if (phase === "ended") {
    return (
      <section className="mt-6 rounded-lg border p-6" role="status">
        <h2 className="text-xl font-semibold">
          {endedStatus === "completed" ? "Interview complete" : "Interview ended early"}
        </h2>
        <p className="mt-2 text-zinc-700 dark:text-zinc-200">
          Your saved answers are kept. Your feedback report is written now; it usually takes under a minute.
        </p>
        <Link
          href={`/report/${interviewId}`}
          className="mt-4 inline-block rounded-md bg-black px-5 py-2 font-medium text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200"
        >
          See your report
        </Link>
      </section>
    );
  }

  // The question appears as the interviewer starts saying it (captions), not before.
  const revealed = !!question && !["loading", "fetchingAudio", "thinking"].includes(phase);

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <KeyboardDone active={phase === "recording"} onDone={finish} />

      {/* The call: two tiles and a control bar. */}
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <InterviewerTile
            analyser={speakAnalyser}
            speaking={phase === "speaking"}
            thinking={phase === "thinking" || phase === "loading" || phase === "fetchingAudio"}
            caption={phase === "speaking" && question ? question.questionText : null}
          />
          <SelfTile level={recorder.level} recording={phase === "recording"} />
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border px-4 py-3">
          <span className="flex min-w-40 items-center gap-2 text-sm" aria-live="polite">
            <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
            {speaker || "\u00a0"}
          </span>
          {phase === "recording" && (
            <span
              className={`font-mono text-lg tabular-nums ${warn ? "text-amber-700 dark:text-amber-300" : ""}`}
              aria-label="Time used"
            >
              {clock(recorder.elapsedMs)} / {clock(LIMIT_MS)}
            </span>
          )}
          <button
            onClick={finish}
            disabled={phase !== "recording"}
            title="Shortcut: Space"
            className="rounded-full bg-green-600 px-6 py-2.5 font-semibold text-white shadow hover:bg-green-700 disabled:cursor-not-allowed disabled:bg-zinc-300 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-500"
          >
            Done answering <span className="ml-1 hidden text-xs font-normal opacity-80 sm:inline">(Space)</span>
          </button>
          <button
            onClick={endInterview}
            disabled={phase === "ending"}
            className="rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-red-700 disabled:opacity-50"
          >
            {phase === "ending" ? "Ending…" : "End interview"}
          </button>
        </div>

        {phase === "recording" && warn && (
          <p
            role="alert"
            className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
          >
            30 seconds left. Wrap up your answer. It will be saved automatically at 3:00.
          </p>
        )}

        {phase === "blocked" && (
          <div className="rounded-md border p-4">
            <p className="text-zinc-700 dark:text-zinc-200">Your browser held back the sound. Click to hear the question.</p>
            <button onClick={play} className="mt-2 rounded-md bg-black px-5 py-2 text-white dark:bg-white dark:text-black">
              Play question
            </button>
          </div>
        )}
        {phase === "uploading" && <p className="text-center text-zinc-700 dark:text-zinc-200">Saving your answer…</p>}
        {phase === "ending" && <p className="text-center text-zinc-700 dark:text-zinc-200">Ending the interview…</p>}

        {phase === "repeat" && (
          <div
            role="alert"
            className="rounded-md border border-amber-300 bg-amber-50 p-4 text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200"
          >
            <p>We couldn&apos;t hear an answer. Please answer again. The question will play once more first.</p>
            <button onClick={() => question && ask(question)} className="mt-2 rounded-md border border-amber-500 px-4 py-1">
              Answer again
            </button>
          </div>
        )}

        {phase === "interviewFailed" && (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-700 dark:bg-red-950 dark:text-red-200"
          >
            <p className="font-semibold">The interview could not continue.</p>
            <p className="mt-1">{error}</p>
            <Link href="/history" className="mt-2 inline-block underline">
              Go to History
            </Link>
          </div>
        )}

        {(phase === "failed" || phase === "micError") && (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900 dark:border-red-700 dark:bg-red-950 dark:text-red-200"
          >
            <p>{error}</p>
            <button onClick={() => retry.current()} className="mt-2 rounded-md border border-red-400 px-4 py-1">
              Try again
            </button>
          </div>
        )}
      </div>

      {/* Side panel: the question and the transcript. */}
      <aside className="flex flex-col gap-4">
        <section className="rounded-2xl border p-4">
          <p className="text-xs font-medium tracking-wide text-zinc-500 uppercase dark:text-zinc-300">
            {question
              ? `Question ${question.questionNumber} of ${question.total}${question.followUp > 0 ? ` · Follow-up ${question.followUp}` : ""}`
              : "Question"}
          </p>
          {question && (
            <div className="mt-2 flex gap-1" aria-hidden>
              {Array.from({ length: question.total }, (_, i) => (
                <span
                  key={i}
                  className={`h-1.5 flex-1 rounded-full ${i < question.questionNumber ? "bg-sky-500" : "bg-zinc-200 dark:bg-zinc-700"}`}
                />
              ))}
            </div>
          )}
          <p className="mt-3 text-lg leading-snug text-zinc-900 dark:text-zinc-50">
            {revealed
              ? question!.questionText
              : phase === "thinking"
                ? "The interviewer is thinking…"
                : "The interviewer is getting ready…"}
          </p>
        </section>

        {phase === "recording" && debug && (
          <section className="flex flex-col gap-2 rounded-2xl border border-dashed border-amber-500 p-4" aria-label="Debug answer">
            <p className="text-xs font-medium tracking-wide text-amber-700 uppercase dark:text-amber-300">
              Debug: type the answer
            </p>
            <textarea
              value={debugText}
              onChange={(e) => setDebugText(e.target.value)}
              rows={6}
              autoFocus
              placeholder="Type what the candidate would say, then press Done answering."
              className="rounded-md border px-3 py-2 text-sm"
            />
          </section>
        )}

        {phase === "recording" && !debug && (
          <section className="flex min-h-0 flex-col rounded-2xl border p-4" aria-label="Live transcript">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium tracking-wide text-zinc-500 uppercase dark:text-zinc-300">Live transcript</p>
              <button onClick={() => setShowTranscript((v) => !v)} className="text-xs underline">
                {showTranscript ? "Hide" : "Show"}
              </button>
            </div>
            {showTranscript &&
              (recorder.liveUnavailable ? (
                <p className="mt-2 text-sm text-zinc-700 dark:text-zinc-200">
                  The live transcript is not available in this browser right now. Your answer is still being recorded.
                </p>
              ) : (
                <div ref={transcriptBox} className="mt-2 max-h-72 overflow-y-auto pr-1">
                  <p className="text-sm whitespace-pre-wrap text-zinc-900 dark:text-zinc-50">
                    {recorder.finalText}{" "}
                    <span className="text-zinc-500 dark:text-zinc-300">{recorder.interimText}</span>
                    {!recorder.finalText && !recorder.interimText && (
                      <span className="text-zinc-500 dark:text-zinc-300">Start speaking…</span>
                    )}
                  </p>
                </div>
              ))}
            <p className="mt-2 text-xs text-zinc-500 dark:text-zinc-300">On screen only. The saved transcript is made from your recording.</p>
          </section>
        )}

        {phase === "thinking" && savedTranscript && (
          <section className="rounded-2xl border p-4" aria-label="Your saved answer">
            <p className="text-xs font-medium tracking-wide text-green-700 uppercase dark:text-green-300" role="status">
              Answer saved ✓
            </p>
            <div className="mt-2 max-h-72 overflow-y-auto">
              <p className="text-sm whitespace-pre-wrap text-zinc-900 dark:text-zinc-50">{savedTranscript}</p>
            </div>
          </section>
        )}
      </aside>
    </div>
  );
}

// Space = Done answering while recording (not while typing in a field).
function KeyboardDone({ active, onDone }: { active: boolean; onDone: () => void }) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.code !== "Space" || e.repeat || t?.closest("input, textarea, select")) return;
      e.preventDefault();
      onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, onDone]);
  return null;
}
