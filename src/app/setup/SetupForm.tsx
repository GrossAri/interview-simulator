"use client";

import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { startInterview } from "./actions";
import JobDescriptionField from "./JobDescriptionField";

// Supported: current Chrome, Edge and Safari on a laptop or desktop (Failure cases).
// Unsupported when on a phone or tablet, on Firefox, or when a feature the interview needs is missing.
function browserProblem(): string | null {
  const ua = navigator.userAgent;
  const mobile =
    /Android|iPhone|iPad|iPod|Mobi/i.test(ua) ||
    // iPadOS reports itself as a Mac; a Mac has no touch screen.
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (mobile) return "Phones and tablets are not supported.";
  if (/Firefox|FxiOS/i.test(ua)) return "Firefox is not supported.";
  const w = window as unknown as Record<string, unknown>;
  const missing = [
    !navigator.mediaDevices?.getUserMedia && "microphone access",
    !w.MediaRecorder && "audio recording",
    !(w.AudioContext || w.webkitAudioContext) && "audio processing",
    !(w.SpeechRecognition || w.webkitSpeechRecognition) && "live transcript",
  ].filter(Boolean);
  if (missing.length) return `This browser lacks ${missing.join(", ")}.`;
  return null;
}

const noSubscribe = () => () => {};

type Mic =
  | { state: "idle" }
  | { state: "asking" }
  | { state: "listening" }
  | { state: "heard" }
  | { state: "blocked" }
  | { state: "missing" }
  | { state: "error"; message: string };

const SPEECH_RMS = 0.02; // above this counts as voice
const HEARD_MS = 500; // this much voice proves the mic works (S4)

