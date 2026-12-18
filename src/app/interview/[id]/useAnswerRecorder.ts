"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { detectPitch, summarizeVoice, type VoiceSummary } from "@/lib/voice";

// Records one answer in the browser: the microphone (MediaRecorder), the turn clock, and the live transcript.
// The live transcript is browser speech recognition, for display only (I5); the saved transcript always comes
// from speech-to-text on the server. Nothing here listens for silence: a pause never ends a turn (I2).

export const WARN_MS = 150_000; // 2:30: warn the user (I6)
export const LIMIT_MS = 180_000; // 3:00: the turn ends (I6)
// Hands-free (extra, off by default because I2 says only Done ends a turn): after the user has started speaking,
// this much silence ends the turn. Longer than acceptance check 3's 15 seconds.
export const SILENCE_END_MS = 20_000;
export const SILENCE_HINT_MS = 10_000;

// Chrome/Edge record webm (opus), Safari records mp4. The server accepts both.
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
const BITS_PER_SECOND = 64_000; // 3 minutes is about 1.4 MB, well under Vercel's 4.5 MB request limit

export type MicResult = "ok" | "blocked" | "missing" | "error";
// speechStartMs: when the user started speaking, ms after recording started; null if no speech was detected.
// voice: pitch and loudness summary (extra, src/lib/voice.ts); null if it could not be measured.
export type Recording = { blob: Blob; recordingMs: number; speechStartMs: number | null; voice: VoiceSummary | null };

// Time to start (ARCHITECTURE.md decision a): the first moment the mic level stays above SPEECH_RMS for
// SPEECH_HOLD_MS. Same threshold as the Setup mic check. A single click or bump is shorter than that.
const SPEECH_RMS = 0.02;
const SPEECH_HOLD_MS = 150;
const LEVEL_EVERY_MS = 20;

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

// When Chrome hears speech and when each result arrives, in ms since recording started, in the console.
// Shows whether a lagging live transcript is late from the browser's recognizer or late on screen.
// On in development, and on the live site when the address ends in ?debug=live.
function logLive(): boolean {
  return process.env.NODE_ENV === "development" || new URLSearchParams(window.location.search).get("debug") === "live";
}

