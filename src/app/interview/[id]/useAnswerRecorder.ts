"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Records one answer in the browser: the microphone (MediaRecorder), the turn clock, and the live transcript.
// The live transcript is browser speech recognition, for display only (I5); the saved transcript always comes
// from speech-to-text on the server. Nothing here listens for silence: a pause never ends a turn (I2).

export const WARN_MS = 150_000; // 2:30: warn the user (I6)
export const LIMIT_MS = 180_000; // 3:00: the turn ends (I6)

// Chrome/Edge record webm (opus), Safari records mp4. The server accepts both.
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
const BITS_PER_SECOND = 64_000; // 3 minutes is about 1.4 MB, well under Vercel's 4.5 MB request limit

export type MicResult = "ok" | "blocked" | "missing" | "error";
export type Recording = { blob: Blob; recordingMs: number };

// The parts of the Web Speech API used here (not in TypeScript's DOM types everywhere).
type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  onspeechstart: (() => void) | null;
  start: () => void;
  abort: () => void;
};

// Development only: when Chrome hears speech and when each result arrives, in ms since recording started.
// Shows whether a lagging live transcript is late from the browser's recognizer or late on screen.
const LOG_LIVE = process.env.NODE_ENV === "development";

function newRecognition(): Recognition | null {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

export function useAnswerRecorder(onLimit: () => void) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finalText, setFinalText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [liveUnavailable, setLiveUnavailable] = useState(false);

  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const timer = useRef<number | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const listening = useRef(false); // true while the live transcript should keep running
  const onLimitRef = useRef(onLimit);
  useEffect(() => {
    onLimitRef.current = onLimit;
  }, [onLimit]);

  // Get the microphone once, before the question plays, so recording can start the moment it ends.
  const prepareMic = useCallback(async (): Promise<MicResult> => {
    if (stream.current?.getAudioTracks().some((t) => t.readyState === "live")) return "ok";
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      return "ok";
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") return "blocked";
      if (name === "NotFoundError" || name === "OverconstrainedError") return "missing";
      return "error";
    }
  }, []);

  const stopLive = useCallback(() => {
    listening.current = false;
    recognition.current?.abort();
    recognition.current = null;
  }, []);

  const startLive = useCallback(() => {
    const rec = newRecognition();
    if (!rec) {
      setLiveUnavailable(true);
      return;
    }
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    const log = (what: string, text = "") => {
      if (LOG_LIVE) console.debug(`[live ${Math.round(performance.now() - startedAt.current)} ms] ${what}`, text);
    };
    rec.onstart = () => log("recognizer started");
    rec.onspeechstart = () => log("speech heard");
    rec.onresult = (e) => {
      let interim = "";
      let done = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) done += r[0].transcript;
        else interim += r[0].transcript;
      }
      log(done ? "final" : "interim", done || interim);
      if (done) setFinalText((t) => (t ? `${t} ${done.trim()}` : done.trim()));
      setInterimText(interim);
    };
    rec.onerror = (e) => {
      log(`error ${e.error}`);
      // "no-speech", "network", "aborted" are normal; only a refusal stops the live transcript.
      // None of these touch the recording or the turn.
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        listening.current = false;
        setLiveUnavailable(true);
      }
    };
    // Browser speech recognition stops by itself after silence: restart it while the answer goes on.
    rec.onend = () => {
      if (recognition.current !== rec) return; // an older session ending late
      log("recognizer ended");
      setInterimText("");
      if (!listening.current) return;
      try {
        rec.start();
      } catch {
        setLiveUnavailable(true);
      }
    };
    recognition.current = rec;
    listening.current = true;
    try {
      rec.start();
    } catch {
      setLiveUnavailable(true);
    }
  }, []);

  const clearTimer = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
  };

  // Start recording now. Second 0 of the audio = the end of the question (ARCHITECTURE.md decision a).
  // Throws if the microphone is not ready.
  const start = useCallback(() => {
    if (!stream.current) throw new Error("The microphone is not ready.");
    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream.current, { mimeType, audioBitsPerSecond: BITS_PER_SECOND });
    chunks.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.current.push(e.data);
    };
    rec.start(1000);
    recorder.current = rec;
    startedAt.current = performance.now();

    setElapsedMs(0);
    setFinalText("");
    setInterimText("");
    setLiveUnavailable(false);
    startLive();

    let limitHit = false;
    clearTimer();
    timer.current = window.setInterval(() => {
      const ms = performance.now() - startedAt.current;
      setElapsedMs(Math.min(ms, LIMIT_MS));
      if (ms >= LIMIT_MS && !limitHit) {
        limitHit = true;
        onLimitRef.current();
      }
    }, 250);
  }, [startLive]);

  // Stop recording and return the audio with its duration (from start to Done, or to 3:00).
  const stop = useCallback((): Promise<Recording> => {
    const rec = recorder.current;
    const recordingMs = Math.round(Math.min(performance.now() - startedAt.current, LIMIT_MS));
    clearTimer();
    stopLive();
    recorder.current = null;
    if (!rec || rec.state === "inactive") return Promise.reject(new Error("The recording had already stopped."));
    return new Promise((resolve, reject) => {
      rec.onstop = () => {
        const blob = new Blob(chunks.current, { type: rec.mimeType || chunks.current[0]?.type || "audio/webm" });
        if (blob.size === 0) reject(new Error("The recording is empty."));
        else resolve({ blob, recordingMs });
      };
      rec.onerror = () => reject(new Error("The recording failed."));
      rec.stop();
    });
  }, [stopLive]);

  // Let go of the microphone, the live transcript and the clock.
  const release = useCallback(() => {
    clearTimer();
    stopLive();
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    recorder.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, [stopLive]);

  useEffect(() => release, [release]);

  return { prepareMic, start, stop, release, elapsedMs, finalText, interimText, liveUnavailable };
}
