import { getAccount } from "@/lib/auth";
import { generateText, linkCallToTurn } from "@/lib/ai";
import {
  followUpsSinceMain,
  getOwnInterview,
  nextStep,
  QUESTION_COUNT,
  type Interview,
  type NextAction,
  type TurnSummary,
} from "@/lib/interviews";
import { jobContext } from "@/lib/jobDescription";
import { failInterview } from "@/lib/lifecycle";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const FIRST_PROMPT = "interviewer.v2"; // question 1 (v2: spoken welcome, job description)
const NEXT_PROMPT = "interviewer-next.v3"; // follow-ups and later main questions (v3: each new question bridges from the last answer)
const CLOSING_PROMPT = "interviewer-closing.v1"; // answers the candidate's questions, then closes

// Asked after the last main question, like a real interview. Fixed words: no AI call needed.
const YOUR_QUESTIONS = "Before we wrap up, do you have any questions for me about the role or the team?";

const TURN_COLUMNS = "id, position, kind, question_text, transcript";

// POST: the interviewer's current turn (I1, I3, I7). Idempotent while a turn is unanswered: that turn is returned
// as is, so a reload never asks something different. Once the last turn is answered, it makes the next one:
// a follow-up on the answer, or the next main question, one AI call. When the questions run out the interview is
// marked completed and { done: true, status } is returned.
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

  const turns = await loadTurns(id);
  const step = nextStep(turns, total);
  if (step.type === "current") return reply(step.turn, turns, total);
  if (step.type === "complete") return wrapUp(id, turns, total);
  if (step.type === "closing") return closing(interview, turns, step.turn);

  // One AI call: the first question, or the model's pick among the allowed actions.
  let action: NextAction;
  let text: string;
  let logId: string;
  try {
    if (step.type === "first") {
      const q = await generateText({
        step: "question",
        promptVersion: FIRST_PROMPT,
        interviewId: id,
        input: `Target role: ${interview.target_role ?? "none given"}\nThis is question 1 of ${total}.${jobContext(interview.job_description)}`,
      });
      ({ text, logId } = q);
      action = "question";
    } else {
      const allowed = step.allowed;
      const res = await generateText({
        step: allowed.includes("follow_up") ? "follow_up" : "question",
        promptVersion: NEXT_PROMPT,
        interviewId: id,
        input: nextInput(interview, turns, total, allowed),
        jsonSchema: {
          name: "interviewer_turn",
          schema: {
            type: "object",
            properties: { action: { type: "string", enum: allowed }, text: { type: "string" } },
            required: ["action", "text"],
            additionalProperties: false,
          },
        },
      });
      logId = res.logId;
      const parsed = parseTurn(res.text, allowed);
      if (!parsed) throw new Error(`The model's answer was not a valid turn: ${res.text.slice(0, 200)}`);
      ({ action, text } = parsed);
    }
  } catch (e) {
    console.error("Next question failed", e);
    // The AI helper already retried once; a model answer that is not a valid turn counts as a failure too.
    return failInterview(id, "The interviewer could not come up with the next question");
  }

  if (action === "end") return wrapUp(id, turns, total);

  const position = (turns.at(-1)?.position ?? 0) + 1;
  const { data, error } = await createAdminClient()
    .from("turns")
    .insert({ interview_id: id, position, kind: action, question_text: text })
    .select(TURN_COLUMNS)
    .single();
  if (error?.code === "23505") {
    // Another request saved this turn first; use that one.
    const again = await loadTurns(id);
    const winner = again.find((t) => t.position === position);
    if (winner) return reply(winner, again, total);
  }
  if (error || !data) {
    return Response.json({ error: `Could not save the question: ${error?.message}` }, { status: 500 });
  }
  await linkCallToTurn(logId, data.id, action === "follow_up" ? "follow_up" : "question");
  return reply(data as TurnSummary, [...turns, data as TurnSummary], total);
}

// The main questions are done: invite the candidate's questions (a turn of kind your_questions). Without
// migration 007 that kind is refused by the database; then the interview simply completes as before.
async function wrapUp(interviewId: string, turns: TurnSummary[], total: number) {
  if (turns.some((t) => t.kind === "your_questions")) return complete(interviewId);
  const position = (turns.at(-1)?.position ?? 0) + 1;
  const { data, error } = await createAdminClient()
    .from("turns")
    .insert({ interview_id: interviewId, position, kind: "your_questions", question_text: YOUR_QUESTIONS })
    .select(TURN_COLUMNS)
    .single();
  if (error?.code === "23505") {
    const again = await loadTurns(interviewId);
    const winner = again.find((t) => t.position === position);
    if (winner) return reply(winner, again, total);
  }
  if (error || !data) {
    console.warn("Could not ask for the candidate's questions (is migration 007 run?):", error?.message);
    return complete(interviewId);
  }
  return reply(data as TurnSummary, [...turns, data as TurnSummary], total);
}

