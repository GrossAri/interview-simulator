import "server-only";
import { createClient } from "./supabase/server";

export type Interview = {
  id: string;
  owner_id: string;
  target_role: string | null;
  length: "short" | "standard";
  status: "in_progress" | "completed" | "ended_early" | "failed";
  job_description?: string | null; // extra; absent until migration 006 is run
};

// S3: Short = 3 questions, Standard = 5.
export const QUESTION_COUNT = { short: 3, standard: 5 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

// The interview if this user owns it and has not deleted it, else null (P1).
// Read with the user's own session, so RLS applies; the owner check also keeps staff out of
// the interview loop for other people's interviews (staff read them in Team view instead).
export async function getOwnInterview(ownerId: string, id: string): Promise<Interview | null> {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("interviews")
    .select("*") // "*" so the optional job_description column (migration 006) is read when it exists
    .eq("id", id)
    .eq("owner_id", ownerId)
    .is("deleted_by_user_at", null)
    .maybeSingle();
  if (error) throw new Error(`Could not load the interview: ${error.message}`);
  return data as Interview | null;
}

// ---------------------------------------------------------------------------------------------------
// What the interviewer does next (I3, I7). Pure, so it is unit-tested without a database.
// Every main question gets 1 or 2 follow-ups: the first is forced, the second is the model's choice.

export const MAX_FOLLOW_UPS = 2;

export type TurnSummary = {
  id: string;
  position: number;
  kind: "question" | "follow_up" | "your_questions"; // your_questions: "any questions for me?" (migration 007)
  question_text: string;
  transcript: string | null;
};

// What the model may answer with: a follow-up, the next main question, or end (questions ran out).
export type NextAction = "follow_up" | "question" | "end";

export type NextStep =
  | { type: "current"; turn: TurnSummary } // the last turn is not answered yet: ask it again, no AI call
  | { type: "first" } // no turns yet: the first main question
  | { type: "ask"; allowed: NextAction[] } // one AI call; the model picks one of these
  | { type: "complete" } // the last main question had its follow-ups: invite the candidate's questions, then end
  | { type: "closing"; turn: TurnSummary }; // the candidate's questions were answered: reply, close, complete

// turns: all turns of the interview, any order. total: main questions (3 or 5).
export function nextStep(turns: TurnSummary[], total: number): NextStep {
  const ordered = [...turns].sort((a, b) => a.position - b.position);
  const last = ordered.at(-1);
  if (!last) return { type: "first" };
  if (last.transcript === null) return { type: "current", turn: last };
  // The candidate's questions were answered: the interviewer replies and closes.
  if (last.kind === "your_questions") return { type: "closing", turn: last };

  const mainAsked = ordered.filter((t) => t.kind === "question").length;
  const followUps = followUpsSinceMain(ordered);
  const moreMain = mainAsked < total;
  if (followUps === 0) return { type: "ask", allowed: ["follow_up"] };
  if (followUps < MAX_FOLLOW_UPS) return { type: "ask", allowed: ["follow_up", moreMain ? "question" : "end"] };
  return moreMain ? { type: "ask", allowed: ["question"] } : { type: "complete" };
}

// Follow-ups asked since the latest main question (turns sorted by position).
export function followUpsSinceMain(ordered: TurnSummary[]): number {
  let n = 0;
  for (let i = ordered.length - 1; i >= 0 && ordered[i].kind === "follow_up"; i--) n++;
  return n;
}
