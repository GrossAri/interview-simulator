import { describe, expect, it } from "vitest";
import { nextStep, type TurnSummary } from "@/lib/interviews";

// The rule for what the interviewer does next (I3, I7): 1 or 2 follow-ups per main question, then the next one.

let n = 0;
function t(kind: "question" | "follow_up", answered = true): TurnSummary {
  n++;
  return { id: `t${n}`, position: n, kind, question_text: `${kind} ${n}`, transcript: answered ? `answer ${n}` : null };
}
function turns(...kinds: ("q" | "f")[]): TurnSummary[] {
  n = 0;
  return kinds.map((k) => t(k === "q" ? "question" : "follow_up"));
}

describe("nextStep", () => {
  it("no turns: the first question", () => {
    expect(nextStep([], 3)).toEqual({ type: "first" });
  });

  it("an unanswered last turn is returned as is (reload, no AI call)", () => {
    const list = turns("q");
    list[0].transcript = null;
    expect(nextStep(list, 3)).toEqual({ type: "current", turn: list[0] });
  });

  it("after a main answer, a follow-up is forced", () => {
    expect(nextStep(turns("q"), 3)).toEqual({ type: "ask", allowed: ["follow_up"] });
  });

  it("after one follow-up, a second follow-up or the next main question", () => {
    expect(nextStep(turns("q", "f"), 3)).toEqual({ type: "ask", allowed: ["follow_up", "question"] });
  });

  it("after two follow-ups, the next main question only", () => {
    expect(nextStep(turns("q", "f", "f"), 3)).toEqual({ type: "ask", allowed: ["question"] });
  });

  it("last main question with one follow-up: a second follow-up or end", () => {
    expect(nextStep(turns("q", "f", "q", "f", "f", "q", "f"), 3)).toEqual({ type: "ask", allowed: ["follow_up", "end"] });
  });

  it("last main question with two follow-ups: complete, no AI call", () => {
    expect(nextStep(turns("q", "f", "q", "f", "q", "f", "f"), 3)).toEqual({ type: "complete" });
  });

  it("Standard has 5 main questions", () => {
    expect(nextStep(turns("q", "f", "q", "f", "q", "f", "f"), 5)).toEqual({ type: "ask", allowed: ["question"] });
  });

  it("uses position order, not array order", () => {
    const list = turns("q", "f", "f");
    expect(nextStep([list[2], list[0], list[1]], 3)).toEqual({ type: "ask", allowed: ["question"] });
  });
});
