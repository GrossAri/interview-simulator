import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { debugAllowed } from "@/lib/debug";
import { getOwnInterview, QUESTION_COUNT } from "@/lib/interviews";
import { createClient } from "@/lib/supabase/server";
import SignedInShell from "../../SignedInShell";
import InterviewClient from "./InterviewClient";

// Reads the session per request: opt out of instant-navigation validation (Next docs: authentication-with-cache-
// components). The root layout's instant = false does not cover child pages.
export const instant = false;

const ENDED: Record<string, string> = { completed: "completed", ended_early: "ended early", failed: "failed" };

// Interview screen. Owner only: anyone else gets "not found" (P1).
export default async function Interview({ params, searchParams }: PageProps<"/interview/[id]">) {
  const account = await requireAccount();
  const { id } = await params;
  const debug = (await searchParams).debug === "1" && debugAllowed(account);
  const interview = await getOwnInterview(account.id, id);
  if (!interview) notFound();

  // The conversation so far, so a reload shows it again (the current unanswered question is added by the client).
  const { data: turns } = await (await createClient())
    .from("turns")
    .select("id, position, question_text, transcript")
    .eq("interview_id", interview.id)
    .order("position");
  const history = (turns ?? [])
    .filter((t) => t.transcript !== null)
    .flatMap((t) => [
      { id: t.id as string, who: "interviewer" as const, text: t.question_text as string },
      { id: `${t.id}-answer`, who: "you" as const, text: t.transcript as string },
    ]);

  return (
    <SignedInShell wide>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="pill border-zinc-300 bg-zinc-50 text-zinc-700">Behavioral interview</span>
        {interview.target_role && <span className="pill border-zinc-200 bg-zinc-50 text-zinc-600">{interview.target_role}</span>}
        <span className="pill border-zinc-200 bg-zinc-50 text-zinc-600">{QUESTION_COUNT[interview.length]} questions</span>
        {interview.job_description && <span className="pill border-teal-200 bg-teal-50 text-teal-800">Job description ✓</span>}
        {debug && <span className="pill border-amber-300 bg-amber-50 text-amber-800">Debug</span>}
      </div>
      {interview.status === "in_progress" ? (
        <InterviewClient interviewId={interview.id} debug={debug} history={history} />
      ) : (
        <div className="card card-pad mx-auto mt-10 max-w-xl text-center">
          <p className="text-zinc-800">This interview has ended ({ENDED[interview.status] ?? interview.status}). Your saved answers are kept.</p>
          <Link href={`/report/${interview.id}`} className="btn-primary mt-4">
            Open the report →
          </Link>
        </div>
      )}
    </SignedInShell>
  );
}
