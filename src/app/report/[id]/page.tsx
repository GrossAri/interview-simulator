import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { QUESTION_COUNT } from "@/lib/interviews";
import {
  FILLER_PER_MINUTE_LIMIT,
  formatDuration,
  LONG_PAUSE_MS,
  SLOW_START_MS,
  type Measures,
} from "@/lib/measures";
import type { AnswerNote } from "@/lib/report";
import {
  formatDateET,
  loadInterviewView,
  STATUS_LABEL,
  STATUS_STYLE,
  type AiCall,
  type ViewTurn,
} from "@/lib/view";
import { describeVoice, type VoiceSummary } from "@/lib/voice";
import SignedInShell from "../../SignedInShell";
import AnswerPlayer, { type AnswerClip } from "./AnswerPlayer";
import InterviewReplay, { type Chapter } from "./InterviewReplay";
import RatingForm from "./RatingForm";
import ReportGenerator from "./ReportGenerator";

// Reads the session per request: opt out of instant-navigation validation (Next docs: authentication-with-cache-
// components). The root layout's instant = false does not cover child pages.
export const instant = false;

// Report screen (F1–F5) and the saved interview (H2): leads with the 3 fixes, then each answer with its note,
// quote, the four measures and flags, the audio and the full transcript. Opened from History by the owner,
// and from Team view by staff, who also see the owner, the deleted mark and the AI call log (T1).
// Anyone else gets "not found" (P1): the read goes through RLS.
export default async function Report({ params }: PageProps<"/report/[id]">) {
  const account = await requireAccount();
  const { id } = await params;
  const view = await loadInterviewView(id, { withAiCalls: account.isStaff }); // T1: staff also see the AI call log
  if (!view) notFound();

  const { interview, turns, report, rating } = view;
  const isOwner = interview.owner_id === account.id;
  const yourQuestions =
    turns.find((t) => t.kind === "your_questions" && t.transcript) ?? null;
  const graded = turns.filter((t) => t.kind !== "your_questions");
  const answered = graded.filter((t) => t.transcript);
  const notes = new Map(
    (report?.answer_notes ?? []).map((n) => [n.turn_id, n]),
  );
  const answerNumber = new Map(answered.map((t, i) => [t.id, i + 1]));
  const chapters: Chapter[] = answered.map((t, i) => {
    const note = notes.get(t.id) ?? null;
    return {
      id: t.id,
      number: i + 1,
      followUp: t.kind === "follow_up",
      question: t.question_text,
      clip: clipOf(t, note),
      ...labelsOf(note),
    };
  });

  return (
    <SignedInShell wide>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="page-title">Interview report</h1>
          <span className={STATUS_STYLE[interview.status]}>
            {STATUS_LABEL[interview.status]}
          </span>
          {interview.deleted_by_user_at && (
            <span className="pill border-ink/25 bg-sheet text-ink/70">
              Deleted by user {formatDateET(interview.deleted_by_user_at)}
            </span>
          )}
        </div>
        <p className="text-sm text-ink/55">
          Behavioral · {interview.target_role ?? "No target role"} ·{" "}
          {interview.length === "short" ? "Short" : "Standard"} (
          {QUESTION_COUNT[interview.length]} questions) ·{" "}
          {formatDateET(interview.started_at)}
        </p>
        {!isOwner && (
          <p className="text-sm text-ink/55">
            Interviewee: <b>{interview.owner?.name ?? "–"}</b> (
            {interview.owner?.email ?? interview.owner_id})
          </p>
        )}
      </header>

      <div className="mt-2 lg:grid lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-10">
        <ReportNav
          hasReport={!!report}
          answers={answered.length}
          replay={!!report && chapters.some((c) => c.clip.audioUrl)}
          staff={!!view.aiCalls}
          yourQuestionsShown={!!yourQuestions}
        />
        <div className="min-w-0">
          {interview.status === "in_progress" ? (
            <p className="card mt-6 p-4">
              This interview is still running.{" "}
              {isOwner && (
                <Link href={`/interview/${interview.id}`} className="underline">
                  Continue it
                </Link>
              )}
            </p>
          ) : !answered.length ? (
            <p className="card mt-6 p-4 text-ink/70">
              {interview.status === "failed"
                ? "This interview failed before any answer was saved, so there is no report."
                : "No answers were given in this interview, so there is nothing to report."}
            </p>
          ) : report ? (
            <>
              <OverallScore notes={report.answer_notes} />
              <section
                id="fixes"
                className="card mt-6 scroll-mt-24 border-ink/25 p-6 sm:p-8"
              >
                <p className="eyebrow">Start here</p>
                <h2 className="mt-1 text-2xl font-bold text-ink">
                  Top 3 things to fix
                </h2>
                <ol className="mt-5 grid gap-4 md:grid-cols-3">
                  {report.top_fixes.map((f, i) => (
                    <li
                      key={i}
                      className="flex flex-col gap-2 rounded-xl bg-paper p-4"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sage text-sm font-bold text-[#fff]">
                        {i + 1}
                      </span>
                      <div>
                        <p className="font-semibold">
                          {f.title}{" "}
                          <a
                            href={`#answer-${f.answer}`}
                            className="text-sm font-normal text-ink/55 underline"
                          >
                            Answer {f.answer}
                          </a>
                        </p>
                        <p className="mt-1 text-ink/70">{f.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          ) : (
            <div className="mt-6">
              <ReportGenerator interviewId={interview.id} />
            </div>
          )}

          {interview.status === "failed" && answered.length > 0 && (
            <p className="mt-4 text-sm text-[#f08a78]">
              This interview failed partway through (an AI service error). The
              report covers the answers that were saved.
            </p>
          )}

          {report ? (
            <>
              {chapters.some((c) => c.clip.audioUrl) && (
                <InterviewReplay chapters={chapters} />
              )}
              <div className="mt-8 flex flex-col gap-6">
                {graded.map((t) => (
                  <AnswerCard
                    key={t.id}
                    turn={t}
                    number={answerNumber.get(t.id) ?? null}
                    note={notes.get(t.id) ?? null}
                  />
                ))}
              </div>
            </>
          ) : (
            answered.length > 0 && (
              // While the report is written (or if it failed), the answers stay reachable but out of the way.
              <details className="mt-8">
                <summary className="cursor-pointer text-sm text-ink/55">
                  Show your answers while you wait
                </summary>
                <div className="mt-4 flex flex-col gap-6">
                  {graded.map((t) => (
                    <AnswerCard
                      key={t.id}
                      turn={t}
                      number={answerNumber.get(t.id) ?? null}
                      note={null}
                    />
                  ))}
                </div>
              </details>
            )
          )}

          {yourQuestions && (
            <section id="your-questions" className="card mt-8 scroll-mt-24 p-6">
              <p className="eyebrow">Your questions</p>
              <h2 className="mt-1 text-lg font-semibold text-ink">
                {yourQuestions.question_text}
              </h2>
              <p className="mt-3 text-ink">
                <span className="font-semibold text-sage">You: </span>
                {yourQuestions.transcript}
              </p>
              {yourQuestions.reply_text && (
                <p className="mt-3 text-ink/80">
                  <span className="font-semibold text-navy">Interviewer: </span>
                  {yourQuestions.reply_text}
                </p>
              )}
              <p className="mt-3 text-xs text-ink/45">
                Not scored. Asking one or two thoughtful questions about the
                role is a good habit.
              </p>
            </section>
          )}

          {report && (
            <section id="rating" className="card mt-8 scroll-mt-24 p-6">
              <h2 className="text-lg font-semibold text-ink">
                Rate this report
              </h2>
              {isOwner ? (
                <div className="mt-3">
                  <RatingForm reportId={report.id} saved={rating} />
                </div>
              ) : (
                <p className="mt-2 text-ink/70">
                  {rating ? (
                    <>
                      Rated <b>{rating.score} / 5</b>
                      {rating.comment && <> · “{rating.comment}”</>}
                    </>
                  ) : (
                    "Not rated yet."
                  )}
                </p>
              )}
            </section>
          )}

          {view.aiCalls && (
            <AiCallLog
              calls={view.aiCalls}
              report={report}
              reportCount={view.reportCount}
            />
          )}

          <p className="mt-8">
            <Link
              href={isOwner ? "/history" : "/team"}
              className="btn-secondary"
            >
              ← Back to {isOwner ? "History" : "Team view"}
            </Link>
          </p>
        </div>
      </div>
    </SignedInShell>
  );
}

// The report's sections, for jumping around a long report. Sticky beside the report on large screens.
function ReportNav({
  hasReport,
  answers,
  replay,
  staff,
  yourQuestionsShown,
}: {
  hasReport: boolean;
  answers: number;
  replay: boolean;
  staff: boolean;
  yourQuestionsShown: boolean;
}) {
  const link =
    "block rounded-sm px-2 py-1 text-sm text-ink/60 hover:bg-ink/[0.05] hover:text-ink";
  return (
    <nav
      aria-label="Report sections"
      className="sticky top-24 hidden self-start lg:block"
    >
      <p className="eyebrow px-2">On this page</p>
      <ul className="mt-2 flex flex-col gap-0.5 border-l border-ink/15 pl-1">
        {hasReport && (
          <>
            <li>
              <a className={link} href="#overall">
                Overall score
              </a>
            </li>
            <li>
              <a className={link} href="#fixes">
                Top 3 fixes
              </a>
            </li>
            {replay && (
              <li>
                <a className={link} href="#replay">
                  Replay
                </a>
              </li>
            )}
            {Array.from({ length: answers }, (_, i) => (
              <li key={i}>
                <a
                  className={`${link} pl-4 font-mono text-xs`}
                  href={`#answer-${i + 1}`}
                >
                  Answer {i + 1}
                </a>
              </li>
            ))}
            {yourQuestionsShown && (
              <li>
                <a className={link} href="#your-questions">
                  Your questions
                </a>
              </li>
            )}
            <li>
              <a className={link} href="#rating">
                Rate this report
              </a>
            </li>
          </>
        )}
        {staff && (
          <li>
            <a className={link} href="#ai-calls">
              AI call log
            </a>
          </li>
        )}
      </ul>
    </nav>
  );
}

// One overall score out of 10, computed in code from what the report measured (not a second AI opinion):
// each answer starts at 10 and loses points for each missing STAR part (1.5), rambling (2), too many fillers (1.5),
// a slow start (1) and a length flag (1). The overall score is the average over the answers.
function answerScore(n: AnswerNote): number {
  const missing = Object.values(n.star).filter((v) => !v).length;
  let s = 10 - 1.5 * missing;
  if (n.rambling.flagged) s -= 2;
  if (n.measures.flags.fillers) s -= 1.5;
  if (n.measures.flags.slowStart) s -= 1;
  if (n.measures.flags.length) s -= 1;
  return Math.max(0, Math.min(10, s));
}

function OverallScore({ notes }: { notes: AnswerNote[] }) {
  if (!notes.length) return null;
  const score =
    Math.round(
      (notes.reduce((a, n) => a + answerScore(n), 0) / notes.length) * 10,
    ) / 10;
  const verdict =
    score >= 8.5
      ? "Interview-ready"
      : score >= 7
        ? "Solid, with a few habits to fix"
        : score >= 5
          ? "Getting there"
          : "Needs practice";
  const starTotal = notes.length * 4;
  const starHit = notes.reduce(
    (a, n) => a + Object.values(n.star).filter(Boolean).length,
    0,
  );
  const fillerFlags = notes.filter((n) => n.measures.flags.fillers).length;
  const rambling = notes.filter((n) => n.rambling.flagged).length;
  return (
    <section
      id="overall"
      className="card mt-8 flex scroll-mt-24 flex-col gap-6 p-6 sm:flex-row sm:items-center sm:p-8"
    >
      <div className="flex items-baseline gap-1">
        <span className="font-display text-7xl font-semibold text-amber">
          {score.toFixed(1)}
        </span>
        <span className="text-xl text-ink/45">/ 10</span>
      </div>
      <div className="min-w-0">
        <p className="eyebrow">Overall</p>
        <p className="mt-1 text-xl font-semibold text-ink">{verdict}</p>
        <p className="mt-2 text-sm text-ink/60">
          STAR parts covered {starHit} of {starTotal} · rambling in {rambling}{" "}
          of {notes.length} answers · too many fillers in {fillerFlags}. Each
          answer starts at 10 and loses points for what the report flags.
        </p>
      </div>
    </section>
  );
}

// What the answer player needs from a saved turn and its report note.
function clipOf(turn: ViewTurn, note: AnswerNote | null): AnswerClip {
  return {
    audioUrl: turn.audioUrl,
    transcript: turn.transcript ?? "",
    words: turn.words ?? null,
    lengthMs: turn.answer_length_ms,
    rambling: note
      ? { flagged: note.rambling.flagged, quote: note.rambling.quote }
      : null,
  };
}

// The short labels on a replay chapter, from the report's measures.
function labelsOf(note: AnswerNote | null): {
  labels: string[];
  flagged: boolean;
} {
  if (!note) return { labels: [], flagged: false };
  const m = note.measures;
  const labels: string[] = [];
  if (m.fillerCount)
    labels.push(`${m.fillerCount} filler${m.fillerCount === 1 ? "" : "s"}`);
  if (note.rambling.flagged) labels.push("Rambling");
  if (m.flags.slowStart) labels.push("Slow start");
  if (m.delivery.longPauses)
    labels.push(
      `${m.delivery.longPauses} long pause${m.delivery.longPauses === 1 ? "" : "s"}`,
    );
  if (m.flags.length)
    labels.push(m.flags.length === "short" ? "Short" : "Long");
  return {
    labels,
    flagged:
      m.flags.fillers ||
      note.rambling.flagged ||
      m.flags.slowStart ||
      !!m.flags.length,
  };
}

function AnswerCard({
  turn,
  number,
  note,
}: {
  turn: ViewTurn;
  number: number | null;
  note: AnswerNote | null;
}) {
  const label = turn.kind === "follow_up" ? "Follow-up" : "Question";
  return (
    <article
      id={number ? `answer-${number}` : undefined}
      className="card scroll-mt-24 p-6"
    >
      <p className="text-sm text-ink/55">
        {number ? `Answer ${number}` : "Not answered"} · {label}
      </p>
      <p className="mt-1 text-lg font-semibold text-ink">
        {turn.question_text}
      </p>

      {note && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-ink">{note.note}</p>
          <blockquote className="rounded-r-lg border-l-4 border-amber bg-amber/10 py-2 pl-4 text-ink italic">
            “{note.quote}”
          </blockquote>
          {note.strength && (
            <p className="text-sm text-sage">
              <b>Strength:</b> {note.strength}
            </p>
          )}
          <MeasureGrid m={note.measures} rambling={note.rambling} />
          <Star star={note.star} />
          <Delivery d={note.measures.delivery} />
          {turn.voice && <Voice v={turn.voice} />}
        </div>
      )}

      {turn.transcript && (
        <div className="mt-4 flex flex-col gap-3">
          {!turn.audioUrl && turn.audio_path && (
            <p className="text-sm text-[#f08a78]">
              The audio could not be loaded.
            </p>
          )}
          <AnswerPlayer clip={clipOf(turn, note)} />
        </div>
      )}
    </article>
  );
}

function Tile({
  label,
  value,
  flag,
  children,
}: {
  label: string;
  value: string;
  flag: string | null;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={`rounded-xl border p-3.5 ${flag ? "border-amber/40 bg-amber/10" : "border-ink/15 bg-sheet"}`}
    >
      <p className="text-xs text-ink/55 uppercase">{label}</p>
      <p className="mt-1 text-xl font-bold text-ink">{value}</p>
      {flag && <p className="mt-1 text-xs font-medium text-amber">⚑ {flag}</p>}
      {children}
    </div>
  );
}

function MeasureGrid({
  m,
  rambling,
}: {
  m: Measures;
  rambling: AnswerNote["rambling"];
}) {
  const which = Object.entries(m.fillers)
    .map(([k, v]) => `${k} ×${v}`)
    .join(", ");
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile
        label="Filler words"
        value={`${m.fillerCount} (${m.fillersPerMinute}/min)`}
        flag={
          m.flags.fillers
            ? `More than ${FILLER_PER_MINUTE_LIMIT} per minute`
            : null
        }
      >
        {which && <p className="mt-1 text-xs text-ink/55">{which}</p>}
      </Tile>
      <Tile
        label="Answer length"
        value={formatDuration(m.answerLengthMs)}
        flag={
          m.flags.length === "short"
            ? "Under 30 seconds"
            : m.flags.length === "long"
              ? "Over 2 minutes"
              : null
        }
      />
      <Tile
        label="Rambling"
        value={rambling.flagged ? "Yes" : "No"}
        flag={rambling.flagged ? rambling.reason || "Rambling" : null}
      >
        {rambling.flagged && rambling.quote && (
          <p className="mt-1 text-xs text-ink/55 italic">“{rambling.quote}”</p>
        )}
      </Tile>
      <Tile
        label="Time to start"
        value={formatDuration(m.timeToStartMs)}
        flag={m.flags.slowStart ? `Over ${SLOW_START_MS / 1000} seconds` : null}
      />
    </div>
  );
}

function Star({ star }: { star: AnswerNote["star"] }) {
  const parts = [
    ["Situation", star.situation],
    ["Task", star.task],
    ["Action", star.action],
    ["Result", star.result],
  ] as const;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-ink/55">STAR structure:</span>
      {parts.map(([name, ok]) => (
        <span
          key={name}
          className={`pill ${ok ? "border-sage/30 bg-sage/10 text-sage" : "border-ink/15 text-ink/55 line-through"}`}
        >
          {ok ? "✓" : "✗"} {name}
        </span>
      ))}
    </div>
  );
}

// Voice analysis (extra): pitch and loudness measured in the browser while the user answered.
function Voice({ v }: { v: VoiceSummary }) {
  const d = describeVoice(v);
  if (!d.pitch && !d.loudness) return null;
  return (
    <p className={`text-sm ${d.monotone ? "text-amber" : "text-ink/55"}`}>
      <span className="text-ink/55">Voice (extra):</span>{" "}
      {d.pitch && (
        <>
          {d.pitch} ({v.pitchVariationSt} semitones around {v.pitchMedianHz} Hz)
        </>
      )}
      {d.pitch && d.loudness && " · "}
      {d.loudness}
      {d.monotone &&
        " · Try stressing key words and letting your voice rise and fall."}
    </p>
  );
}

function Delivery({ d }: { d: Measures["delivery"] }) {
  if (d.wordsPerMinute == null && !d.longPauses) return null;
  const pace =
    d.wordsPerMinute == null
      ? null
      : d.wordsPerMinute < 110
        ? "slow"
        : d.wordsPerMinute > 170
          ? "fast"
          : "steady";
  return (
    <p className="text-sm text-ink/55">
      <span className="text-ink/55">Delivery (extra):</span>{" "}
      {d.wordsPerMinute != null && (
        <>
          pace {d.wordsPerMinute} words/min ({pace})
        </>
      )}
      {" · "}
      {d.longPauses
        ? `${d.longPauses} pause${d.longPauses > 1 ? "s" : ""} of ${LONG_PAUSE_MS / 1000}+ s (longest ${formatDuration(d.longestPauseMs)})`
        : "no long pauses"}
    </p>
  );
}

// T1: every AI call of this interview, with errors, time, cost, and input and output on demand. Staff only
// (the ai_calls table is staff-only under RLS too).
function AiCallLog({
  calls,
  report,
  reportCount,
}: {
  calls: AiCall[];
  report: { prompt_version: string; model: string } | null;
  reportCount: number;
}) {
  const total = calls.reduce((s, c) => s + Number(c.cost_usd ?? 0), 0);
  return (
    <section id="ai-calls" className="card mt-8 scroll-mt-24 p-6">
      <h2 className="text-lg font-semibold text-ink">
        AI call log (staff only)
      </h2>
      <p className="mt-1 text-sm text-ink/55">
        {calls.length} calls · ${total.toFixed(4)} total
        {report &&
          ` · report: ${report.prompt_version}, ${report.model} (${reportCount} report${reportCount === 1 ? "" : "s"} on file)`}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-ink/55">
            <tr>
              <th className="py-1 pr-3">Time (ET)</th>
              <th className="pr-3">Step</th>
              <th className="pr-3">Model · prompt</th>
              <th className="pr-3">ms</th>
              <th className="pr-3">Cost</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((c) => (
              <tr key={c.id} className="border-t align-top">
                <td className="py-1 pr-3 whitespace-nowrap">
                  {formatDateET(c.created_at).replace(/^.*?, \d{4}, /, "")}
                </td>
                <td className="pr-3">{c.step}</td>
                <td className="pr-3">
                  {c.model}
                  {c.prompt_version && (
                    <span className="text-ink/55"> · {c.prompt_version}</span>
                  )}
                </td>
                <td className="pr-3 tabular-nums">{c.response_ms ?? "–"}</td>
                <td className="pr-3 tabular-nums">
                  {c.cost_usd != null
                    ? `$${Number(c.cost_usd).toFixed(4)}`
                    : "–"}
                </td>
                <td>
                  {c.error ? (
                    <span className="text-[#f08a78]">Error: {c.error}</span>
                  ) : (
                    <span className="text-sage">OK</span>
                  )}
                  <details>
                    <summary className="cursor-pointer text-xs text-ink/55">
                      input / output
                    </summary>
                    <pre className="mt-1 max-h-64 max-w-xl overflow-auto rounded bg-paper p-2 text-xs whitespace-pre-wrap">
                      {JSON.stringify(
                        { input: c.input, output: c.output },
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
