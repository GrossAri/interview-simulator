import { getAccount } from "@/lib/auth";
import { speak } from "@/lib/ai";
import { getOwnInterview, isUuid } from "@/lib/interviews";
import { createClient } from "@/lib/supabase/server";

// GET: the turn's question as mp3, spoken by text-to-speech (I1). Owner only (P1).
// The browser fetches this once and plays the blob; every request is one logged TTS call.
export async function GET(_req: Request, ctx: RouteContext<"/api/turns/[turnId]/speech">) {
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { turnId } = await ctx.params;
  if (!isUuid(turnId)) return Response.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  const { data: turn, error } = await supabase
    .from("turns")
    .select("id, interview_id, question_text")
    .eq("id", turnId)
    .maybeSingle();
  if (error) return Response.json({ error: `Could not load the question: ${error.message}` }, { status: 500 });
  if (!turn || !(await getOwnInterview(account.id, turn.interview_id))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const audio = await speak({ text: turn.question_text, interviewId: turn.interview_id, turnId: turn.id });
    return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("Speech failed", e);
    return Response.json(
      { error: "The interviewer's voice could not be produced just now (the AI service failed)." },
      { status: 502 },
    );
  }
}