// The candidate asked their questions (or said they had none): one AI call answers them and closes. The words
// are saved on that turn (reply_text) and spoken from there. If the AI fails, the interview still completes and
// the screen uses its fixed closing: nothing is shown as said that was not.
async function closing(interview: Interview, turns: TurnSummary[], turn: TurnSummary) {
  let closingText: string | null = null;
  try {
    const conversation = [...turns]
      .sort((a, b) => a.position - b.position)
      .filter((t) => t.id !== turn.id)
      .map((t) => `Interviewer: ${t.question_text}\nCandidate: ${t.transcript ?? "(no answer)"}`)
      .join("\n");
    const res = await generateText({
      step: "closing",
      promptVersion: CLOSING_PROMPT,
      interviewId: interview.id,
      input:
        `Target role: ${interview.target_role ?? "none given"}${jobContext(interview.job_description)}\n\n` +
        `Conversation so far:\n${conversation}\n\nInterviewer: ${turn.question_text}\nCandidate's reply: ${turn.transcript}`,
    });
    const text = res.text.trim().slice(0, 2000);
    if (text) {
      const { error } = await createAdminClient().from("turns").update({ reply_text: text }).eq("id", turn.id);
      if (!error) {
        closingText = text;
        await linkCallToTurn(res.logId, turn.id, "closing");
      }
    }
  } catch (e) {
    console.error("Closing reply failed; completing with the fixed closing", e);
  }
  const done = await complete(interview.id);
  if (!closingText || done.status !== 200) return done;
  const body = await done.json();
  return Response.json({ ...body, closing: { turnId: turn.id, text: closingText } });
}

// The turn as the screen shows it: "Question 2 of 3" or "Question 2 of 3 · Follow-up 1".
function reply(turn: TurnSummary, turns: TurnSummary[], total: number) {
  const upTo = turns.filter((t) => t.position <= turn.position).sort((a, b) => a.position - b.position);
  return Response.json({
    done: false,
    turnId: turn.id,
    position: turn.position,
    kind: turn.kind,
    questionNumber: upTo.filter((t) => t.kind === "question").length,
    followUp: turn.kind === "follow_up" ? followUpsSinceMain(upTo) : 0,
    total,
    questionText: turn.question_text,
  });
}

// The questions ran out: completed (I7). Only an interview still in progress changes, so End interview
// arriving first keeps ended_early. Returns the status the interview really has.
async function complete(interviewId: string) {
  const admin = createAdminClient();
  const { error } = await admin
    .from("interviews")
    .update({ status: "completed", ended_at: new Date().toISOString() })
    .eq("id", interviewId)
    .eq("status", "in_progress");
  if (error) return Response.json({ error: `Could not finish the interview: ${error.message}` }, { status: 500 });
  const { data, error: readError } = await admin.from("interviews").select("status").eq("id", interviewId).single();
  if (readError || !data) {
    return Response.json({ error: `Could not finish the interview: ${readError?.message}` }, { status: 500 });
  }
  return Response.json({ done: true, status: data.status });
}

async function loadTurns(interviewId: string): Promise<TurnSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("turns")
    .select(TURN_COLUMNS)
    .eq("interview_id", interviewId)
    .order("position", { ascending: true });
  if (error) throw new Error(`Could not load the questions: ${error.message}`);
  return (data ?? []) as TurnSummary[];
}

// The request for interviewer-next: the role, earlier main questions (for variety) and the current thread in full.
// Earlier answers are left out, which keeps the call small and fast (I4).
function nextInput(interview: Interview, turns: TurnSummary[], total: number, allowed: NextAction[]): string {
  const mains = turns.filter((t) => t.kind === "question");
  const current = mains.at(-1);
  const thread = current ? turns.filter((t) => t.position >= current.position) : [];
  // The whole conversation so far, so the interviewer remembers everything the candidate said (v2).
  const earlierTurns = current ? turns.filter((t) => t.position < current.position) : [];
  const lines = [
    `Target role: ${interview.target_role ?? "none given"}${jobContext(interview.job_description)}`,
    `Main questions asked: ${mains.length} of ${total}.`,
    "",
    "Earlier in this interview (full conversation):",
    ...(earlierTurns.length
      ? earlierTurns.flatMap((t) => [
          `Interviewer (${t.kind === "question" ? "main question" : "follow-up"}): ${t.question_text}`,
          `Candidate: ${t.transcript ?? "(no answer)"}`,
        ])
      : ["(nothing yet)"]),
    "",
    `Current thread (main question ${mains.length}):`,
  ];
  let followUp = 0;
  for (const t of thread) {
    lines.push(t.kind === "question" ? `Interviewer (main question): ${t.question_text}` : `Interviewer (follow-up ${++followUp}): ${t.question_text}`);
    lines.push(`Candidate: ${t.transcript ?? "(no answer)"}`);
  }
  lines.push("", `Follow-ups asked on this question: ${followUp} of at most 2.`, `Allowed actions: ${allowed.join(", ")}.`);
  return lines.join("\n");
}

function parseTurn(raw: string, allowed: NextAction[]): { action: NextAction; text: string } | null {
  try {
    const v = JSON.parse(raw) as { action?: unknown; text?: unknown };
    const action = v.action as NextAction;
    const text = typeof v.text === "string" ? v.text.trim() : "";
    if (!allowed.includes(action)) return null;
    if (action !== "end" && !text) return null;
    return { action, text };
  } catch {
    return null;
  }
}
