import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { debugAllowed } from "@/lib/debug";
import { getOwnInterview, QUESTION_COUNT } from "@/lib/interviews";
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

  return (
    <SignedInShell wide>
      <p className="text-sm text-zinc-500 dark:text-zinc-300">
        Behavioral interview
        {interview.target_role && ` · ${interview.target_role}`} · {QUESTION_COUNT[interview.length]} questions
      </p>
      {interview.status === "in_progress" ? (
        <InterviewClient interviewId={interview.id} debug={debug} />
      ) : (
        <p className="mt-6 text-zinc-800 dark:text-zinc-100">
          This interview has ended ({ENDED[interview.status] ?? interview.status}). Your saved answers are kept.{" "}
          <Link href={`/report/${interview.id}`} className="underline">
            Open the report
          </Link>
        </p>
      )}
    </SignedInShell>
  );
}
