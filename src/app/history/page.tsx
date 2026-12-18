import Link from "next/link";
import { requireAccount } from "@/lib/auth";
import { QUESTION_COUNT, type Interview } from "@/lib/interviews";
import { endStaleInterviews } from "@/lib/lifecycle";
import { createClient } from "@/lib/supabase/server";
import { formatDateET, STATUS_LABEL, STATUS_STYLE } from "@/lib/view";
import SignedInShell from "../SignedInShell";
import DeleteButton from "./DeleteButton";

// Reads the session per request: opt out of instant-navigation validation (Next docs: authentication-with-cache-
// components). The root layout's instant = false does not cover child pages.
export const instant = false;

type Row = { id: string; started_at: string; target_role: string | null; length: "short" | "standard"; status: Interview["status"] };

// H1: the user's own interviews, newest first, with date, target role, length and status.
// Read with the user's session: RLS returns only their own rows that they have not deleted (P1, H3).
export default async function History() {
  const account = await requireAccount();
  await endStaleInterviews(account.id);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("interviews")
    .select("id, started_at, target_role, length, status")
    .eq("owner_id", account.id)
    .is("deleted_by_user_at", null)
    .order("started_at", { ascending: false });
  if (error) throw new Error(`Could not load your interviews: ${error.message}`);
  const rows = (data ?? []) as Row[];

  const completed = rows.filter((r) => r.status === "completed").length;
  const stats = [
    ["Interviews", rows.length],
    ["Completed", completed],
    ["Ended early", rows.filter((r) => r.status === "ended_early").length],
  ] as const;

  return (
    <SignedInShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Your practice</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">History</h1>
        </div>
        <Link href="/setup" className="btn-primary">
          + New interview
        </Link>
      </div>

      {rows.length > 0 && (
        <div className="mt-6 grid grid-cols-3 gap-3">
          {stats.map(([label, value]) => (
            <div key={label} className="card px-4 py-3">
              <p className="text-xs text-slate-400">{label}</p>
              <p className="mt-0.5 text-2xl font-bold text-white tabular-nums">{value}</p>
            </div>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="card mt-8 p-10 text-center">
          <p className="text-lg font-semibold text-white">No interviews yet</p>
          <p className="mt-1 text-slate-400">Your practice interviews and their reports will show up here.</p>
          <Link href="/setup" className="btn-primary mt-5">
            Start your first interview
          </Link>
        </div>
      ) : (
        <ul className="mt-6 grid gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id} className="card flex flex-col gap-3 p-5 transition hover:border-white/20">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-white" title={r.target_role ?? undefined}>
                    {r.target_role ?? "General behavioral"}
                  </p>
                  <p className="mt-0.5 text-sm text-slate-400">
                    {formatDateET(r.started_at)} · {r.length === "short" ? "Short" : "Standard"}, {QUESTION_COUNT[r.length]}{" "}
                    questions
                  </p>
                </div>
                <span className={STATUS_STYLE[r.status]}>{STATUS_LABEL[r.status]}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                {r.status === "in_progress" ? (
                  <Link href={`/interview/${r.id}`} className="btn-primary px-4 py-2">
                    Continue
                  </Link>
                ) : (
                  <Link href={`/report/${r.id}`} className="btn-secondary px-4 py-2">
                    Report & recordings →
                  </Link>
                )}
                <span className="ml-auto">
                  <DeleteButton id={r.id} />
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SignedInShell>
  );
}
