import { beforeEach, describe, expect, it, vi } from "vitest";
import { fake, type Row } from "./fake-supabase";

// Tests for POST /api/interviews/[id]/question (F3.3): the current turn, follow-ups, next main question, completion.
// Supabase and OpenAI are fakes; the route, the next-step rule and the ownership check run as in the app.

vi.mock("@/lib/supabase/server", async () => ({ createClient: async () => (await import("./fake-supabase")).fakeSupabase() }));
vi.mock("@/lib/supabase/admin", async () => {
  const { fakeSupabase } = await import("./fake-supabase");
  return { createAdminClient: () => fakeSupabase() };
});
vi.mock("@/lib/auth", () => ({ getAccount: vi.fn() }));
vi.mock("@/lib/ai", () => ({ generateText: vi.fn(), linkCallToTurn: vi.fn() }));

const { getAccount } = await import("@/lib/auth");
const { generateText, linkCallToTurn } = await import("@/lib/ai");
const { POST } = await import("@/app/api/interviews/[id]/question/route");

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const INTERVIEW = "33333333-3333-4333-8333-333333333333";

function signIn(id: string | null, noticeAccepted = true) {
  vi.mocked(getAccount).mockResolvedValue(
    (id ? { id, noticeAcceptedAt: noticeAccepted ? "2026-12-16T00:00:00Z" : null } : null) as never,
  );
}

let pos = 0;
function turn(kind: "question" | "follow_up" | "your_questions", transcript: string | null = `answer ${pos + 1}`): Row {
  pos++;
  return { id: `turn-${pos}`, interview_id: INTERVIEW, position: pos, kind, question_text: `${kind} text ${pos}`, transcript };
}
function withTurns(...kinds: ("q" | "f" | "y")[]) {
  pos = 0;
  fake.db.turns = kinds.map((k) => turn(k === "q" ? "question" : k === "f" ? "follow_up" : "your_questions"));
}

function model(action: string, text = "You said 30 percent. How did you measure it?") {
  vi.mocked(generateText).mockResolvedValue({ text: JSON.stringify({ action, text }), logId: "log-1" });
}

async function post(id = INTERVIEW) {
  const res = await POST(new Request(`http://localhost/api/interviews/${id}/question`, { method: "POST" }), {
    params: Promise.resolve({ id }),
  } as Parameters<typeof POST>[1]);
  return { status: res.status, body: await res.json() };
}

const lastCall = () => vi.mocked(generateText).mock.calls.at(-1)![0];
const interview = () => fake.db.interviews[0];

beforeEach(() => {
  fake.reset({
    interviews: [
      { id: INTERVIEW, owner_id: OWNER, target_role: "Software intern", length: "short", status: "in_progress", deleted_by_user_at: null },
    ],
  });
  vi.mocked(generateText).mockReset();
  vi.mocked(linkCallToTurn).mockReset();
  signIn(OWNER);
});

