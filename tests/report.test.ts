import { describe, expect, it, vi } from "vitest";

// No OpenAI client in tests: only the pure checks are tested here.
vi.mock("@/lib/ai", () => ({ generateText: vi.fn(), INTERVIEWER_MODEL: "test-model" }));
import { measure } from "@/lib/measures";
import { validate, verifyQuote, type AnsweredTurn } from "@/lib/report";

// The analyzer's output is checked before a report is saved (F2, F4, "never fake success"):
// every quote must really be in the transcript, every answer gets a note, and there are exactly 3 fixes.

const transcript =
  "Um, so at my internship at Acme we had, like, a deadline in two weeks. I rewrote the build script myself. " +
  "In the end we cut build time from 20 minutes to 4 minutes.";

describe("verifyQuote", () => {
  it("accepts an exact quote, ignoring case and punctuation", () => {
    expect(verifyQuote("We cut build time from 20 minutes to 4 minutes", transcript)).toBe(
      "We cut build time from 20 minutes to 4 minutes",
    );
    expect(verifyQuote("we had like a deadline in two weeks", transcript)).toBe("we had like a deadline in two weeks");
  });

  it("replaces a slightly reworded quote with the real transcript sentence", () => {
    expect(verifyQuote("I rewrote the entire build script by myself", transcript)).toBe(
      "I rewrote the build script myself.",
    );
  });

  it("rejects words the user never said", () => {
    expect(verifyQuote("The team celebrated with a party", transcript)).toBeNull();
    expect(verifyQuote("We won the national award", transcript)).toBeNull(); // shares only "we" and "the"
    expect(verifyQuote("", transcript)).toBeNull();
  });
});

const turn = (id: string, text: string): AnsweredTurn => ({
  id,
  position: 1,
  kind: "question",
  question_text: "Tell me about a deadline.",
  transcript: text,
  words: null,
  answer_length_ms: 60_000,
  time_to_start_ms: 2_000,
});
const answers = [turn("t1", transcript), turn("t2", "I asked my manager for help and we fixed it.")];
const measures = answers.map(measure);
const note = (answer: number, quote: string) => ({
  answer,
  note: "Clear story.",
  quote,
  strength: "ownership",
  star: { situation: true, task: true, action: true, result: answer === 1 },
  rambling: false,
  rambling_reason: "",
  rambling_quote: "",
});
const fix = (answer: number) => ({ answer, title: "State the result", detail: "Say how it ended." });
const good = {
  answers: [note(1, "I rewrote the build script myself"), note(2, "we fixed it")],
  top_fixes: [fix(2), fix(1), fix(2)],
};

describe("validate", () => {
  it("maps answers and fixes to turn ids and keeps the measures", () => {
    const { notes, fixes } = validate(good, answers, measures);
    expect(notes.map((n) => n.turn_id)).toEqual(["t1", "t2"]);
    expect(fixes.map((f) => f.turn_id)).toEqual(["t2", "t1", "t2"]);
    expect(notes[0].measures.fillerCount).toBe(2); // "Um" and ", like,"
  });

  it("needs exactly 3 fixes", () => {
    expect(() => validate({ ...good, top_fixes: [fix(1), fix(2)] }, answers, measures)).toThrow(/exactly 3/);
  });

  it("needs a note for every answer", () => {
    expect(() => validate({ ...good, answers: [good.answers[0]] }, answers, measures)).toThrow(/answer 2/);
  });

  it("rejects a fix that points to an answer that does not exist", () => {
    expect(() => validate({ ...good, top_fixes: [fix(1), fix(2), fix(3)] }, answers, measures)).toThrow(/answer 3/);
  });

  it("rejects an invented quote", () => {
    const bad = { ...good, answers: [note(1, "We won the national award"), good.answers[1]] };
    expect(() => validate(bad, answers, measures)).toThrow(/not in its transcript/);
  });
});
