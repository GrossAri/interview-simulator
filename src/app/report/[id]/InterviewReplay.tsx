"use client";

import { useState } from "react";
import AnswerPlayer, { type AnswerClip } from "./AnswerPlayer";

// The whole interview as one replay, in chapters: each is the interviewer's question, then the answer's audio
// with its live, highlighted transcript. Plays straight through; click a chapter to jump to it.
// The interviewer's voice is not saved (it is made on the fly), so questions appear as text.

export type Chapter = {
  id: string;
  number: number;
  followUp: boolean;
  question: string;
  clip: AnswerClip;
  labels: string[]; // e.g. "4 fillers", "Rambling", "Slow start"
  flagged: boolean;
};

export default function InterviewReplay({ chapters }: { chapters: Chapter[] }) {
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(false);
  const total = chapters.reduce((s, c) => s + Math.max(c.clip.lengthMs ?? 0, 5_000), 0);
  const current = chapters[at];

  const go = (i: number, play: boolean) => {
    setAt(i);
    setAuto(play);
  };

  return (
    <section id="replay" className="card mt-8 scroll-mt-24 p-6 sm:p-8" aria-label="Interview replay">
      <p className="eyebrow">Breakdown</p>
      <h2 className="mt-1 text-2xl font-semibold text-fg">Replay the interview</h2>
      <p className="mt-1 text-sm text-fg/55">
        Every question and answer in order. Words light up as they are said; fillers, pauses and rambling are marked.
      </p>

      {/* The chapter strip: one block per answer, as wide as the answer was long. */}
      <div className="mt-5 flex h-10 gap-0.5 overflow-hidden rounded-sm">
        {chapters.map((c, i) => (
          <button
            key={c.id}
            onClick={() => go(i, true)}
            style={{ flexGrow: Math.max(c.clip.lengthMs ?? 0, 5_000) / total }}
            className={`relative min-w-6 basis-0 px-1.5 text-left font-mono text-[11px] transition-colors ${
              i === at ? "bg-info text-on-fg" : i < at ? "bg-info/30 text-fg/80" : "bg-fg/10 text-fg/60 hover:bg-fg/15"
            }`}
            title={c.question}
          >
            {c.number}
            {c.flagged && <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-accent" />}
          </button>
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[16rem_1fr]">
        <ol className="hidden max-h-[28rem] flex-col gap-1 overflow-y-auto pr-1 lg:flex">
          {chapters.map((c, i) => (
            <li key={c.id}>
              <button
                onClick={() => go(i, false)}
                className={`w-full rounded-sm px-3 py-2 text-left text-sm transition-colors ${
                  i === at ? "bg-fg/10 text-fg" : "text-fg/60 hover:bg-fg/[0.05]"
                }`}
              >
                <span className="font-mono text-[11px] text-fg/45 uppercase">
                  {c.number} · {c.followUp ? "Follow-up" : "Question"}
                </span>
                <span className="mt-0.5 line-clamp-2 block">{c.question}</span>
                {c.labels.length > 0 && (
                  <span className="mt-1 flex flex-wrap gap-1">
                    {c.labels.map((l) => (
                      <span key={l} className="pill border-accent/50 text-accent">
                        {l}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ol>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-info text-[11px] font-semibold text-on-fg">
              AI
            </span>
            <p className="rounded-sm bg-fg/[0.05] px-4 py-3 text-fg">{current.question}</p>
          </div>
          <AnswerPlayer
            key={current.id}
            clip={current.clip}
            autoPlay={auto}
            onEnded={() => at + 1 < chapters.length && go(at + 1, true)}
          />
          <div className="flex justify-between">
            <button onClick={() => go(at - 1, false)} disabled={at === 0} className="btn-secondary">
              ← Previous
            </button>
            <button onClick={() => go(at + 1, auto)} disabled={at + 1 >= chapters.length} className="btn-secondary">
              Next →
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
