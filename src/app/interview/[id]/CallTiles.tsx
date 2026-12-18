"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

// The two "video call" tiles of the interview screen (extra, look only): the interviewer as an avatar whose ring
// moves with its voice, and the user's own camera. The camera is shown to the user only: never recorded, never
// uploaded. The rings are driven by requestAnimationFrame writing a CSS variable, so nothing re-renders per frame.

function useRing(read: () => number, active: boolean) {
  const ring = useRef<HTMLDivElement>(null);
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  }, [read]);
  useEffect(() => {
    const el = ring.current;
    if (!el) return;
    if (!active) {
      el.style.setProperty("--level", "0");
      return;
    }
    let frame = 0;
    let smooth = 0;
    const tick = () => {
      const target = Math.min(1, readRef.current());
      smooth += (target - smooth) * 0.35; // ease, so the ring breathes instead of flickering
      el.style.setProperty("--level", smooth.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return ring;
}

// Loudness of what an AnalyserNode is hearing, scaled to about 0..1 for speech.
function analyserLevel(analyser: AnalyserNode | null, buf: { current: Float32Array<ArrayBuffer> | null }): number {
  if (!analyser) return 0;
  if (!buf.current || buf.current.length !== analyser.fftSize) buf.current = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(buf.current);
  let sum = 0;
  for (const x of buf.current) sum += x * x;
  return Math.sqrt(sum / buf.current.length) * 6;
}

const TILE =
  "relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl bg-stage ring-1 ring-white/5";
const NAME = "absolute bottom-3 left-3 rounded-md bg-black/60 px-2 py-1 text-xs font-medium text-white";

export function InterviewerTile({
  analyser,
  speaking,
  thinking,
  caption,
  left = false,
}: {
  analyser: RefObject<AnalyserNode | null>;
  speaking: boolean;
  thinking: boolean;
  caption: string | null;
  left?: boolean; // the interviewer has left the call (end of the interview)
}) {
  const buf = useRef<Float32Array<ArrayBuffer> | null>(null);
  const ring = useRing(() => analyserLevel(analyser.current, buf), speaking);
  if (left) {
    return (
      <div className={TILE}>
        <p className="font-mono text-xs tracking-widest text-white/45 uppercase">The interviewer left the call</p>
      </div>
    );
  }
  return (
    // Phones: the interviewer sits higher, above the subtitles.
    <div className={`${TILE} max-lg:items-start max-lg:pt-[18%]`}>
      <div ref={ring} className="relative flex items-center justify-center" style={{ ["--level" as string]: 0 }}>
        {/* Voice rings: grow and fade with the interviewer's loudness. */}
        <span
          className="absolute h-32 w-32 rounded-full bg-white/10 transition-transform duration-75 sm:h-44 sm:w-44"
          style={{ transform: "scale(calc(1 + var(--level) * 0.9))" }}
        />
        <span
          className="absolute h-32 w-32 rounded-full border-2 border-white/40 transition-transform duration-75 sm:h-44 sm:w-44"
          style={{ transform: "scale(calc(1 + var(--level) * 0.45))" }}
        />
        <div className="relative flex h-32 w-32 items-center justify-center rounded-full bg-info text-3xl font-display font-medium text-on-fg sm:h-44 sm:w-44 sm:text-4xl">
          AI
        </div>
      </div>
      {thinking && (
        <div className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-black/60 px-3 py-1.5" aria-hidden>
          {[0, 150, 300].map((d) => (
            <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-surface" style={{ animationDelay: `${d}ms` }} />
          ))}
        </div>
      )}
      {caption && (
        <p className="absolute inset-x-4 bottom-12 mx-auto max-w-xl rounded-lg bg-black/70 px-3 py-2 text-center text-sm text-white sm:text-base">
          {caption}
        </p>
      )}
      <span className={`${NAME} max-lg:hidden`}>Interviewer{speaking ? " · speaking" : thinking ? " · thinking" : ""}</span>
    </div>
  );
}

type Cam = "starting" | "on" | "off" | "unavailable";

// camera false (debug interviews): never ask for the camera.
export function SelfTile({ level, recording, camera = true }: { level: RefObject<number>; recording: boolean; camera?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<Cam>(camera ? "starting" : "off");
  const [wanted, setWanted] = useState(camera);
  const ring = useRing(() => level.current * 8, recording);

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: "user" }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        if (video.current) video.current.srcObject = s;
        setCam("on");
      })
      .catch(() => !cancelled && setCam("unavailable"));
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((t) => t.stop());
      stream.current = null;
    };
  }, [wanted]);

  const toggle = () => {
    if (wanted) setCam("off");
    else setCam("starting");
    setWanted((w) => !w);
  };

  return (
    <div
      ref={ring}
      className={TILE}
      style={{
        ["--level" as string]: 0,
        boxShadow: recording ? "0 0 0 calc(2px + var(--level) * 6px) color-mix(in srgb, var(--success) 85%, transparent)" : undefined,
      }}
    >
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        className={`h-full w-full -scale-x-100 object-cover ${cam === "on" ? "" : "hidden"}`}
      />
      {cam !== "on" && (
        <div className="flex flex-col items-center gap-1.5 text-fg/45">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-success text-xs sm:text-base font-semibold text-on-fg sm:h-14 sm:w-14">
            You
          </div>
          <p className="hidden px-3 text-center text-[11px] sm:block">
            {cam === "starting" && "Starting camera…"}
            {cam === "off" && "Camera off"}
            {cam === "unavailable" && "Camera not available. Your answer is still recorded by voice."}
          </p>
        </div>
      )}
      {recording && (
        <span className="absolute top-1.5 left-1.5 flex items-center gap-1 rounded bg-danger px-1 py-0.5 text-[9px] sm:px-1.5 sm:text-[10px] font-semibold text-white">
          <span className="h-2 w-2 animate-pulse rounded-full bg-surface" /> REC
        </span>
      )}
      <span className={`${NAME} hidden sm:block`}>You</span>
      <button
        type="button"
        onClick={toggle}
        className="absolute right-2 bottom-2 hidden rounded sm:block bg-black/60 px-1.5 py-0.5 text-[10px] text-white hover:bg-black/80"
        title="The camera is only shown to you. It is never recorded or uploaded."
      >
        {wanted ? "Camera off" : "Camera on"}
      </button>
    </div>
  );
}
