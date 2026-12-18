"use client";

import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { startInterview } from "./actions";
import JobDescriptionField from "./JobDescriptionField";

// Unsupported only when a feature the interview cannot run without is missing (Failure cases). Phones,
// tablets and Firefox work: they record (webm, mp4 or ogg) and the server transcribes. Live captions are a
// nice-to-have: a browser without them gets a note, not a block (see liveCaptionsMissing).
function browserProblem(): string | null {
  const w = window as unknown as Record<string, unknown>;
  const missing = [
    !navigator.mediaDevices?.getUserMedia && "microphone access",
    !w.MediaRecorder && "audio recording",
    !(w.AudioContext || w.webkitAudioContext) && "audio processing",
  ].filter(Boolean);
  if (missing.length) return `This browser lacks ${missing.join(", ")}.`;
  return null;
}

function liveCaptionsMissing(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return !(w.SpeechRecognition || w.webkitSpeechRecognition);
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
  const noCaptions = useSyncExternalStore(noSubscribe, liveCaptionsMissing, () => false);

  const [mic, setMic] = useState<Mic>({ state: "idle" });
  const [level, setLevel] = useState(0);
  const cleanup = useRef<() => void>(() => {});
  const [result, formAction, pending] = useActionState(startInterview, null);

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

  const micText: Record<Mic["state"], string> = {
    idle: "Click Test microphone, allow it, and say a few words.",
    asking: "Waiting for you to allow the microphone…",
    listening: "Listening… say a few words.",
    heard: "We can hear you.",
    blocked: "The microphone is blocked.",
    missing: "No microphone was found.",
    error: "The microphone check failed.",
  };

  return (
    <form action={formAction} className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="flex flex-col gap-6">
        {problem && (
          <div role="alert" className="card card-pad border-red-200 bg-[#c2513f]/15 text-[#f08a78]">
            <p className="font-semibold">This browser is not supported.</p>
            <p className="mt-1">{problem}</p>
            <p className="mt-1">Use a current version of Chrome, Safari, Edge or Firefox.</p>
          </div>
        )}

        {!problem && noCaptions && (
          <p className="rounded-sm bg-navy/10 p-3 text-sm text-navy">
            This browser can&apos;t show your words live while you speak. Everything still works: your answers are
            recorded and transcribed for the report.
          </p>
        )}

        <section className="card card-pad">
          <p className="eyebrow">Step 1 · The job</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">What are you interviewing for?</h2>
          <div className="mt-5 flex flex-col gap-5">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">
                Target role <span className="font-normal text-ink/55">(optional)</span>
              </span>
              <input name="target_role" maxLength={100} placeholder="For example: Software engineering intern" className="field" />
            </label>
            <JobDescriptionField />
          </div>
        </section>

        <section className="card card-pad">
          <p className="eyebrow">Step 2 · Length</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">How long should it be?</h2>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {[
              ["short", "Short", "3 questions · about 10 minutes", false],
              ["standard", "Standard", "5 questions · about 20 minutes", true],
            ].map(([value, title, sub, checked]) => (
              <label
                key={value as string}
                className="flex cursor-pointer items-start gap-3 rounded-xl bg-sheet/70 p-4 transition hover:border-ink/25 has-[:checked]:border-ink has-[:checked]:bg-amber/10"
              >
                <input type="radio" name="length" value={value as string} defaultChecked={checked as boolean} className="mt-1 accent-[#161b22]" />
                <span>
                  <span className="block font-semibold text-ink">{title}</span>
                  <span className="text-sm text-ink/55">{sub}</span>
                </span>
              </label>
            ))}
          </div>
        </section>

        <section className="card card-pad">
          <p className="eyebrow">Step 3 · Microphone</p>
          <h2 className="mt-1 text-lg font-semibold text-ink">Make sure we can hear you</h2>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={testMicrophone}
              disabled={!supported || mic.state === "asking"}
              className="btn-secondary"
            >
              {mic.state === "idle" ? "Test microphone" : "Test again"}
            </button>
            <div
              className="h-2.5 w-56 overflow-hidden rounded-full bg-ink/10"
              role="meter"
              aria-label="Microphone level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(level * 100)}
            >
              <div className="h-full rounded-full bg-sage transition-[width] duration-75" style={{ width: `${level * 100}%` }} />
            </div>
            <span
              className={`text-sm ${mic.state === "heard" ? "font-medium text-sage" : ["blocked", "missing", "error"].includes(mic.state) ? "text-[#f08a78]" : "text-ink/55"}`}
            >
              {mic.state === "heard" && "✓ "}
              {micText[mic.state]}
            </span>
          </div>
          {mic.state === "blocked" && (
            <div role="alert" className="mt-4 rounded-xl bg-[#c2513f]/15 p-4 text-sm text-[#f08a78]">
              <p className="font-semibold">The interview cannot start without the microphone. To allow it:</p>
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
            <p role="alert" className="mt-3 text-sm text-[#f08a78]">
              Plug a microphone in (or turn it on), then click Test again.
            </p>
          )}
          {mic.state === "error" && (
            <p role="alert" className="mt-3 text-sm text-[#f08a78]">
              {mic.message} Fix it, then click Test again.
            </p>
          )}
        </section>
      </div>

      <aside className="card card-pad flex flex-col gap-5 lg:sticky lg:top-24">
        <div>
          <span className="pill border-ink/25 bg-paper text-ink/80">Behavioral interview</span>
          <h2 className="mt-3 text-lg font-semibold text-ink">What to expect</h2>
          <ul className="mt-3 space-y-2.5 text-sm text-ink/70">
            {[
              "The interviewer speaks each question, then you answer out loud.",
              "Take your time: pauses never cut you off. Press Done answering (or Space) when you finish.",
              "It may ask a follow-up about what you said.",
              "Up to 3 minutes per answer. You can end at any time.",
              "Your report is ready about a minute after you finish.",
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sage" />
                {t}
              </li>
            ))}
          </ul>
        </div>

        {debugAvailable && (
          <label className="flex items-start gap-2 rounded-sm bg-amber/10 p-3 text-xs text-amber">
            <input type="checkbox" name="debug" value="1" checked={debug} onChange={(e) => setDebug(e.target.checked)} className="mt-0.5" />
            Debug interview (staff, localhost only): no microphone, no voice, typed answers.
          </label>
        )}

        {result?.error && (
          <p role="alert" className="rounded-xl bg-[#c2513f]/15 p-3 text-sm text-[#f08a78]">
            {result.error}
          </p>
        )}

        <div>
          <button type="submit" disabled={!canStart} className="btn-primary w-full py-3 text-base">
            {pending ? "Starting…" : "Start interview"}
          </button>
          {capReached && (
            <p role="alert" className="mt-2 text-sm font-medium text-[#f08a78]">
              You have used all of today&apos;s interviews. {capReached}.
            </p>
          )}
          {!canStart && !pending && supported && !capReached && (
            <p className="mt-2 text-center text-xs text-ink/55">Start unlocks once the microphone check hears you.</p>
          )}
        </div>
      </aside>
    </form>
  );
}
