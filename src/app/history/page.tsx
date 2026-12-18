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

  return (
    <SignedInShell>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">History</h1>
        <Link href="/setup" className="rounded-md bg-black dark:bg-white dark:text-black px-4 py-2 text-sm text-white">
          New interview
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="mt-4 text-zinc-600 dark:text-zinc-300">
          No interviews yet. <Link href="/setup" className="underline">Start your first one.</Link>
        </p>
      ) : (
        <ul className="mt-6 flex flex-col divide-y rounded-lg border">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-2 p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-medium">{formatDateET(r.started_at)}</span>
                <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_STYLE[r.status]}`}>
                  {STATUS_LABEL[r.status]}
                </span>
              </div>
              <p className="text-sm text-zinc-600 dark:text-zinc-300">
                {r.target_role ?? "No target role"} · {r.length === "short" ? "Short" : "Standard"} (
                {QUESTION_COUNT[r.length]} questions)
              </p>
              <div className="flex flex-wrap items-center gap-4">
                {r.status === "in_progress" ? (
                  <Link href={`/interview/${r.id}`} className="text-sm underline">
                    Continue
                  </Link>
                ) : (
                  <Link href={`/report/${r.id}`} className="text-sm underline">
                    Open report and recordings
                  </Link>
                )}
                <DeleteButton id={r.id} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </SignedInShell>
  );
}