function newRecognition(): Recognition | null {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

export function useAnswerRecorder(onLimit: () => void, opts: { autoFinish: boolean } = { autoFinish: false }) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [silenceMs, setSilenceMs] = useState(0); // silence since the user last spoke (0 until they start)
  const level = useRef(0); // the latest mic loudness (0..1-ish), for the on-screen ring; read, not rendered
  const lastLoudAt = useRef<number | null>(null); // ms after recording start when the mic last heard the user
  const autoFinish = useRef(opts.autoFinish);
  useEffect(() => {
    autoFinish.current = opts.autoFinish;
  }, [opts.autoFinish]);
  const [finalText, setFinalText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [liveUnavailable, setLiveUnavailable] = useState(false);

  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const timer = useRef<number | null>(null);
  const detector = useRef<{ ctx: AudioContext; interval: number } | null>(null); // the speech-start detector
  const speechStartMs = useRef<number | null>(null);
  const voice = useRef<{ ctx: AudioContext; interval: number; summary: () => VoiceSummary } | null>(null);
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
    const on = logLive();
    const log = (what: string, text = "") => {
      if (on) console.info(`[live ${Math.round(performance.now() - startedAt.current)} ms] ${what}`, text);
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

  const stopLevel = useCallback(() => {
    if (!detector.current) return;
    window.clearInterval(detector.current.interval);
    detector.current.ctx.close().catch(() => {});
    detector.current = null;
  }, []);

  // Watch the mic level until speech has lasted SPEECH_HOLD_MS, then note when that speech began.
  // If this cannot run (no audio processing), speechStartMs stays null and the server uses whisper's first word.
  const startLevel = useCallback((mic: MediaStream) => {
    stopLevel();
    speechStartMs.current = null;
    try {
      const w = window as unknown as { webkitAudioContext?: typeof AudioContext };
      const ctx = new (window.AudioContext ?? w.webkitAudioContext!)();
      ctx.resume().catch(() => {});
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024; // about 21 ms of audio per reading
      ctx.createMediaStreamSource(mic).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      let runStart: number | null = null; // ms after recording start when the current loud run began
      const interval = window.setInterval(() => {
        if (ctx.state !== "running") return;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const x of samples) sum += x * x;
        const now = performance.now() - startedAt.current;
        if (Math.sqrt(sum / samples.length) > SPEECH_RMS) {
          // The reading covers the last ~21 ms, so the run began that much earlier.
          runStart ??= Math.max(0, now - (analyser.fftSize / ctx.sampleRate) * 1000);
          if (now - runStart >= SPEECH_HOLD_MS) {
            speechStartMs.current = Math.round(runStart);
            stopLevel();
          }
        } else {
          runStart = null;
        }
      }, LEVEL_EVERY_MS);
      detector.current = { ctx, interval };
    } catch {
      detector.current = null;
    }
  }, [stopLevel]);

  const stopVoice = useCallback((): VoiceSummary | null => {
    const v = voice.current;
    voice.current = null;
    if (!v) return null;
    window.clearInterval(v.interval);
    v.ctx.close().catch(() => {});
    return v.summary();
  }, []);

  // Voice analysis (extra, not in the v1 spec): for the whole answer, the pitch and loudness of voiced moments,
  // about 20 readings a second. Separate from the speech-start detector above, which stops early. Only a summary
  // leaves the browser. If audio processing is unavailable the answer is simply sent without it.
  const startVoice = useCallback(
    (mic: MediaStream) => {
      stopVoice();
      try {
        const w = window as unknown as { webkitAudioContext?: typeof AudioContext };
        const ctx = new (window.AudioContext ?? w.webkitAudioContext!)();
        ctx.resume().catch(() => {});
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 2048; // long enough for a 70 Hz voice
        ctx.createMediaStreamSource(mic).connect(analyser);
        const samples = new Float32Array(analyser.fftSize);
        const pitches: number[] = [];
        const loudness: number[] = [];
        let voicedMs = 0;
        const EVERY_MS = 50;
        const interval = window.setInterval(() => {
          if (ctx.state !== "running" || loudness.length >= 4000) return;
          analyser.getFloatTimeDomainData(samples);
          let sum = 0;
          for (const x of samples) sum += x * x;
          const rms = Math.sqrt(sum / samples.length);
          level.current = rms;
          if (rms <= SPEECH_RMS) return;
          lastLoudAt.current = performance.now() - startedAt.current;
          voicedMs += EVERY_MS;
          loudness.push(20 * Math.log10(rms));
          const hz = detectPitch(samples, ctx.sampleRate);
          if (hz) pitches.push(hz);
        }, EVERY_MS);
        voice.current = { ctx, interval, summary: () => summarizeVoice(pitches, loudness, voicedMs) };
      } catch {
        voice.current = null;
      }
    },
    [stopVoice],
  );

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
    startLevel(stream.current);
    startVoice(stream.current);

    setElapsedMs(0);
    setSilenceMs(0);
    lastLoudAt.current = null;
    level.current = 0;
    setFinalText("");
    setInterimText("");
    setLiveUnavailable(false);
    startLive();

    let limitHit = false;
    clearTimer();
    timer.current = window.setInterval(() => {
      const ms = performance.now() - startedAt.current;
      setElapsedMs(Math.min(ms, LIMIT_MS));
      const silence = lastLoudAt.current === null ? 0 : ms - lastLoudAt.current;
      setSilenceMs(silence);
      const silentEnd = autoFinish.current && silence >= SILENCE_END_MS;
      if ((ms >= LIMIT_MS || silentEnd) && !limitHit) {
        limitHit = true;
        onLimitRef.current();
      }
    }, 250);
  }, [startLevel, startLive, startVoice]);

  // Stop recording and return the audio with its duration (from start to Done, or to 3:00).
  const stop = useCallback((): Promise<Recording> => {
    const rec = recorder.current;
    const recordingMs = Math.round(Math.min(performance.now() - startedAt.current, LIMIT_MS));
    clearTimer();
    stopLevel();
    stopLive();
    const voiceSummary = stopVoice();
    const speechStart = speechStartMs.current;
    recorder.current = null;
    if (!rec || rec.state === "inactive") return Promise.reject(new Error("The recording had already stopped."));
    return new Promise((resolve, reject) => {
      rec.onstop = () => {
        const blob = new Blob(chunks.current, { type: rec.mimeType || chunks.current[0]?.type || "audio/webm" });
        if (blob.size === 0) reject(new Error("The recording is empty."));
        else resolve({ blob, recordingMs, speechStartMs: speechStart, voice: voiceSummary });
      };
      rec.onerror = () => reject(new Error("The recording failed."));
      rec.stop();
    });
  }, [stopLevel, stopLive, stopVoice]);

  // Let go of the microphone, the live transcript and the clock.
  const release = useCallback(() => {
    clearTimer();
    stopLevel();
    stopLive();
    stopVoice();
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    recorder.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  }, [stopLevel, stopLive, stopVoice]);

  useEffect(() => release, [release]);

  return { prepareMic, start, stop, release, elapsedMs, silenceMs, level, finalText, interimText, liveUnavailable };
}