describe("who may ask", () => {
  it("401 when signed out or the notice is not accepted", async () => {
    signIn(null);
    expect((await post()).status).toBe(401);
    signIn(OWNER, false);
    expect((await post()).status).toBe(401);
  });

  it("404 for another user's interview, no AI call", async () => {
    signIn(OTHER_USER);
    expect((await post()).status).toBe(404);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("404 for a deleted interview", async () => {
    interview().deleted_by_user_at = "2026-12-17T00:00:00Z";
    expect((await post()).status).toBe(404);
  });

  it("409 once the interview has ended", async () => {
    interview().status = "ended_early";
    expect((await post()).status).toBe(409);
    expect(generateText).not.toHaveBeenCalled();
  });
});

describe("the current turn", () => {
  it("makes the first question with interviewer.v2 and saves it as turn 1", async () => {
    vi.mocked(generateText).mockResolvedValue({ text: "Hello. Tell me about a time...", logId: "log-1" });
    const { status, body } = await post();
    expect(status).toBe(200);
    expect(lastCall()).toMatchObject({ step: "question", promptVersion: "interviewer.v2" });
    expect(lastCall().input).toContain("Software intern");
    expect(body).toMatchObject({ done: false, position: 1, kind: "question", questionNumber: 1, followUp: 0, total: 3 });
    expect(fake.db.turns).toHaveLength(1);
    expect(linkCallToTurn).toHaveBeenCalledWith("log-1", body.turnId, "question");
  });

  it("returns an unanswered turn as is, with no AI call (reload)", async () => {
    withTurns("q", "f");
    fake.db.turns[1].transcript = null;
    const { body } = await post();
    expect(generateText).not.toHaveBeenCalled();
    expect(body).toMatchObject({ turnId: "turn-2", kind: "follow_up", questionNumber: 1, followUp: 1 });
  });
});

describe("follow-ups (I3, check 4)", () => {
  it("after a main answer, asks a forced follow-up that sees the answer", async () => {
    withTurns("q");
    fake.db.turns[0].transcript = "I worked with Priya and we cut costs by 30 percent.";
    model("follow_up");
    const { body } = await post();
    const call = lastCall();
    expect(call.promptVersion).toBe("interviewer-next.v3");
    expect(call.step).toBe("follow_up");
    expect(call.input).toContain("Priya");
    expect(call.input).toContain("30 percent");
    expect(call.jsonSchema?.schema).toMatchObject({ properties: { action: { enum: ["follow_up"] } } });
    expect(body).toMatchObject({ position: 2, kind: "follow_up", questionNumber: 1, followUp: 1 });
    expect(fake.db.turns[1]).toMatchObject({ kind: "follow_up", question_text: "You said 30 percent. How did you measure it?" });
    expect(linkCallToTurn).toHaveBeenCalledWith("log-1", body.turnId, "follow_up");
  });

  it("after one follow-up the model may ask a second one", async () => {
    withTurns("q", "f");
    model("follow_up");
    const { body } = await post();
    expect(lastCall().jsonSchema?.schema).toMatchObject({ properties: { action: { enum: ["follow_up", "question"] } } });
    expect(body).toMatchObject({ kind: "follow_up", followUp: 2, questionNumber: 1 });
  });

  it("or move on to the next main question, and the log step becomes question", async () => {
    withTurns("q", "f");
    model("question", "Thank you. Tell me about a time you missed a deadline.");
    const { body } = await post();
    expect(body).toMatchObject({ kind: "question", questionNumber: 2, followUp: 0, position: 3 });
    expect(linkCallToTurn).toHaveBeenCalledWith("log-1", body.turnId, "question");
  });

  it("after two follow-ups only the next main question is allowed", async () => {
    withTurns("q", "f", "f");
    model("question");
    await post();
    expect(lastCall().step).toBe("question");
    expect(lastCall().jsonSchema?.schema).toMatchObject({ properties: { action: { enum: ["question"] } } });
  });

  // v2: the interviewer sees the whole conversation, so it remembers everything the candidate said.
  it("the input has the whole conversation: earlier questions and answers, then the current thread", async () => {
    withTurns("q", "f", "q");
    fake.db.turns[0].transcript = "OLD ANSWER";
    fake.db.turns[2].transcript = "NEW ANSWER";
    model("follow_up");
    await post();
    const input = lastCall().input;
    expect(input).toContain("question text 1");
    expect(input).toContain("OLD ANSWER");
    expect(input).toContain("NEW ANSWER");
    expect(input.indexOf("OLD ANSWER")).toBeLessThan(input.indexOf("Current thread"));
    expect(input.indexOf("NEW ANSWER")).toBeGreaterThan(input.indexOf("Current thread"));
  });
});

describe("the end (I7)", () => {
  it("last main question with two follow-ups: asks for the candidate's questions, no AI call", async () => {
    withTurns("q", "f", "q", "f", "q", "f", "f");
    const { status, body } = await post();
    expect(status).toBe(200);
    expect(body).toMatchObject({ done: false, kind: "your_questions" });
    expect(body.questionText).toMatch(/any questions for me/);
    expect(generateText).not.toHaveBeenCalled();
    expect(interview().status).toBe("in_progress");
  });

  it("last main question with one follow-up: the model may end it, then the candidate's questions", async () => {
    withTurns("q", "f", "q", "f", "q", "f");
    model("end", "Thank you, that is the end of the interview.");
    const { body } = await post();
    expect(lastCall().jsonSchema?.schema).toMatchObject({ properties: { action: { enum: ["follow_up", "end"] } } });
    expect(body).toMatchObject({ done: false, kind: "your_questions" });
    expect(fake.db.turns).toHaveLength(7);
  });

  it("the candidate's questions answered: the interviewer replies, saves it, and the interview completes", async () => {
    withTurns("q", "f", "q", "f", "q", "f", "f", "y");
    vi.mocked(generateText).mockResolvedValue({ text: "Good question. Thank you for your time today.", logId: "log-9" });
    const { status, body } = await post();
    expect(status).toBe(200);
    expect(lastCall().step).toBe("closing");
    expect(lastCall().promptVersion).toBe("interviewer-closing.v1");
    expect(body).toMatchObject({ done: true, status: "completed", closing: { turnId: "turn-8" } });
    expect(fake.db.turns.at(-1)?.reply_text).toBe("Good question. Thank you for your time today.");
    expect(interview().status).toBe("completed");
  });

  it("the closing reply failing still completes the interview, with no closing claimed", async () => {
    withTurns("q", "f", "q", "f", "q", "f", "f", "y");
    vi.mocked(generateText).mockRejectedValue(new Error("timeout"));
    const { status, body } = await post();
    expect(status).toBe(200);
    expect(body).toEqual({ done: true, status: "completed" });
    expect(interview().status).toBe("completed");
  });

  it("the candidate's questions are asked once", async () => {
    withTurns("q", "f", "q", "f", "q", "f", "y");
    fake.db.turns.at(-1)!.transcript = null; // asked, not answered yet: the same turn comes back
    const { body } = await post();
    expect(body).toMatchObject({ done: false, kind: "your_questions", turnId: "turn-7" });
    expect(fake.db.turns).toHaveLength(7);
  });

  it("a model answer outside the allowed actions is a failure, nothing saved", async () => {
    withTurns("q");
    model("question");
    const { status } = await post();
    expect(status).toBe(502);
    expect(fake.db.turns).toHaveLength(1);
  });

  it("invalid JSON or empty text is a failure, nothing saved", async () => {
    withTurns("q");
    vi.mocked(generateText).mockResolvedValue({ text: "not json", logId: "log-1" });
    expect((await post()).status).toBe(502);
    expect(fake.db.turns).toHaveLength(1);
    withTurns("q");
    interview().status = "in_progress"; // the first failure saved it as failed (F6); start over
    model("follow_up", "  ");
    expect((await post()).status).toBe(502);
    expect(fake.db.turns).toHaveLength(1);
  });

  // F6: generateText has already retried once when it throws, so the interview is saved as failed.
  it("an AI failure is 502, saves no turn, and saves the interview as failed (never faked)", async () => {
    withTurns("q");
    vi.mocked(generateText).mockRejectedValue(new Error("timeout"));
    const { status, body } = await post();
    expect(status).toBe(502);
    expect(body.error).toMatch(/AI service failed twice/);
    expect(body.code).toBe("interview_failed");
    expect(fake.db.turns).toHaveLength(1);
    expect(interview().status).toBe("failed");
  });
});
