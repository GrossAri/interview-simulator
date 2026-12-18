import { getAccount } from "@/lib/auth";
import { speak } from "@/lib/ai";
import { failInterview } from "@/lib/lifecycle";
import { getOwnInterview, isUuid } from "@/lib/interviews";
import { createClient } from "@/lib/supabase/server";

// GET: the turn's question as mp3, spoken by text-to-speech (I1). Owner only (P1).
// ?part=reply: the interviewer's saved reply on that turn instead (the closing answer to the candidate's questions).
// The browser fetches this once and plays the blob; every request is one logged TTS call.
export async function GET(req: Request, ctx: RouteContext<"/api/turns/[turnId]/speech">) {
  const part = new URL(req.url).searchParams.get("part") === "reply" ? "reply" : "question";
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { turnId } = await ctx.params;
  if (!isUuid(turnId)) return Response.json({ error: "Not found" }, { status: 404 });

  const supabase = await createClient();
  const { data: turn, error } = await supabase
    .from("turns")
    .select("*") // "*": reply_text exists only after migration 007
    .eq("id", turnId)
    .maybeSingle();
  if (error) return Response.json({ error: `Could not load the question: ${error.message}` }, { status: 500 });
  if (!turn || !(await getOwnInterview(account.id, turn.interview_id))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const text = part === "reply" ? (turn as { reply_text?: string | null }).reply_text : turn.question_text;
  if (!text) return Response.json({ error: "Nothing to say for this turn" }, { status: 404 });

  if (part === "reply") {
    // The closing is a courtesy after the interview is complete: a voice failure must not mark it failed.
    try {
      const audio = await speak({ text, interviewId: turn.interview_id, turnId: turn.id });
      return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
    } catch (e) {
      console.error("Closing speech failed", e);
      return Response.json({ error: "The closing could not be spoken" }, { status: 502 });
    }
  }

  try {
    const audio = await speak({ text, interviewId: turn.interview_id, turnId: turn.id });
    return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("Speech failed twice", e);
    return failInterview(turn.interview_id, "The interviewer's voice could not be produced");
  }
}
