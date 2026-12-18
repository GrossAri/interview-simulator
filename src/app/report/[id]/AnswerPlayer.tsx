"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fillerWordIndexes, LONG_PAUSE_MS, transcriptWords, type Word } from "@/lib/measures";

// One answer's audio with what the report measured marked on it: filler words, long pauses, the silence before
// the first word, and the passage the analyzer quoted as rambling. The transcript below carries the same
// highlights, lights up the word being said, and jumps the audio to a word when it is clicked.
// Works without audio too (debug interviews): then it is just the highlighted transcript.

export type AnswerClip = {
  audioUrl: string | null;
  transcript: string;
  words: Word[] | null;
  lengthMs: number | null;
  rambling: { flagged: boolean; quote: string } | null;
};

type Token = {
  text: string;
  before: string;
  time: { start: number; end: number } | null;
  filler: boolean;
  rambling: boolean;
  pauseBeforeSec: number; // a long pause right before this word, in seconds (0 if none)
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Pairs the transcript's words with the speech-to-text word timestamps, in order, allowing small mismatches.
function buildTokens(clip: AnswerClip): { tokens: Token[]; tail: string; firstWordSec: number | null } {
  const text = clip.transcript;
  const split = transcriptWords(text);
  const fillers = fillerWordIndexes(text);
  const words = clip.words ?? [];

  let rambleFrom = -1;
  let rambleTo = -1;
  if (clip.rambling?.flagged && clip.rambling.quote) {
    const q = clip.rambling.quote.replace(/^[“"']+|[”"'.…]+$/g, "").trim();
    const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
    if (at >= 0) [rambleFrom, rambleTo] = [at, at + q.length];
  }

  let j = 0;
  let prevEnd: number | null = null;
  const tokens: Token[] = split.map((w, i) => {
    let time: Token["time"] = null;
    const n = norm(w.word);
    for (let k = j; k < Math.min(j + 4, words.length); k++) {
      if (norm(words[k].word) === n) {
        time = { start: words[k].start, end: words[k].end };
        j = k + 1;
        break;
      }
    }
    const gap = time && prevEnd != null ? time.start - prevEnd : 0;
    if (time) prevEnd = time.end;
    return {
      text: w.word,
      before: w.before,
      time,
      filler: fillers.has(i),
      rambling: rambleFrom >= 0 && w.start < rambleTo && w.end > rambleFrom,
      pauseBeforeSec: gap * 1000 >= LONG_PAUSE_MS ? gap : 0,
    };
  });
  const last = split[split.length - 1];
  return { tokens, tail: last ? text.slice(last.end) : text, firstWordSec: words[0]?.start ?? null };
}

const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

export default function AnswerPlayer({
  clip,
  autoPlay = false,
  onEnded,
}: {
  clip: AnswerClip;
  autoPlay?: boolean;
  onEnded?: () => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loadedSec, setLoadedSec] = useState<number | null>(null);
  const { tokens, tail, firstWordSec } = useMemo(() => buildTokens(clip), [clip]);

  const lastWordEnd = tokens.reduce((m, t) => (t.time ? Math.max(m, t.time.end) : m), 0);
  const duration = loadedSec ?? Math.max(clip.lengthMs ? clip.lengthMs / 1000 : 0, lastWordEnd);
  const pct = (sec: number) => `${duration ? Math.min(100, (sec / duration) * 100) : 0}%`;

  const ramblingSpan = useMemo(() => {
    const timed = tokens.filter((t) => t.rambling && t.time);
    return timed.length ? { start: timed[0].time!.start, end: timed[timed.length - 1].time!.end } : null;
  }, [tokens]);
  const ramblingWhole = !!clip.rambling?.flagged && !tokens.some((t) => t.rambling);

  useEffect(() => {
    if (autoPlay) audio.current?.play().catch(() => {});
  }, [autoPlay]);

  const seek = (sec: number) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, sec);
    setNow(a.currentTime);
    a.play().catch(() => {});
  };

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  };

  const fillerCount = tokens.filter((t) => t.filler).length;
  const pauseCount = tokens.filter((t) => t.pauseBeforeSec).length;
  const slowStart = firstWordSec != null && firstWordSec >= 3;

  return (
    <div className="flex flex-col gap-3">
      {clip.audioUrl && (
        <div className="flex items-center gap-3">
          <audio
            ref={audio}
            src={clip.audioUrl}
            preload="metadata"
            onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLoadedSec(e.currentTarget.duration)}
            onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              onEnded?.();
            }}
          />
          <button
            onClick={toggle}
            className="btn-primary h-9 w-9 shrink-0 px-0"
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? "❚❚" : "▶"}
          </button>

          {/* The timeline: click anywhere to jump there. */}
          <div
            className="relative h-9 flex-1 cursor-pointer overflow-hidden rounded-sm bg-ink/[0.06]"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              seek(((e.clientX - r.left) / r.width) * duration);
            }}
            role="slider"
            aria-label="Position in the answer"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(now)}
          >
            <div className="absolute inset-y-0 left-0 bg-navy/20" style={{ width: pct(now) }} />
            {slowStart && (
              <div
                className="absolute inset-y-0 left-0 bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(143_179_214/0.35)_4px_6px)]"
                style={{ width: pct(firstWordSec!) }}
                title={`Silence before the first word: ${firstWordSec!.toFixed(1)} s`}
              />
            )}
            {ramblingSpan && (
              <div
                className="absolute bottom-0 h-1.5 bg-[#f08a78]"
                style={{ left: pct(ramblingSpan.start), width: pct(ramblingSpan.end - ramblingSpan.start) }}
                title="Rambling (the analyzer's quote)"
              />
            )}
            {tokens.map((t, i) =>
              t.pauseBeforeSec && t.time ? (
                <div
                  key={`p${i}`}
                  className="absolute inset-y-0 bg-[repeating-linear-gradient(135deg,transparent_0_4px,rgb(143_179_214/0.35)_4px_6px)]"
                  style={{ left: pct(t.time.start - t.pauseBeforeSec), width: pct(t.pauseBeforeSec) }}
                  title={`Pause: ${t.pauseBeforeSec.toFixed(1)} s`}
                />
              ) : null,
            )}
            {tokens.map((t, i) =>
              t.filler && t.time ? (
                <div
                  key={`f${i}`}
                  className="absolute top-1 bottom-2 w-[3px] -translate-x-1/2 rounded-full bg-amber"
                  style={{ left: pct(t.time.start) }}
                  title={`Filler: "${t.text}" at ${fmt(t.time.start)}`}
                />
              ) : null,
            )}
            <div className="absolute inset-y-0 w-0.5 bg-ink" style={{ left: pct(now) }} />
          </div>
          <span className="w-20 shrink-0 text-right font-mono text-xs text-ink/55 tabular-nums">
            {fmt(now)} / {fmt(duration)}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] tracking-wide text-ink/55 uppercase">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-[3px] rounded-full bg-amber" /> Filler words · {fillerCount}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 bg-[repeating-linear-gradient(135deg,transparent_0_2px,rgb(143_179_214/0.7)_2px_3px)]" />
          Long pauses · {pauseCount}
          {slowStart && " + slow start"}
        </span>
        {clip.rambling?.flagged && (
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-3 bg-[#f08a78]" /> Rambling{ramblingWhole && " (whole answer)"}
          </span>
        )}
      </div>

      <p className={`leading-8 text-ink ${ramblingWhole ? "decoration-[#f08a78]/70" : ""}`}>
        {slowStart && (
          <span className="mr-1.5 rounded-sm bg-navy/15 px-1.5 py-0.5 font-mono text-[11px] text-navy">
            silence {firstWordSec!.toFixed(1)} s
          </span>
        )}
        {tokens.map((t, i) => {
          const current = !!t.time && playing && now >= t.time.start && now < t.time.end + 0.05;
          return (
            <span key={i}>
              {t.before}
              {t.pauseBeforeSec > 0 && (
                <span className="mx-1 rounded-sm bg-navy/15 px-1.5 py-0.5 font-mono text-[11px] text-navy">
                  pause {t.pauseBeforeSec.toFixed(1)} s
                </span>
              )}
              <span
                onClick={t.time && clip.audioUrl ? () => seek(t.time!.start) : undefined}
                className={[
                  "rounded-sm transition-colors",
                  t.time && clip.audioUrl ? "cursor-pointer hover:bg-ink/10" : "",
                  t.filler ? "bg-amber/25 px-0.5 text-amber" : "",
                  t.rambling ? "underline decoration-[#f08a78] decoration-wavy decoration-1 underline-offset-4" : "",
                  current ? "bg-navy text-paper" : "",
                ].join(" ")}
              >
                {t.text}
              </span>
            </span>
          );
        })}
        {tail}
      </p>
    </div>
  );
}
