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
  kind: "question" | "follow_up" | "your_questions"; // your_questions: "any questions for me?" (migration 007)
  questionNumber: number; // which main question this turn belongs to
  followUp: number; // 0 for a main question, else 1 or 2
  total: number;
  questionText: string;
};
type QuestionReply =
  | ({ done: false } & Question)
  | { done: true; status: string; closing?: { turnId: string; text: string } }; // closing: the answer to "any questions?"
// One line of the on-screen conversation: what the interviewer said, and the user's saved answers.
// What the interviewer says when the questions run out (public/closing.mp3 is this line in the same voice).
const CLOSING =
  "Thank you, that's all the questions I have for you today. I appreciated you walking me through your experiences. Your feedback report is being written now, and it will be ready in about a minute. Good luck.";

export type Message = { id: string; who: "interviewer" | "you"; text: string };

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
  | "closing" // the questions ran out: the interviewer says goodbye on the call
  | "left" // the interviewer left the call; you leave with Leave call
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

// I4 timing of one turn change, in performance.now() ms. Logged to the console with response_ms.
type Timing = { done: number; saved?: number; question?: number; speech?: number };

// debug: staff debug interview (localhost): no microphone and no voice; answers are typed (src/lib/debug.ts).
export default function InterviewClient({
  interviewId,
  debug = false,
  history = [],
}: {
  interviewId: string;
  debug?: boolean;
  history?: Message[];
}) {
  const [debugText, setDebugText] = useState("");
  const [messages, setMessages] = useState<Message[]>(history);
  const [spokenWords, setSpokenWords] = useState(Number.POSITIVE_INFINITY); // words of the current question shown so far
  const wordTimer = useRef<number | null>(null);
  const chatBox = useRef<HTMLDivElement>(null);
  const overlayBox = useRef<HTMLDivElement>(null); // phones: the conversation over the call
  const debugTextRef = useRef("");
  const [debugElapsed, setDebugElapsed] = useState(0); // debug interviews: the same answer clock, without a mic
  useEffect(() => {
    debugTextRef.current = debugText;
  }, [debugText]);
  const [question, setQuestion] = useState<Question | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [endedStatus, setEndedStatus] = useState<string | null>(null);
  const [closingText, setClosingText] = useState<string | null>(null); // the interviewer's last words, if made for this interview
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

  const stopWords = () => {
    if (wordTimer.current !== null) window.clearInterval(wordTimer.current);
    wordTimer.current = null;
  };

  const stopPlayback = useCallback(() => {
    stopWords();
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
      stopWords();
      setSpokenWords(Number.POSITIVE_INFINITY);
      startAnswer();
    };
    source.current = src;
    src.start(ctx.currentTime + LEAD_IN_S);
    // Stream the question's words into the conversation as they are spoken (an even pace over the audio).
    const words = q.questionText.split(/\s+/).length;
    const every = Math.max(60, (buffer.duration * 1000) / Math.max(1, words));
    stopWords();
    setSpokenWords(0);
    const begin = performance.now() + LEAD_IN_S * 1000;
    wordTimer.current = window.setInterval(() => {
      const n = Math.floor((performance.now() - begin) / every) + 1;
      setSpokenWords(Math.max(0, n));
      if (n >= words) stopWords();
    }, 50);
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
        if (reply.status !== "completed") {
          setPhase("ended");
          return;
        }
        // Like a video call: the interviewer says goodbye on the call, then leaves; you leave with Leave call.
        // The words: their answer to the candidate's questions when there is one, otherwise a fixed line
        // recorded once in the same voice. A voice failure only skips the sound.
        const words = reply.closing?.text ?? CLOSING;
        setClosingText(words);
        setMessages((m) => [...m, { id: "closing", who: "interviewer", text: words }]);
        setPhase("closing");
        if (debug) {
          setPhase("left");
          return;
        }
        const playUrl = (url: string) =>
          new Promise<void>((resolve, reject) => {
            const a = new Audio(url);
            a.onended = () => resolve();
            a.onerror = () => reject(new Error("audio"));
            a.play().catch(reject);
          });
        const speech = reply.closing
          ? fetch(`/api/turns/${reply.closing.turnId}/speech?part=reply`)
              .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
              .then((b) => playUrl(URL.createObjectURL(b)))
              .catch(() => playUrl("/closing.mp3"))
          : playUrl("/closing.mp3");
        speech.catch(() => {}).finally(() => setPhase((p) => (p === "closing" ? "left" : p)));
        return;
      }
      stopPlayback();
      questionAudio.current = null; // a new turn: its own voice
      current.current = reply;
      setQuestion(reply);
      setSpokenWords(debug ? Number.POSITIVE_INFINITY : 0);
      setMessages((m) =>
        m.some((x) => x.id === reply.turnId) ? m : [...m, { id: reply.turnId, who: "interviewer", text: reply.questionText }],
      );
      await ask(reply);
    },
    [ask, debug, releaseAudio, releaseMic, stopPlayback],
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
    if (rec.speechDetected !== null) form.append("speech_detected", String(rec.speechDetected));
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

    if (body?.transcript) {
      const said = body.transcript;
      setMessages((m) => [...m, { id: `${q.turnId}-answer`, who: "you", text: said }]);
    }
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
      pending.current = { blob: new Blob([], { type: "audio/webm" }), recordingMs: 1, speechStartMs: null, voice: null, speechDetected: null };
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
    if (debug) return void endNow(); // debug: no confirm dialog (it would block browser-automation tools)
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

  const speaker =
    phase === "closing"
      ? "The interviewer is saying goodbye"
      : phase === "left"
        ? "The interviewer left the call"
        : phase === "speaking"
      ? "Interviewer is speaking"
      : phase === "recording"
        ? "You are answering"
        : phase === "thinking"
          ? "Interviewer is thinking…"
          : phase === "blocked" || phase === "fetchingAudio" || phase === "loading"
            ? "Interviewer"
            : "";
  const dot =
    phase === "speaking" || phase === "closing"
      ? "animate-pulse bg-info"
      : phase === "recording"
        ? "animate-pulse bg-danger"
        : "bg-fg/20";
  const elapsed = debug ? debugElapsed : recorder.elapsedMs;
  const warn = phase === "recording" && elapsed >= WARN_MS;

  // Debug interviews run the same 3:00 answer clock (warning at 2:30, saved at 3:00), without a microphone.
  useEffect(() => {
    if (!debug || phase !== "recording") return;
    const began = performance.now();
    let hit = false;
    const t = window.setInterval(() => {
      const ms = Math.min(performance.now() - began, LIMIT_MS);
      setDebugElapsed(ms);
      if (ms >= LIMIT_MS && !hit) {
        hit = true;
        finishRef.current();
      }
    }, 250);
    return () => {
      window.clearInterval(t);
      setDebugElapsed(0);
    };
  }, [debug, phase]);

  // Keep the conversation scrolled to its newest line.
  const liveText = phase === "recording" && !debug ? `${recorder.finalText} ${recorder.interimText}`.trim() : "";
  useEffect(() => {
    for (const box of [chatBox.current, overlayBox.current]) if (box) box.scrollTop = box.scrollHeight;
  }, [messages.length, spokenWords, liveText, phase]);

  if (phase === "ended") {
    return (
      <section className="card mx-auto mt-10 max-w-xl p-8 text-center" role="status">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/15 text-2xl text-success">✓</div>
        <h2 className="mt-4 text-2xl font-bold text-fg">
          {endedStatus === "completed" ? "Interview complete" : "Interview ended early"}
        </h2>
        {endedStatus === "completed" && (
          <p className="mx-auto mt-4 max-w-md rounded-sm bg-fg/[0.05] px-4 py-3 text-left text-fg/80 italic">
            “{closingText ?? CLOSING}”
          </p>
        )}
        <p className="mt-2 text-fg/70">
          Your answers are saved. Your feedback report is being written now; it usually takes under a minute.
        </p>
        <Link href={`/report/${interviewId}`} className="btn-primary mt-6 px-6 py-3 text-base">
          See your report →
        </Link>
      </section>
    );
  }

  const hidePending = (m: Message) => m.id === question?.turnId && ["loading", "fetchingAudio"].includes(phase);
  const shown = (m: Message) => {
    if (m.who !== "interviewer" || m.id !== question?.turnId || !Number.isFinite(spokenWords)) return m.text;
    return m.text.split(/\s+/).slice(0, spokenWords).join(" ");
  };

  // The conversation, both speakers: in the side panel on wide screens, over the call on phones.
  const conversation = (overlay: boolean) => (
    <>
      {messages.length === 0 && <Typing who="interviewer" overlay={overlay} />}
      {messages.map((m) =>
        hidePending(m) ? (
          <Typing key={m.id} who="interviewer" overlay={overlay} />
        ) : (
          <Bubble key={m.id} who={m.who} text={shown(m)} overlay={overlay} />
        ),
      )}
      {phase === "thinking" && <Typing who="interviewer" overlay={overlay} />}
      {phase === "uploading" && (
        <p className={`text-center text-xs ${overlay ? "text-white/70" : "text-fg/55"}`}>Saving your answer…</p>
      )}
      {phase === "recording" && !debug && (
        <Bubble
          who="you"
          live
          overlay={overlay}
          text={
            recorder.liveUnavailable
              ? "(Live transcript not available in this browser. Your answer is still being recorded.)"
              : liveText || "Listening…"
          }
        />
      )}
    </>
  );
  const progress = question && (
    <div className="flex gap-1" aria-hidden>
      {Array.from({ length: question.total }, (_, i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${i < question.questionNumber ? "bg-success" : "bg-fg/10"}`} />
      ))}
    </div>
  );
  const debugBox = phase === "recording" && debug && (
    <div className="border-t border-dashed border-accent/40 p-3">
      <p className="mb-1.5 text-xs font-semibold tracking-wide text-accent uppercase">Debug: type the answer</p>
      <textarea
        value={debugText}
        onChange={(e) => setDebugText(e.target.value)}
        rows={4}
        autoFocus
        placeholder="Type what the candidate would say, then press Done answering."
        className="field text-sm"
      />
    </div>
  );

  return (
    <div className="mt-4 grid gap-5 lg:h-[calc(100vh-10rem)] lg:min-h-[34rem] lg:grid-cols-[minmax(0,1fr)_24rem]">
      <KeyboardDone active={phase === "recording"} onDone={finish} />

      {/* The call: two tiles and a control bar. */}
      <div className="flex min-h-0 flex-col gap-4">
        {/* Like a video call: the interviewer fills the stage, you are the small window in the corner. */}
        <div className="relative h-[calc(100dvh-13rem)] min-h-[26rem] flex-1 lg:h-auto lg:min-h-80">
          <div className="absolute inset-0">
            <InterviewerTile
              analyser={speakAnalyser}
              speaking={phase === "speaking" || phase === "closing"}
              thinking={phase === "thinking" || phase === "loading" || phase === "fetchingAudio"}
              caption={null}
              left={phase === "left"}
            />
          </div>
          <div className="absolute top-3 right-3 w-24 sm:top-4 sm:right-4 sm:w-56 xl:w-72">
            <div className="aspect-[3/4] sm:aspect-video">
              <SelfTile level={recorder.level} recording={phase === "recording"} camera={!debug} />
            </div>
          </div>

          {/* Phones: progress at the top, and the conversation as subtitles over the bottom of the call,
              fading out at the top and bottom edges. Scroll it to read back. */}
          {question && <div className="absolute top-3 left-3 w-24 lg:hidden">{progress}</div>}
          <div
            ref={overlayBox}
            aria-live="polite"
            aria-label="Conversation"
            className="absolute inset-x-2 bottom-2 h-[46%] space-y-3 overflow-y-auto overscroll-contain px-1 pt-10 pb-6 [scrollbar-width:none] [mask-image:linear-gradient(to_bottom,transparent,black_18%,black_88%,transparent)] lg:hidden"
          >
            {conversation(true)}
          </div>
        </div>
        <div className="lg:hidden">{debugBox}</div>

        <div className="card flex flex-wrap items-center justify-center gap-3 px-4 py-3">
          <span className="flex min-w-44 items-center gap-2 text-sm text-fg/70" aria-live="polite">
            <span className={`h-2.5 w-2.5 rounded-full ${dot}`} />
            {speaker || "\u00a0"}
          </span>
          {phase === "closing" || phase === "left" ? (
            <button onClick={() => setPhase("ended")} className="btn-danger px-6 py-3">
              Leave call
            </button>
          ) : (
            <>
              <button onClick={finish} disabled={phase !== "recording"} title="Shortcut: Space" className="btn-success px-6 py-3">
                Done answering{" "}
                <kbd className="hidden rounded bg-black/20 px-1.5 py-0.5 text-[10px] font-normal sm:inline">Space</kbd>
              </button>
              <button onClick={endInterview} disabled={phase === "ending"} className="btn-danger py-3">
                {phase === "ending" ? "Ending…" : "End interview"}
              </button>
            </>
          )}
        </div>

        {phase === "recording" && warn && (
          <p role="alert" className="rounded-xl bg-accent/10 p-3 text-accent">
            About 30 seconds left. Start wrapping up your answer; it will be saved automatically when time runs out.
          </p>
        )}
        {phase === "blocked" && (
          <div className="card card-pad text-center">
            <p className="text-fg">Your browser held back the sound. Click to hear the question.</p>
            <button onClick={play} className="btn-primary mt-3">
              ▶ Play question
            </button>
          </div>
        )}
        {phase === "repeat" && (
          <div role="alert" className="rounded-xl bg-accent/10 p-4 text-accent">
            <p>We couldn&apos;t hear an answer. Please answer again. The question will play once more first.</p>
            <button onClick={() => question && ask(question)} className="btn-secondary mt-3">
              Answer again
            </button>
          </div>
        )}
        {phase === "interviewFailed" && (
          <div role="alert" className="rounded-xl bg-danger/15 p-4 text-danger-fg">
            <p className="font-semibold">The interview could not continue.</p>
            <p className="mt-1">{error}</p>
            <Link href="/history" className="btn-secondary mt-3">
              Go to History
            </Link>
          </div>
        )}
        {(phase === "failed" || phase === "micError") && (
          <div role="alert" className="rounded-xl bg-danger/15 p-4 text-danger-fg">
            <p>{error}</p>
            <button onClick={() => retry.current()} className="btn-secondary mt-3">
              Try again
            </button>
          </div>
        )}
      </div>

      {/* Side panel: progress and the conversation, both speakers. */}
      <aside className="card hidden min-h-0 flex-col overflow-hidden lg:flex">
        <div className="border-b border-fg/15 p-4">
          <div className="flex items-center justify-between">
            <p className="eyebrow">
              {!question
                ? "Starting"
                : question.kind === "your_questions"
                  ? "Your questions"
                  : `Question ${question.questionNumber} of ${question.total}`}
              {question && question.followUp > 0 && <span className="text-success"> · follow-up</span>}
            </p>
            <p className="text-xs text-fg/55">Transcript</p>
          </div>
          {question && <div className="mt-2.5">{progress}</div>}
        </div>

        <div ref={chatBox} className="flex-1 space-y-4 overflow-y-auto p-4" aria-live="polite" aria-label="Conversation">
          {conversation(false)}
        </div>

        {debugBox}
        {phase === "recording" && !debug && (
          <p className="border-t border-fg/15 px-4 py-2 text-[11px] text-fg/55">
            Live text is on screen only. The saved transcript is made from your recording.
          </p>
        )}
      </aside>
    </div>
  );
}

// overlay: subtitles over the call (phones): solid, high-contrast bubbles that read over the video.
function Bubble({
  who,
  text,
  live = false,
  overlay = false,
}: {
  who: "interviewer" | "you";
  text: string;
  live?: boolean;
  overlay?: boolean;
}) {
  const mine = who === "you";
  const tone = overlay
    ? mine
      ? `rounded-tr-sm bg-success text-on-fg shadow-lg ${live ? "opacity-80" : ""}`
      : "rounded-tl-sm bg-white text-black shadow-lg"
    : mine
      ? `rounded-tr-sm bg-success/10 text-fg ${live ? "opacity-70" : ""}`
      : "rounded-tl-sm bg-fg/[0.05] text-fg";
  return (
    <div className={`flex gap-2.5 ${mine ? "flex-row-reverse" : ""}`}>
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-on-fg ${
          mine ? "bg-success" : "bg-info"
        }`}
      >
        {mine ? "You" : "AI"}
      </span>
      <div
        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${tone}`}
      >
        {text}
      </div>
    </div>
  );
}

function Typing({ who, overlay = false }: { who: "interviewer" | "you"; overlay?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-fg text-[11px] font-semibold text-white">
        {who === "you" ? "You" : "AI"}
      </span>
      <span
        className={`flex gap-1 rounded-2xl rounded-tl-sm px-3.5 py-3 ${overlay ? "bg-white shadow-lg" : "bg-fg/[0.05]"}`}
        aria-label="typing"
      >
        {[0, 150, 300].map((d) => (
          <span key={d} className={`h-1.5 w-1.5 animate-bounce rounded-full ${overlay ? "bg-black/40" : "bg-fg/40"}`} style={{ animationDelay: `${d}ms` }} />
        ))}
      </span>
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
