import { getAccount } from "@/lib/auth";
import { generateText, linkCallToTurn } from "@/lib/ai";
import { getOwnInterview, QUESTION_COUNT } from "@/lib/interviews";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const PROMPT = "interviewer.v1";

type Turn = { id: string; position: number; question_text: string; transcript: string | null };

// POST: the interview's first question (I1, S2). Idempotent: if turn 1 exists it is returned as is,
// so a reload never asks a different first question. Later questions and follow-ups come in F3.3.
export async function POST(_req: Request, ctx: RouteContext<"/api/interviews/[id]/question">) {
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return Response.json({ error: "Not signed in" }, { status: 401 });

  const { id } = await ctx.params;
  const interview = await getOwnInterview(account.id, id);
  if (!interview) return Response.json({ error: "Not found" }, { status: 404 });
  if (interview.status !== "in_progress") {
    return Response.json({ error: "This interview has already ended." }, { status: 409 });
  }
  const total = QUESTION_COUNT[interview.length];
  const reply = (t: Turn) =>
    Response.json({
      turnId: t.id,
      position: t.position,
      total,
      questionText: t.question_text,
      answered: t.transcript !== null, // a reload after the answer is saved must not ask it again
      transcript: t.transcript,
    });

  const existing = await firstTurn(id);
  if (existing) return reply(existing);

  let question: { text: string; logId: string };
  try {
    question = await generateText({
      step: "question",
      promptVersion: PROMPT,
      interviewId: id,
      input: `Target role: ${interview.target_role ?? "none given"}\nThis is question 1 of ${total}.`,
    });
  } catch (e) {
    console.error("First question failed", e);
    return Response.json(
      { error: "The interviewer could not come up with a question just now (the AI service failed)." },
      { status: 502 },
    );
  }

  const { data, error } = await createAdminClient()
    .from("turns")
    .insert({ interview_id: id, position: 1, kind: "question", question_text: question.text })
    .select("id, position, question_text, transcript")
    .single();
  if (error?.code === "23505") {
    // Another request saved turn 1 first; use that one.
    const winner = await firstTurn(id);
    if (winner) return reply(winner);
  }
  if (error || !data) {
    return Response.json({ error: `Could not save the question: ${error?.message}` }, { status: 500 });
  }
  await linkCallToTurn(question.logId, data.id);
  return reply(data);
}

async function firstTurn(interviewId: string): Promise<Turn | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("turns")
    .select("id, position, question_text, transcript")
    .eq("interview_id", interviewId)
    .eq("position", 1)
    .maybeSingle();
  if (error) throw new Error(`Could not load the question: ${error.message}`);
  return data;
}
