import { getAccount } from "@/lib/auth";
import { isUuid } from "@/lib/interviews";
import { produceReport, type AnsweredTurn } from "@/lib/report";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 60;

// POST: produce the report for an ended interview (F1–F4), or return the one that exists.
// Also the Retry button's target when a report could not be produced (Failure cases).
// The owner (interview not deleted) or staff; the read goes through RLS, which enforces exactly that (P1).
export async function POST(_req: Request, ctx: RouteContext<"/api/interviews/[id]/report">) {
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { id } = await ctx.params;
  if (!isUuid(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  const { data: interview, error } = await supabase
    .from("interviews")
    .select("id, owner_id, target_role, status")
    .eq("id", id)
    .maybeSingle();
  if (error) return Response.json({ error: `Could not load the interview: ${error.message}` }, { status: 500 });
  if (!interview || (interview.owner_id !== account.id && !account.isStaff)) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  if (interview.status === "in_progress") {
    return Response.json({ error: "The interview is still running." }, { status: 409 });
  }

  const { data: existing } = await supabase
    .from("reports")
    .select("id")
    .eq("interview_id", id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing) return Response.json({ reportId: existing.id });

  const { data: turns, error: turnsError } = await supabase
    .from("turns")
    .select("*") // "*" so the optional voice column (extra) is read when it exists
    .eq("interview_id", id)
    .not("transcript", "is", null) // unanswered turns (for example one made just before End) are skipped
    .order("position");
  if (turnsError) return Response.json({ error: `Could not load the answers: ${turnsError.message}` }, { status: 500 });
  // The candidate's questions to the interviewer are not behavioral answers: not graded (shown on the report as is).
  const answers = (turns ?? []).filter((t) => t.transcript?.trim() && t.kind !== "your_questions") as AnsweredTurn[];
  if (!answers.length) {
    return Response.json({ error: "No answers were given, so there is nothing to report." }, { status: 422 });
  }

  try {
    const reportId = await produceReport(interview, answers);
    return Response.json({ reportId });
  } catch (e) {
    console.error("Report failed", e);
    return Response.json(
      {
        error:
          "The report could not be produced (the AI service failed or gave an unusable answer). " +
          "Your interview and answers are saved. Click Retry to try again.",
      },
      { status: 502 },
    );
  }
}
