import { notFound } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { getOwnInterview, QUESTION_COUNT } from "@/lib/interviews";
import SignedInShell from "../../SignedInShell";
import InterviewClient from "./InterviewClient";

// Interview screen. Owner only: anyone else gets "not found" (P1).
export default async function Interview({ params }: PageProps<"/interview/[id]">) {
  const account = await requireAccount();
  const { id } = await params;
  const interview = await getOwnInterview(account.id, id);
  if (!interview) notFound();

  return (
    <SignedInShell>
      <p className="text-sm text-zinc-500">
        Behavioral interview
        {interview.target_role && ` · ${interview.target_role}`} · {QUESTION_COUNT[interview.length]} questions
      </p>
      {interview.status === "in_progress" ? (
        <InterviewClient interviewId={interview.id} />
      ) : (
        <p className="mt-6">This interview has ended.</p>
      )}
    </SignedInShell>
  );
}
