import "server-only";
import { ANALYZER_MODEL, generateJson } from "./ai";
import { formatDuration, measure, type Measures, type Word } from "./measures";
import { createAdminClient } from "./supabase/admin";

// The analyzer (F1–F4, D2). One AI call reads every answer and writes the notes, quotes, rambling verdicts
// and the top 3 fixes; the other measures are computed in code (measures.ts). Every quote is checked
// against the transcript before the report is saved, so the report never shows words the user did not say.

export const ANALYZER_PROMPT = "analyzer.v1";
const TIMEOUT_MS = 25_000; // x2 attempts stays inside F1's 60 seconds

export type AnsweredTurn = {
  id: string;
  position: number;
  kind: "question" | "follow_up";
  question_text: string;
  transcript: string;
  words: Word[] | null;
  answer_length_ms: number | null;
  time_to_start_ms: number | null;
};

export type AnswerNote = {
  turn_id: string;
  answer: number; // 1-based, in interview order
  kind: AnsweredTurn["kind"];
  question: string;
  note: string;
  quote: string;
  strength: string;
  star: { situation: boolean; task: boolean; action: boolean; result: boolean };
  rambling: { flagged: boolean; reason: string; quote: string };
  measures: Measures;
};

export type Fix = { turn_id: string; answer: number; title: string; detail: string };

type ModelAnswer = {
  answer: number;
  note: string;
  quote: string;
  strength: string;
  star: AnswerNote["star"];
  rambling: boolean;
  rambling_reason: string;
  rambling_quote: string;
};
type ModelOutput = { answers: ModelAnswer[]; top_fixes: { answer: number; title: string; detail: string }[] };

const str = { type: "string" };
const bool = { type: "boolean" };
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answers", "top_fixes"],
  properties: {
    answers: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["answer", "note", "quote", "strength", "star", "rambling", "rambling_reason", "rambling_quote"],
        properties: {
          answer: { type: "integer", description: "The answer number as given in the input." },
          note: str,
          quote: str,
          strength: str,
          star: {
            type: "object",
            additionalProperties: false,
            required: ["situation", "task", "action", "result"],
            properties: { situation: bool, task: bool, action: bool, result: bool },
          },
          rambling: bool,
          rambling_reason: str,
          rambling_quote: str,
        },
      },
    },
    top_fixes: {
      type: "array",
      description: "Exactly 3 fixes.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["answer", "title", "detail"],
        properties: { answer: { type: "integer" }, title: str, detail: str },
      },
    },
  },
} as const;

function buildInput(targetRole: string | null, answers: AnsweredTurn[], measures: Measures[]): string {
  const parts = [`Target role: ${targetRole ?? "none given"}`, `Number of answers: ${answers.length}`];
  answers.forEach((t, i) => {
    const m = measures[i];
    parts.push(
      [
        `--- Answer ${i + 1} (${t.kind === "question" ? "main question" : "follow-up"}) ---`,
        `Question: ${t.question_text}`,
        `Transcript: ${t.transcript}`,
        `Measured: answer length ${formatDuration(m.answerLengthMs)}, time to start ${formatDuration(m.timeToStartMs)}, ` +
          `filler words ${m.fillerCount} (${m.fillersPerMinute} per minute)`,
      ].join("\n"),
    );
  });
  return parts.join("\n\n");
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

// Returns a quote that really is in the transcript: the model's quote if it matches (ignoring case and
// punctuation), otherwise the transcript sentence that best matches it. null if nothing matches well.
export function verifyQuote(quote: string, transcript: string): string | null {
  const q = normalize(quote);
  if (!q) return null;
  if (normalize(transcript).includes(q)) return quote.trim();
  const qWords = new Set(q.split(" "));
  const sentences = transcript.match(/[^.!?]+[.!?]*/g) ?? [transcript];
  let best: { text: string; score: number } = { text: "", score: 0 };
  for (const s of sentences) {
    const words = normalize(s).split(" ").filter(Boolean);
    if (!words.length) continue;
    const hits = words.filter((w) => qWords.has(w)).length;
    const score = hits / Math.max(qWords.size, 1);
    if (score > best.score) best = { text: s.trim(), score };
  }
  return best.score >= 0.4 ? best.text : null;
}

function validate(value: unknown, answers: AnsweredTurn[], measures: Measures[]): { notes: AnswerNote[]; fixes: Fix[] } {
  const out = value as ModelOutput;
  if (!Array.isArray(out?.answers) || !Array.isArray(out?.top_fixes)) throw new Error("Missing answers or top_fixes.");
  if (out.top_fixes.length !== 3) throw new Error(`Expected exactly 3 fixes, got ${out.top_fixes.length}.`);

  const notes = answers.map((turn, i): AnswerNote => {
    const a = out.answers.find((x) => x.answer === i + 1);
    if (!a) throw new Error(`No note for answer ${i + 1}.`);
    if (!a.note.trim()) throw new Error(`Empty note for answer ${i + 1}.`);
    const quote = verifyQuote(a.quote, turn.transcript);
    if (!quote) throw new Error(`The quote for answer ${i + 1} is not in its transcript: "${a.quote}"`);
    const ramblingQuote = a.rambling ? (verifyQuote(a.rambling_quote, turn.transcript) ?? quote) : "";
    return {
      turn_id: turn.id,
      answer: i + 1,
      kind: turn.kind,
      question: turn.question_text,
      note: a.note.trim(),
      quote,
      strength: a.strength.trim(),
      star: a.star,
      rambling: { flagged: a.rambling, reason: a.rambling ? a.rambling_reason.trim() : "", quote: ramblingQuote },
      measures: measures[i],
    };
  });

  const fixes = out.top_fixes.map((f, i): Fix => {
    const turn = answers[f.answer - 1];
    if (!turn) throw new Error(`Fix ${i + 1} points to answer ${f.answer}, which does not exist.`);
    if (!f.title.trim() || !f.detail.trim()) throw new Error(`Fix ${i + 1} is empty.`);
    return { turn_id: turn.id, answer: f.answer, title: f.title.trim(), detail: f.detail.trim() };
  });
  return { notes, fixes };
}

// Runs the analyzer on the answered turns and saves a new report row. Returns its id.
// Throws if the AI fails twice or the report cannot be saved (the Report screen then offers Retry).
export async function produceReport(interview: { id: string; target_role: string | null }, answers: AnsweredTurn[]) {
  const measures = answers.map(measure);
  const { value } = await generateJson({
    step: "report",
    promptVersion: ANALYZER_PROMPT,
    interviewId: interview.id,
    input: buildInput(interview.target_role, answers, measures),
    schemaName: "interview_report",
    schema: SCHEMA,
    validate: (v) => validate(v, answers, measures),
    timeoutMs: TIMEOUT_MS,
  });
  const { data, error } = await createAdminClient()
    .from("reports")
    .insert({
      interview_id: interview.id,
      answer_notes: value.notes,
      top_fixes: value.fixes,
      prompt_version: ANALYZER_PROMPT,
      model: ANALYZER_MODEL,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not save the report: ${error?.message}`);
  return data.id as string;
}