// capReached: null, or the reset time when today's limit is used up (A3).
// debugAvailable: staff on localhost may start a debug interview (no microphone, typed answers).
export default function SetupForm({ capReached, debugAvailable }: { capReached: string | null; debugAvailable: boolean }) {
  const [debug, setDebug] = useState(false);
  // undefined on the server and during hydration; null = supported; string = why not.
  const problem = useSyncExternalStore<string | null | undefined>(noSubscribe, browserProblem, () => undefined);

  const [mic, setMic] = useState<Mic>({ state: "idle" });
  const [level, setLevel] = useState(0);
  const cleanup = useRef<() => void>(() => {});
  const [result, formAction, pending] = useActionState(startInterview, null);
  const roleRef = useRef<HTMLInputElement>(null);

  // Release the microphone when leaving the page.
  useEffect(() => () => cleanup.current(), []);

  async function testMicrophone() {
    cleanup.current();
    setMic({ state: "asking" });
    setLevel(0);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") setMic({ state: "blocked" });
      else if (name === "NotFoundError" || name === "OverconstrainedError") setMic({ state: "missing" });
      else if (name === "NotReadableError")
        setMic({ state: "error", message: "Your microphone is in use by another app or turned off by the system." });
      else setMic({ state: "error", message: e instanceof Error ? e.message : String(e) });
      return;
    }

    const w = window as unknown as { webkitAudioContext?: typeof AudioContext };
    const ctx = new (window.AudioContext ?? w.webkitAudioContext!)();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);

    let frame = 0;
    let voiceMs = 0;
    let last = performance.now();
    let heard = false;
    setMic({ state: "listening" });

    const tick = (now: number) => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += s * s;
      const rms = Math.sqrt(sum / samples.length);
      setLevel(Math.min(1, rms * 8));
      if (rms > SPEECH_RMS) voiceMs += now - last;
      last = now;
      if (!heard && voiceMs >= HEARD_MS) {
        heard = true;
        setMic({ state: "heard" });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    // If the mic is unplugged during the check, say so.
    stream.getAudioTracks()[0]?.addEventListener("ended", () => {
      cleanup.current();
      setMic({ state: "missing" });
    });

    cleanup.current = () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((t) => t.stop());
      ctx.close().catch(() => {});
      setLevel(0);
      cleanup.current = () => {};
    };
  }

  const supported = problem === null;
  const canStart = supported && (mic.state === "heard" || debug) && !pending && !capReached;

  return (
    <form action={formAction} className="mt-6 flex flex-col gap-6">
      {problem && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900">
          <p className="font-semibold">This browser is not supported.</p>
          <p className="mt-1">{problem}</p>
          <p className="mt-1">Use a current version of Chrome, Edge or Safari on a laptop or desktop computer.</p>
        </div>
      )}

      <fieldset>
        <legend className="font-medium">Interview type</legend>
        <p className="mt-1 text-zinc-700 dark:text-zinc-200">Behavioral</p>
      </fieldset>

      <label className="flex flex-col gap-1">
        <span className="font-medium">
          Target role <span className="font-normal text-zinc-500 dark:text-zinc-300">(optional)</span>
        </span>
        <input
          ref={roleRef}
          name="target_role"
          maxLength={100}
          placeholder="For example: Software intern"
          className="rounded-md border px-3 py-2"
        />
      </label>

      <JobDescriptionField />

      <fieldset>
        <legend className="font-medium">Length</legend>
        <div className="mt-1 flex gap-6">
          <label className="flex items-center gap-2">
            <input type="radio" name="length" value="short" /> Short (3 questions)
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="length" value="standard" defaultChecked /> Standard (5 questions)
          </label>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="font-medium">Microphone check</legend>
        <p className="text-zinc-600 dark:text-zinc-300">Click the button, allow the microphone, and say a few words.</p>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={testMicrophone}
            disabled={!supported || mic.state === "asking"}
            className="rounded-md border px-4 py-2 disabled:opacity-50"
          >
            {mic.state === "idle" ? "Test microphone" : "Test again"}
          </button>
          <div
            className="h-3 w-48 overflow-hidden rounded-full bg-zinc-200"
            role="meter"
            aria-label="Microphone level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(level * 100)}
          >
            <div className="h-full bg-green-600" style={{ width: `${level * 100}%` }} />
          </div>
        </div>
        {mic.state === "asking" && <p className="text-zinc-600 dark:text-zinc-300">Waiting for you to allow the microphone…</p>}
        {mic.state === "listening" && <p className="text-zinc-600 dark:text-zinc-300">Listening… say a few words.</p>}
        {mic.state === "heard" && <p className="font-medium text-green-700">We can hear you ✓</p>}
        {mic.state === "blocked" && (
          <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-red-900">
            <p className="font-semibold">The microphone is blocked. The interview cannot start without it.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>
                <b>Chrome or Edge:</b> click the icon at the left of the address bar, open Site settings (or
                Permissions), set Microphone to Allow, then reload this page.
              </li>
              <li>
                <b>Safari:</b> in the menu bar choose Safari, then Settings for this website, set Microphone to
                Allow, then reload this page.
              </li>
              <li>
                Still blocked? Check your computer&apos;s settings. Windows: Settings, Privacy &amp; security,
                Microphone. Mac: System Settings, Privacy &amp; Security, Microphone. Allow your browser.
              </li>
            </ul>
          </div>
        )}
        {mic.state === "missing" && (
          <p role="alert" className="text-red-800 dark:text-red-300">
            No microphone was found. Plug one in (or turn it on), then click Test again.
          </p>
        )}
        {mic.state === "error" && (
          <p role="alert" className="text-red-800 dark:text-red-300">
            The microphone check failed: {mic.message} Fix it, then click Test again.
          </p>
        )}
      </fieldset>

      {debugAvailable && (
        <label className="flex items-center gap-2 rounded-md border border-dashed border-amber-500 p-3 text-sm text-amber-800 dark:text-amber-300">
          <input type="checkbox" name="debug" value="1" checked={debug} onChange={(e) => setDebug(e.target.checked)} />
          Debug interview (staff, localhost only): no microphone, no voice, typed answers.
        </label>
      )}

      {result?.error && (
        <p role="alert" className="text-red-800 dark:text-red-300">
          {result.error}
        </p>
      )}

      <div>
        <button
          type="submit"
          disabled={!canStart}
          className="rounded-md bg-black dark:bg-white dark:text-black px-6 py-3 text-white hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {pending ? "Starting…" : "Start interview"}
        </button>
        {capReached && (
          <p role="alert" className="mt-2 text-sm font-medium text-red-800 dark:text-red-300">
            You have used all of today&apos;s interviews. {capReached}.
          </p>
        )}
        {!canStart && !pending && supported && !capReached && (
          <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-300">Start unlocks once the microphone check hears you.</p>
        )}
      </div>
    </form>
  );
}
