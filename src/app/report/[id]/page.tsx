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
import { formatDateET, loadInterviewView, STATUS_LABEL, STATUS_STYLE, type AiCall, type ViewTurn } from "@/lib/view";
import { describeVoice, type VoiceSummary } from "@/lib/voice";
import SignedInShell from "../../SignedInShell";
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
  const answered = turns.filter((t) => t.transcript);
  const notes = new Map((report?.answer_notes ?? []).map((n) => [n.turn_id, n]));
  const answerNumber = new Map(answered.map((t, i) => [t.id, i + 1]));

  return (
    <SignedInShell>
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">Interview report</h1>
          <span className={`rounded-full border px-2.5 py-0.5 text-sm ${STATUS_STYLE[interview.status]}`}>
            {STATUS_LABEL[interview.status]}
          </span>
          {interview.deleted_by_user_at && (
            <span className="rounded-full border border-zinc-300 dark:border-zinc-600 bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 text-sm text-zinc-700 dark:text-zinc-200">
              Deleted by user {formatDateET(interview.deleted_by_user_at)}
            </span>
          )}
        </div>
        <p className="text-sm text-zinc-500 dark:text-zinc-300">
          Behavioral · {interview.target_role ?? "No target role"} · {interview.length === "short" ? "Short" : "Standard"} (
          {QUESTION_COUNT[interview.length]} questions) · {formatDateET(interview.started_at)}
        </p>
        {!isOwner && (
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Interviewee: <b>{interview.owner?.name ?? "–"}</b> ({interview.owner?.email ?? interview.owner_id})
          </p>
        )}
      </header>

      {interview.status === "in_progress" ? (
        <p className="mt-6 rounded-md border p-4">
          This interview is still running.{" "}
          {isOwner && (
            <Link href={`/interview/${interview.id}`} className="underline">
              Continue it
            </Link>
          )}
        </p>
      ) : !answered.length ? (
        <p className="mt-6 rounded-md border p-4 text-zinc-700 dark:text-zinc-200">
          {interview.status === "failed"
            ? "This interview failed before any answer was saved, so there is no report."
            : "No answers were given in this interview, so there is nothing to report."}
        </p>
      ) : report ? (
        <section className="mt-6 rounded-lg border-2 border-black dark:border-white p-6">
          <h2 className="text-xl font-semibold">Top 3 things to fix</h2>
          <ol className="mt-4 flex flex-col gap-4">
            {report.top_fixes.map((f, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-black dark:bg-white dark:text-black text-sm text-white">
                  {i + 1}
                </span>
                <div>
                  <p className="font-semibold">
                    {f.title}{" "}
                    <a href={`#answer-${f.answer}`} className="text-sm font-normal text-zinc-500 dark:text-zinc-300 underline">
                      Answer {f.answer}
                    </a>
                  </p>
                  <p className="mt-1 text-zinc-700 dark:text-zinc-200">{f.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <div className="mt-6">
          <ReportGenerator interviewId={interview.id} />
        </div>
      )}

      {interview.status === "failed" && answered.length > 0 && (
        <p className="mt-4 text-sm text-red-800 dark:text-red-300">
          This interview failed partway through (an AI service error). The report covers the answers that were saved.
        </p>
      )}

      <div className="mt-8 flex flex-col gap-6">
        {turns.map((t) => (
          <AnswerCard key={t.id} turn={t} number={answerNumber.get(t.id) ?? null} note={notes.get(t.id) ?? null} />
        ))}
      </div>

      {report && (
        <section className="mt-8 rounded-lg border p-6">
          <h2 className="text-lg font-semibold">Rate this report</h2>
          {isOwner ? (
            <div className="mt-3">
              <RatingForm reportId={report.id} saved={rating} />
            </div>
          ) : (
            <p className="mt-2 text-zinc-700 dark:text-zinc-200">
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


      {view.aiCalls && <AiCallLog calls={view.aiCalls} report={report} reportCount={view.reportCount} />}

      <p className="mt-8">
        <Link href={isOwner ? "/history" : "/team"} className="underline">
          ← Back to {isOwner ? "History" : "Team view"}
        </Link>
      </p>
    </SignedInShell>
  );
}

function AnswerCard({ turn, number, note }: { turn: ViewTurn; number: number | null; note: AnswerNote | null }) {
  const label = turn.kind === "follow_up" ? "Follow-up" : "Question";
  return (
    <article id={number ? `answer-${number}` : undefined} className="scroll-mt-6 rounded-lg border p-6">
      <p className="text-sm text-zinc-500 dark:text-zinc-300">
        {number ? `Answer ${number}` : "Not answered"} · {label}
      </p>
      <p className="mt-1 font-medium">{turn.question_text}</p>

      {note && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-zinc-800 dark:text-zinc-100">{note.note}</p>
          <blockquote className="border-l-4 border-zinc-300 dark:border-zinc-600 pl-4 text-zinc-700 dark:text-zinc-200 italic">“{note.quote}”</blockquote>
          {note.strength && (
            <p className="text-sm text-green-800 dark:text-green-300">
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
          {turn.audioUrl ? (
            <audio controls preload="none" src={turn.audioUrl} className="w-full" />
          ) : (
            turn.audio_path && <p className="text-sm text-red-800 dark:text-red-300">The audio could not be loaded.</p>
          )}
          <details open={!note}>
            <summary className="cursor-pointer text-sm text-zinc-600 dark:text-zinc-300">Full transcript</summary>
            <p className="mt-2 whitespace-pre-wrap text-zinc-800 dark:text-zinc-100">{turn.transcript}</p>
          </details>
        </div>
      )}
    </article>
  );
}

function Tile({ label, value, flag, children }: { label: string; value: string; flag: string | null; children?: React.ReactNode }) {
  return (
    <div className={`rounded-md border p-3 ${flag ? "border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950" : "bg-zinc-50 dark:bg-zinc-900"}`}>
      <p className="text-xs text-zinc-500 dark:text-zinc-300 uppercase">{label}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
      {flag && <p className="mt-1 text-xs font-medium text-red-800 dark:text-red-300">⚑ {flag}</p>}
      {children}
    </div>
  );
}

function MeasureGrid({ m, rambling }: { m: Measures; rambling: AnswerNote["rambling"] }) {
  const which = Object.entries(m.fillers)
    .map(([k, v]) => `${k} ×${v}`)
    .join(", ");
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile
        label="Filler words"
        value={`${m.fillerCount} (${m.fillersPerMinute}/min)`}
        flag={m.flags.fillers ? `More than ${FILLER_PER_MINUTE_LIMIT} per minute` : null}
      >
        {which && <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-300">{which}</p>}
      </Tile>
      <Tile
        label="Answer length"
        value={formatDuration(m.answerLengthMs)}
        flag={m.flags.length === "short" ? "Under 30 seconds" : m.flags.length === "long" ? "Over 2 minutes" : null}
      />
      <Tile label="Rambling" value={rambling.flagged ? "Yes" : "No"} flag={rambling.flagged ? rambling.reason || "Rambling" : null}>
        {rambling.flagged && rambling.quote && <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300 italic">“{rambling.quote}”</p>}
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
      <span className="text-zinc-500 dark:text-zinc-300">STAR structure:</span>
      {parts.map(([name, ok]) => (
        <span
          key={name}
          className={`rounded-full border px-2.5 py-0.5 ${ok ? "border-green-300 dark:border-green-700 bg-green-50 dark:bg-green-950 text-green-800 dark:text-green-300" : "border-zinc-300 dark:border-zinc-600 text-zinc-500 dark:text-zinc-300 line-through"}`}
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
    <p className={`text-sm ${d.monotone ? "text-amber-800 dark:text-amber-200" : "text-zinc-600 dark:text-zinc-300"}`}>
      <span className="text-zinc-500 dark:text-zinc-300">Voice (extra):</span>{" "}
      {d.pitch && (
        <>
          {d.pitch} ({v.pitchVariationSt} semitones around {v.pitchMedianHz} Hz)
        </>
      )}
      {d.pitch && d.loudness && " · "}
      {d.loudness}
      {d.monotone && " · Try stressing key words and letting your voice rise and fall."}
    </p>
  );
}

function Delivery({ d }: { d: Measures["delivery"] }) {
  if (d.wordsPerMinute == null && !d.longPauses) return null;
  const pace =
    d.wordsPerMinute == null ? null : d.wordsPerMinute < 110 ? "slow" : d.wordsPerMinute > 170 ? "fast" : "steady";
  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-300">
      <span className="text-zinc-500 dark:text-zinc-300">Delivery (extra):</span>{" "}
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
    <section className="mt-8 rounded-lg border p-6">
      <h2 className="text-lg font-semibold">AI call log (staff only)</h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
        {calls.length} calls · ${total.toFixed(4)} total
        {report && ` · report: ${report.prompt_version}, ${report.model} (${reportCount} report${reportCount === 1 ? "" : "s"} on file)`}
      </p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-zinc-500 dark:text-zinc-300">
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
                <td className="py-1 pr-3 whitespace-nowrap">{formatDateET(c.created_at).replace(/^.*?, \d{4}, /, "")}</td>
                <td className="pr-3">{c.step}</td>
                <td className="pr-3">
                  {c.model}
                  {c.prompt_version && <span className="text-zinc-500 dark:text-zinc-300"> · {c.prompt_version}</span>}
                </td>
                <td className="pr-3 tabular-nums">{c.response_ms ?? "–"}</td>
                <td className="pr-3 tabular-nums">{c.cost_usd != null ? `$${Number(c.cost_usd).toFixed(4)}` : "–"}</td>
                <td>
                  {c.error ? <span className="text-red-800 dark:text-red-300">Error: {c.error}</span> : <span className="text-green-800 dark:text-green-300">OK</span>}
                  <details>
                    <summary className="cursor-pointer text-xs text-zinc-500 dark:text-zinc-300">input / output</summary>
                    <pre className="mt-1 max-h-64 max-w-xl overflow-auto rounded bg-zinc-100 dark:bg-zinc-800 p-2 text-xs whitespace-pre-wrap">
                      {JSON.stringify({ input: c.input, output: c.output }, null, 2)}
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
